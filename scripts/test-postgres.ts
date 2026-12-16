/** Start a fresh local test database every run. Never connect to a configured project. */
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { applySchema, withMaintenance } from "./postgres-maintenance.ts";

const password = randomBytes(24).toString("hex");
const docker = (...args:string[]) => execFileSync("docker", args, { encoding: "utf8", env: {...process.env, POSTGRES_PASSWORD:password} }).trim();
const container = docker("run", "--rm", "-d", "-p", "127.0.0.1::5432", "-e", "POSTGRES_DB=fincheck_test", "-e", "POSTGRES_PASSWORD", "postgres:17");
try {
  const port = docker("port",container,"5432/tcp").match(/^127\.0\.0\.1:(\d+)$/)?.[1];
  if (!port) throw new Error("Unable to resolve the disposable database port.");
  const url = `postgresql://postgres:${password}@127.0.0.1:${port}/fincheck_test`;
  process.env.SUPABASE_DB_URL = url;
  process.env.SUPABASE_DB_TLS = "local";
  process.env.NODE_ENV = "test";
  delete process.env.SUPABASE_DB_CA_FILE;
  for(let n=0;n<60;n++) {
    if(spawnSync("docker",["exec",container,"pg_isready","-h","127.0.0.1","-U","postgres","-d","fincheck_test"]).status===0)break;
    await wait(400);
  }
  await withMaintenance(applySchema);
  const result = spawnSync(process.execPath,["--import","tsx","--test","--test-concurrency=1",
    "tests/accounts.test.ts","tests/v2-finance.test.ts","tests/learn-progress.test.ts","tests/grounded-copilot.test.ts","tests/postgres.test.ts"],
    {stdio:"inherit",env:{...process.env, FINCHECK_TEST_POSTGRES_URL:url}});
  if(result.error) throw result.error;
  process.exitCode=result.status??1;
} finally {
  docker("rm","-f",container);
}
