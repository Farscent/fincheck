import { spawn } from "node:child_process";
import { existsSync, watch } from "node:fs";
import { createServer } from "node:net";
import { tsImport } from "tsx/esm/api";
const { API_VERSION } = await tsImport(
  "../shared/api-version.ts",
  import.meta.url,
);
if (existsSync(".env")) process.loadEnvFile(".env");
const backend = process.env.PORT?.trim() || "3001",
  frontend = process.env.FRONTEND_PORT?.trim() || "5173";
for (const [name, value] of [
  ["PORT", backend],
  ["FRONTEND_PORT", frontend],
])
  if (!/^\d+$/.test(value) || +value < 1 || +value > 65535) {
    console.error(`[FinCheck dev] ${name} must be between 1 and 65535.`);
    process.exit(1);
  }
if (backend === frontend) {
  console.error("[FinCheck dev] PORT and FRONTEND_PORT must be different.");
  process.exit(1);
}
for (const [label, port] of [
  ["API", backend],
  ["Frontend", frontend],
])
  try {
    await new Promise((resolve, reject) => {
      const probe = createServer();
      probe.once("error", reject);
      probe.listen(Number(port), "127.0.0.1", () => probe.close(resolve));
    });
  } catch (error) {
    console.error(
      `[FinCheck dev] ${label} port ${port} ${error.code === "EADDRINUSE" ? "is already in use. Stop the old FinCheck process or choose a different port." : `is unavailable (${error.code ?? error.name}).`}`,
    );
    process.exit(1);
  }
console.log(
  `[FinCheck dev] Frontend http://127.0.0.1:${frontend} -> API http://127.0.0.1:${backend}`,
);
const children = new Set(),
  watchers = [];
let stopping = false,
  restarting = false,
  restartPending = false,
  readiness,
  reloadTimer,
  apiProcess;
function endChild(child) {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    const deadline = setTimeout(() => child.kill("SIGTERM"), 3000);
    deadline.unref();
    child.once("exit", () => {
      clearTimeout(deadline);
      resolve();
    });
    if (child.connected)
      child.send({ type: "fincheck:shutdown" }, (error) => {
        if (error) child.kill("SIGTERM");
      });
    else child.kill("SIGTERM");
  });
}
function stop(code) {
  if (stopping) return;
  stopping = true;
  clearInterval(readiness);
  clearTimeout(reloadTimer);
  for (const watcher of watchers) watcher.close();
  process.exitCode = code;
  void Promise.all([...children].map(endChild));
}
function launch(label, args) {
  const child = spawn(process.execPath, args, {
    stdio:
      label === "API" ? ["inherit", "inherit", "inherit", "ipc"] : "inherit",
    windowsHide: true,
    env: {
      ...process.env,
      FINCHECK_DEV: "1",
      PORT: backend,
      FRONTEND_PORT: frontend,
    },
  });
  children.add(child);
  child.on("error", (error) => {
    console.error(
      `[FinCheck dev] ${label} failed to start (${error.code ?? error.name}).`,
    );
    stop(1);
  });
  child.on("exit", (code, signal) => {
    children.delete(child);
    if (!stopping && !(label === "API" && restarting)) {
      console.error(
        `[FinCheck dev] ${label} exited (${signal ?? code}); stopping both services.`,
      );
      stop(code || 1);
    }
  });
  return child;
}
async function restartApi() {
  if (stopping) return;
  if (restarting) {
    restartPending = true;
    return;
  }
  restarting = true;
  console.log("[FinCheck dev] API source changed; restarting backend.");
  await endChild(apiProcess);
  if (stopping) return;
  apiProcess = launch("API", ["--import", "tsx", "server/index.ts"]);
  restarting = false;
  if (restartPending) {
    restartPending = false;
    reloadTimer = setTimeout(() => void restartApi(), 200);
  }
}
apiProcess = launch("API", ["--import", "tsx", "server/index.ts"]);
launch("Vite", ["node_modules/vite/bin/vite.js", "--configLoader", "runner"]);
for (const directory of ["server", "shared"]) {
  try {
    watchers.push(
      watch(directory, { recursive: true }, (_event, name) => {
        if (!name || !/\.(?:ts|m?js|json)$/.test(String(name))) return;
        clearTimeout(reloadTimer);
        reloadTimer = setTimeout(() => void restartApi(), 250);
      }),
    );
  } catch (error) {
    console.error(
      `[FinCheck dev] Cannot watch ${directory} (${error.code ?? error.name}).`,
    );
    stop(1);
  }
}
const started = Date.now();
readiness = setInterval(async () => {
  try {
    const response = await fetch(`http://127.0.0.1:${backend}/api/health`, {
        signal: AbortSignal.timeout(1500),
      }),
      body = await response.json();
    if (
      body?.success &&
      body?.data?.application === "fincheck" &&
      body.data.apiVersion === API_VERSION
    ) {
      console.log(
        "[FinCheck dev] API healthy. Both services remain attached to this terminal.",
      );
      clearInterval(readiness);
      return;
    }
  } catch {}
  if (Date.now() - started > 15000) {
    console.error(
      "[FinCheck dev] API health check timed out. Review the startup diagnostics above.",
    );
    stop(1);
  }
}, 1000);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop(0));
