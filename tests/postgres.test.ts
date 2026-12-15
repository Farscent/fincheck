import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { postgresOptions, PROJECT_URL } from "../server/postgres-config.ts";
import { postgresSql } from "../server/postgres.ts";
import { testDatabase } from "./test-database.ts";
import { createAccountToken } from "../server/account-recovery.ts";

test("Supabase validates the expected project, session pooler and verified TLS",()=>{
  const ref = new URL(PROJECT_URL).hostname.split(".")[0];
  const connection=`postgresql://postgres.${ref}:test@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres`;
  const options=postgresOptions({SUPABASE_DB_URL:connection+"?sslmode=disable&host=example.com"});
  assert.equal(options.connectionString,connection);
  assert.deepEqual(options.ssl,{rejectUnauthorized:true});
  assert.throws(()=>postgresOptions({SUPABASE_DB_URL:connection.replace(ref,"anotherproject")}));
  assert.throws(()=>postgresOptions({SUPABASE_DB_URL:connection.replace(":5432",":6543")}));
  assert.throws(()=>postgresOptions({SUPABASE_DB_URL:connection,SUPABASE_DB_TLS:"local"}));
  assert.throws(()=>postgresOptions({SUPABASE_DB_URL:PROJECT_URL}));
  assert.throws(()=>postgresOptions({NEXT_PUBLIC_SUPABASE_URL:PROJECT_URL}));
  assert.equal(postgresSql("SELECT ? AS first, '?' AS literal, ? AS second"),"SELECT $1 AS first, '?' AS literal, $2 AS second");
});

if (process.env.FINCHECK_TEST_POSTGRES_URL) test("Postgres persists session data, rejects parallel writers and enforces ownership across accounts",()=>{
  const db=testDatabase();
  const user=randomUUID(), other=randomUUID(), wallet=randomUUID();
  try {
    assert.throws(()=>testDatabase(),/already has a runtime/);
    for(const id of [user,other])db.prepare("INSERT INTO users VALUES(?,?,?,?,?)").run(id,id+"@example.invalid","test","Test",new Date().toISOString());
    db.prepare("INSERT INTO money_accounts(id,user_id,kind,name,created_at) VALUES(?,?,'cash','',?)").run(wallet,user,new Date().toISOString());
    assert.throws(()=>db.prepare("INSERT INTO account_transfers(id,user_id,kind,from_account,to_account,amount,transaction_date,created_at,updated_at) VALUES(?,?,'transfer',?,?,5000000000,'2026-12-01','now','now')").run(randomUUID(),other,wallet,wallet),{code:"23503"});
    db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(randomUUID(),user,Date.now()+86400000);
    createAccountToken(db,user,"reset");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM account_tokens WHERE user_id=?").get(user)?.n,1);
    assert.equal(db.prepare("SELECT SUM(amount) AS n FROM (VALUES (5000000000::bigint),(1000000000::bigint)) t(amount)").get()?.n,6_000_000_000);
    assert.equal(db.prepare("SELECT count(*) AS n FROM pg_tables WHERE schemaname='fincheck_private' AND NOT rowsecurity").get()?.n,0);
  } finally {db.close();}
  const next=testDatabase();
  try {
    assert.equal(next.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id=? AND expires>?").get(user,Date.now())?.n,1);
  } finally {next.close();}
});
