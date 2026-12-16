import { MessageChannel, receiveMessageOnPort, Worker } from "node:worker_threads";
import type { SQLInputValue, SQLOutputValue } from "node:sqlite";
import type { AppDatabase } from "./database.ts";
import { postgresOptions, PRIVATE_DATABASE_LOCK, SCHEMA_VERSION } from "./postgres-config.ts";

type Reply = { error?: string; fatal?: boolean; rows?: Record<string, SQLOutputValue>[]; changes?: number };

/** Translate bound SQLite-style placeholders, ignoring quoted literals and identifiers. */
export function postgresSql(sql: string) {
  let n = 0;
  return sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|\?/g, (part) => part === "?" ? `$${++n}` : part);
}

export function openPostgresDb(env = process.env, requestScoped = false): AppDatabase & { close(): void } {
  const options = postgresOptions(env);
  const { port1, port2 } = new MessageChannel();
  const signal = new Int32Array(new SharedArrayBuffer(4));
  const worker = new Worker(new URL("./postgres-thread.mjs", import.meta.url), {
    // The transport is plain ESM, so it does not depend on tsx's loader or the parent CLI flags.
    execArgv: [],
    workerData: { port: port2, signal: signal.buffer, options, schemaVersion: SCHEMA_VERSION, lock: PRIVATE_DATABASE_LOCK, requestScoped },
    transferList: [port2],
  });
  let closed = false;
  function stop() {
    if (closed) return;
    closed = true;
    port1.close();
    void worker.terminate();
  }
  function receive(): Reply {
    if (Atomics.wait(signal, 0, 0, 20_000) === "timed-out") {
      stop();
      throw new Error("PostgreSQL request timed out; restart the private runtime.");
    }
    const reply = receiveMessageOnPort(port1)?.message as Reply | undefined;
    if (!reply) { stop(); throw new Error("PostgreSQL transport stopped."); }
    if (reply.error) {
      const message = reply.error === "SCHEMA_VERSION"
        ? "Apply the FinCheck Supabase schema before starting the API."
        : reply.error === "DATABASE_IN_USE"
          ? "FinCheck's private database already has a runtime or maintenance connection."
          : reply.error === "CONNECT_FAILED"
            ? "Could not connect to PostgreSQL. Check the database URL and TLS certificate."
            : reply.error === "DISCONNECTED"
              ? "The PostgreSQL connection was interrupted. Try again."
              : `PostgreSQL query failed (${reply.error}).`;
      if (reply.fatal || !reply.error.match(/^[A-Z0-9]{5}$|^CONNECT_FAILED$|^DISCONNECTED$/)) stop();
      throw Object.assign(new Error(message), { code: reply.error });
    }
    return reply;
  }
  worker.on("error", stop);
  worker.on("exit", stop);
  try { receive(); } catch (error) { stop(); throw error; }
  function query(text: string, params: SQLInputValue[] = []) {
    if (closed) throw new Error("PostgreSQL connection closed; restart the private runtime.");
    Atomics.store(signal, 0, 0);
    port1.postMessage({ text, params });
    return receive();
  }
  return {
    dialect: "postgres",
    prepare(sql) {
      const text = postgresSql(sql);
      return {
        get: (...params: SQLInputValue[]) => query(text, params).rows?.[0],
        all: (...params: SQLInputValue[]) => query(text, params).rows ?? [],
        run: (...params: SQLInputValue[]) => ({ changes: query(text, params).changes ?? 0, lastInsertRowid: 0 }),
      };
    },
    exec: (sql) => { query(sql === "BEGIN IMMEDIATE" ? "BEGIN" : sql); },
    close: () => {
      if (closed) return;
      try {
        Atomics.store(signal, 0, 0);
        port1.postMessage({ close: true });
        receive();
      } finally { stop(); }
    },
  };
}
