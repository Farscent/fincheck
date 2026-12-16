import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { openDb } from "../server/db.ts";
import { createApp } from "../server/app.ts";
import { supabaseAuth } from "../server/supabase-auth.ts";

test("Supabase signup can start a session without an email confirmation timestamp", async () => {
  const user = { id: crypto.randomUUID(), email: "new@example.com" };
  const provider = supabaseAuth(
    {
      SUPABASE_URL: "https://test.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "test",
    },
    async (_url, init) =>
      Response.json(
        init?.method === "GET"
          ? user
          : { user, access_token: "signup-session", expires_in: 3600 },
      ),
  );
  const session = await provider.authenticate({
    name: "New",
    email: user.email,
    password: "synthetic-pass",
  });
  assert.ok(session);
  assert.equal(
    await provider.verifySession(session.access_token),
    `supabase:${user.id}`,
  );
});

test("Supabase confirmation, identity isolation, password reset and session revocation", async (t) => {
  const db = openDb(":memory:");
  const input = { email: "test@example.com", password: "synthetic-pass" };
  const user = {
    id: crypto.randomUUID(),
    email: input.email,
    email_confirmed_at: new Date().toISOString(),
    user_metadata: { name: "Test" },
  };
  const grant = { user, access_token: "synthetic-jwt", expires_in: 3600 };
  const paths: string[] = [];
  const provider = supabaseAuth(
    {
      SUPABASE_URL: "https://test.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "test",
    },
    async (url, init) => {
      const path = String(url).split("/auth/v1/")[1];
      paths.push(path);
      if (path === "user" && init?.method === "GET") return Response.json(user);
      if (path === "user")
        assert.equal(
          new Headers(init?.headers).get("authorization"),
          "Bearer synthetic-jwt",
        );
      return Response.json(path === "signup" ? user : grant);
    },
  );
  const server = createApp(db, {
    supabaseAuth: provider,
    secureCookie: true,
  }).listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
    db.close();
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api/`;
  const post = (path: string, body: unknown) =>
    fetch(base + "auth/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const registration = await post("register", { ...input, name: "Test" });
  assert.equal((await registration.json()).data.requiresVerification, true);
  assert.equal(registration.headers.get("set-cookie"), null);
  const login = await post("login", input);
  const cookie = login.headers.get("set-cookie")!;
  assert.match(cookie, /HttpOnly; Secure/);
  assert.equal(
    db.prepare("SELECT id FROM users").get()?.id,
    `supabase:${user.id}`,
  );
  const state = () =>
    fetch(base + "state", { headers: { cookie: cookie.split(";")[0] } });
  assert.equal((await state()).status, 200);
  const original = user.id;
  user.id = crypto.randomUUID();
  assert.equal((await state()).status, 401);
  assert.equal((await post("login", input)).status, 409);
  user.id = original;
  const reset = await post("reset-password", {
    token: "a".repeat(56),
    password: "new-synthetic",
  });
  assert.equal(reset.status, 200);
  assert.deepEqual(paths.slice(-3), ["verify", "user", "logout?scope=global"]);
  assert.equal((await state()).status, 401);
});
