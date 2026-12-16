import { workerData } from "node:worker_threads";
import pg from "pg";

const { port, signal, options, schemaVersion, lock, requestScoped } = workerData;
const status = new Int32Array(signal);
const numeric = (text) => {
  const value = Number(text);
  if (!Number.isSafeInteger(value)) throw new Error("Unsafe database integer");
  return value;
};
pg.types.setTypeParser(20, numeric); // bigint
pg.types.setTypeParser(1700, numeric); // SUM(bigint) yields numeric
// One FinCheck runtime owns this connection (advisory lock). Read results are
// memoized to avoid re-fetching the whole ledger for each summary. Any write
// or rollback clears the cache before the next request can read it.
const cache = new Map();
let inTransaction = false;
let client = null;

function isRead(text) {
  const sql = text.trim();
  return (
    /^SELECT\b/i.test(sql) &&
    !/\b(INSERT|UPDATE|DELETE|MERGE|ALTER|CREATE|DROP|TRUNCATE)\b/i.test(sql) &&
    sql.toLowerCase() !== "select 1"
  );
}
function disconnect() {
  const old = client;
  client = null;
  inTransaction = false;
  cache.clear();
  if (old) void old.end().catch(() => {});
}
function reply(data) {
  port.postMessage(data);
  Atomics.store(status, 0, 1);
  Atomics.notify(status, 0);
}
async function connect(initial = false) {
  const next = new pg.Client(options);
  next.on("error", () => {
    if (client === next) disconnect();
  });
  try {
    await next.connect();
    await next.query("SET search_path TO fincheck_private, pg_catalog");
    const version = await next.query(
      "SELECT version FROM schema_versions ORDER BY version DESC LIMIT 1",
    );
    if (version.rows[0]?.version !== schemaVersion) {
      reply({ error: "SCHEMA_VERSION", fatal: true });
      await next.end();
      return false;
    }
    const acquired = await next.query(
      requestScoped
        ? "SELECT pg_advisory_lock($1::bigint), true AS acquired"
        : "SELECT pg_try_advisory_lock($1::bigint) AS acquired",
      [lock],
    );
    if (!acquired.rows[0].acquired) {
      reply({ error: "DATABASE_IN_USE", fatal: true });
      await next.end();
      return false;
    }
    client = next;
    inTransaction = false;
    return true;
  } catch (error) {
    try {
      await next.end();
    } catch {}
    reply({
      error: error.code === "42P01" ? "SCHEMA_VERSION" : "CONNECT_FAILED",
      fatal: initial,
    });
    return false;
  }
}

try {
  if (await connect(true)) {
    reply({});
    port.on("message", async ({ text, params, close }) => {
      if (close) {
        const old = client;
        client = null;
        cache.clear();
        if (old && requestScoped) {
          try {
            if (inTransaction) await old.query("ROLLBACK");
            await old.query("SELECT pg_advisory_unlock($1::bigint)", [lock]);
          } catch { /* Disconnect also releases the session lock. */ }
        }
        try {
          await old?.end();
        } catch {}
        reply({});
        port.close();
        return;
      }
      try {
        if (!client && requestScoped) return reply({ error: "DISCONNECTED", fatal: true });
        if (!client && !(await connect(false))) return;
        const sql = text.trim().toUpperCase();
        const control = ["BEGIN", "COMMIT", "ROLLBACK", "SAVEPOINT", "RELEASE"].includes(sql);
        const read = !control && !inTransaction && isRead(text);
        const key = read ? text + "\0" + JSON.stringify(params ?? []) : "";
        if (read && cache.has(key)) {
          reply(cache.get(key));
          return;
        }
        const run = () => client.query(text, params);
        let result;
        try {
          result = await run();
        } catch (error) {
          const connectionLost =
            /^08/.test(error.code ?? "") ||
            ["57P01", "57P02", "57P03"].includes(error.code) ||
            /Connection terminated|ECONNRESET|ECONNREFUSED/.test(error.message ?? "");
          if (!connectionLost || requestScoped || !read) throw error;
          // Reads can retry once on a fresh connection without changing data.
          disconnect();
          if (!(await connect(false))) return;
          result = await run();
        }
        const last = Array.isArray(result) ? result.at(-1) : result;
        const payload = { rows: last?.rows ?? [], changes: last?.rowCount ?? 0 };
        if (control) {
          inTransaction = sql === "BEGIN" || sql === "SAVEPOINT";
          cache.clear();
        } else if (!inTransaction) {
          if (read) {
            if (cache.size >= 120) cache.clear();
            cache.set(key, payload);
          } else cache.clear();
        }
        reply(payload);
      } catch (error) {
        if (!inTransaction) cache.clear();
        // Do not serialize driver messages: they can contain values or connection details.
        reply({
          error: /^[A-Z0-9]{5}$/.test(error.code ?? "") ? error.code : "QUERY_FAILED",
        });
      }
    });
  }
} catch {
  reply({ error: "CONNECT_FAILED", fatal: true });
  port.close();
}
