import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { createD1Client } from "../scripts/lib/d1-rest.mjs";
import { D1_TARGET, D1_STAGING_TARGET } from "../scripts/lib/d1-target.mjs";

const response = result => Response.json({ success: true, result });
const completed = { status: "complete" };
const active = { status: "active", at_bookmark: "bookmark" };

test("D1 client pins the approved database UUID and refuses other targets", async () => {
  assert.throws(() => createD1Client({ ...D1_TARGET, databaseId: "other" }, "token"), /approved/);
  let observed;
  const client = createD1Client(D1_STAGING_TARGET, "token", { fetchImpl: async (url, init) => {
    observed = [String(url), JSON.parse(init.body), init.headers.Authorization];
    return response([{ success: true, results: [{ n: 1 }] }]);
  }});
  assert.deepEqual(await client.query("SELECT 1"), [{ n: 1 }]);
  assert.deepEqual(observed, [
    "https://api.cloudflare.com/client/v4/accounts/" + D1_STAGING_TARGET.accountId +
      "/d1/database/" + D1_STAGING_TARGET.databaseId + "/query",
    { sql: "SELECT 1" }, "Bearer token",
  ]);
});

test("D1 client forwards bound query params only when supplied", async () => {
  const bodies = [];
  const client = createD1Client(D1_TARGET, "token", { fetchImpl: async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return response([{ success: true, results: [{ x: bodies.length }] }]);
  }});
  assert.deepEqual(await client.query("SELECT ?1 AS x", ["bound"]), [{ x: 1 }]);
  assert.deepEqual(await client.query("SELECT 2 AS x"), [{ x: 2 }]);
  assert.deepEqual(bodies, [{ sql: "SELECT ?1 AS x", params: ["bound"] }, { sql: "SELECT 2 AS x" }]);
});

test("D1 export polls to completion and writes a private backup without forwarding the API token", async () => {
  const dir = mkdtempSync(join(tmpdir(), "d1-rest-test-"));
  const destination = join(dir, "backup.sql");
  const sql = "SELECT 1;\n".repeat(200);
  const calls = [];
  const client = createD1Client(D1_TARGET, "token", { sleep: async () => {}, fetchImpl: async (url, init) => {
    calls.push([String(url), init]);
    if (calls.length === 1) {
      assert.match(String(url), /\/d1\/database\/[^/]+\/export$/);
      assert.deepEqual(JSON.parse(init.body), { output_format: "polling" });
      return response(active);
    }
    if (calls.length === 2) return response({ ...completed, result: { signed_url: "https://example.test/export" } });
    assert.equal(init.headers, undefined);
    return new Response(sql);
  }});
  try {
    await client.exportSql(destination);
    assert.equal(readFileSync(destination, "utf8"), sql);
    assert.equal(statSync(destination).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(calls[1][1].body), { output_format: "polling", current_bookmark: "bookmark" });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("D1 seed SQL executes through the query endpoint as a multi-statement batch", async () => {
  let observed;
  const client = createD1Client(D1_TARGET, "token", { fetchImpl: async (url, init) => {
    observed = [String(url), JSON.parse(init.body), init.headers.Authorization];
    return response([{ success: true, results: [] }, { success: true, results: [] }]);
  }});
  const sql = "INSERT INTO locations(id) VALUES ('a');\nINSERT INTO locations(id) VALUES ('b');";
  await client.executeSql(sql);
  assert.match(observed[0], /\/d1\/database\/[^/]+\/query$/);
  assert.deepEqual(observed[1], { sql });
  assert.equal(observed[2], "Bearer token");
});

test("D1 import refuses a failed checksum before initiating ingestion", async () => {
  const dir = mkdtempSync(join(tmpdir(), "d1-rest-test-"));
  const file = join(dir, "seed.sql");
  writeFileSync(file, "SELECT 1;");
  let calls = 0;
  const client = createD1Client(D1_TARGET, "token", { fetchImpl: async (url, init) => {
    calls++;
    if (calls === 1) return response({ filename: "seed.sql", upload_url: "https://example.test/upload" });
    assert.equal(init.headers, undefined);
    return new Response(null, { headers: { etag: "wrong" } });
  }});
  try {
    await assert.rejects(client.importSql(file), /checksum/);
    assert.equal(calls, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("D1 import verifies upload then waits for confirmed completion", async () => {
  const dir = mkdtempSync(join(tmpdir(), "d1-rest-test-"));
  const file = join(dir, "seed.sql");
  const sql = "SELECT 1;";
  const etag = createHash("md5").update(sql).digest("hex");
  writeFileSync(file, sql);
  let calls = 0;
  const client = createD1Client(D1_TARGET, "token", { sleep: async () => {}, fetchImpl: async (url, init) => {
    calls++;
    if (calls === 1) {
      assert.deepEqual(JSON.parse(init.body), { action: "init", etag });
      return response({ filename: "seed.sql", upload_url: "https://example.test/upload" });
    }
    if (calls === 2) return new Response(null, { headers: { etag } });
    if (calls === 3) {
      assert.deepEqual(JSON.parse(init.body), { action: "ingest", etag, filename: "seed.sql" });
      return response(active);
    }
    assert.deepEqual(JSON.parse(init.body), { action: "poll", current_bookmark: "bookmark" });
    return response(completed);
  }});
  try { await client.importSql(file); assert.equal(calls, 4); }
  finally { rmSync(dir, { recursive: true, force: true }); }
});


test("D1 polling rejects a completed operation explicitly marked unsuccessful", async () => {
  const dir = mkdtempSync(join(tmpdir(), "d1-rest-test-"));
  const file = join(dir, "seed.sql");
  writeFileSync(file, "SELECT 1;");
  let calls = 0;
  const client = createD1Client(D1_TARGET, "token", { sleep: async () => {}, fetchImpl: async (url, init) => {
    calls++;
    if (calls === 1) return response({ filename: "seed.sql", upload_url: "https://example.test/upload" });
    if (calls === 2) return new Response(null, { headers: { etag: createHash("md5").update("SELECT 1;").digest("hex") } });
    if (calls === 3) return response(active);
    return response({ status: "complete", success: false });
  }});
  try {
    await assert.rejects(client.importSql(file), /completed unsuccessfully/);
    assert.equal(calls, 4);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
