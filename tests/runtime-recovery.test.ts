import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { requireApiVersion, API_VERSION } from "../shared/api-version.ts";
import { ApiError } from "../shared/http.ts";
import { createApp } from "../server/app.ts";
import { openDb } from "../server/db.ts";

test("stale API contracts produce an actionable version error without disguising proxy failures", () => {
  const old = Response.json({
    success: true,
    data: { application: "fincheck", status: "ok" },
  });
  assert.throws(
    () => requireApiVersion(old, "en-US"),
    (e) =>
      e instanceof ApiError &&
      e.code === "SERVER_VERSION_MISMATCH" &&
      /Stop the old FinCheck/.test(e.message),
  );
  const current = Response.json(
    { success: true, data: {} },
    { headers: { "x-fincheck-api-version": API_VERSION } },
  );
  assert.equal(requireApiVersion(current, "id-ID"), current);
  const proxy = Response.json(
    { success: false, error: { code: "BACKEND_UNAVAILABLE" } },
    { status: 502 },
  );
  assert.equal(requireApiVersion(proxy, "en-US"), proxy);
});
test("recovery availability is public and local maintenance links reset passwords without email or financial changes", async () => {
  const directory = mkdtempSync(join(tmpdir(), "fincheck-recovery-")),
    path = join(directory, "test.sqlite"),
    db = openDb(path),
    server = createApp(db).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.on("listening", r));
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  let cookie = "";
  async function request(route: string, body?: unknown) {
    const response = await fetch(origin + "/api" + route, {
      method: body === undefined ? "GET" : "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.headers.get("set-cookie"))
      cookie = response.headers.get("set-cookie")!.split(";")[0];
    assert.equal(response.headers.get("x-fincheck-api-version"), API_VERSION);
    return { status: response.status, body: await response.json() };
  }
  try {
    const capability = await request("/auth/recovery-status");
    assert.equal(capability.status, 200);
    assert.equal(capability.body.data.emailRecoveryAvailable, false);
    assert.equal((await request("/health")).body.data.apiVersion, API_VERSION);
    const email = "local-reset@example.invalid";
    await request("/auth/register", {
      email,
      name: "Local recovery fixture",
      password: "OldPassword12345",
    });
    const before = (
      db.prepare("SELECT state FROM accounts").get() as { state: string }
    ).state;
    assert.equal(
      (await request("/auth/forgot-password", { email })).body.error.code,
      "MAIL_UNAVAILABLE",
    );
    const result = spawnSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "scripts/recover-account.ts",
        "--email",
        email,
        "--origin",
        origin,
      ],
      {
        cwd: process.cwd(),
        env: { ...process.env, NODE_ENV: "test", DATABASE_PATH: path, SUPABASE_DB_URL: "", FINCHECK_DATABASE: "sqlite" },
        encoding: "utf8",
      },
    );
    assert.equal(result.status, 0, result.stderr);
    const positional = spawnSync(
      process.platform === "win32" ? "npm.cmd" : "npm",
      ["run", "account:recover", "--", email],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          NODE_ENV: "test",
          SUPABASE_DB_URL: "",
          FINCHECK_DATABASE: "sqlite",
          DATABASE_PATH: path,
          FRONTEND_PORT: new URL(origin).port,
        },
        encoding: "utf8",
        shell: process.platform === "win32",
      },
    );
    assert.equal(positional.status, 0, positional.stderr);
    const positionalUrl = positional.stdout.trim().split("\n").at(-1)!;
    assert.equal(new URL(positionalUrl).origin, origin);
    // The newest link replaces the previous one; verify the actual npm command path.
    result.stdout = positional.stdout;
    const link = new URL(result.stdout.trim().split("\n").at(-1)!),
      token = link.searchParams.get("token")!;
    assert.equal(link.origin, origin);
    assert.equal(link.searchParams.get("accountAction"), "reset");
    assert.equal(
      (
        db.prepare("SELECT token_hash FROM account_tokens").get() as {
          token_hash: string;
        }
      ).token_hash,
      createHash("sha256").update(token).digest("hex"),
    );
    assert.equal(
      (
        await request("/auth/reset-password", {
          token,
          password: "NewPassword67890",
        })
      ).status,
      200,
    );
    assert.equal((await request("/state")).status, 401);
    assert.equal(
      (
        await request("/auth/reset-password", {
          token,
          password: "OtherPassword67890",
        })
      ).status,
      400,
    );
    assert.equal(
      (await request("/auth/login", { email, password: "OldPassword12345" }))
        .status,
      401,
    );
    assert.equal(
      (await request("/auth/login", { email, password: "NewPassword67890" }))
        .status,
      200,
    );
    assert.equal(
      (db.prepare("SELECT state FROM accounts").get() as { state: string })
        .state,
      before,
    );
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    db.close();
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep));
    rmSync(directory, { recursive: true, force: true });
  }
});
