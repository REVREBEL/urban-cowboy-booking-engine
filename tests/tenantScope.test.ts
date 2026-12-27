// Tenant scope for the private analytics and recovery routes.
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { analyticsSummary } from "../worker/d1-analytics.ts";
import { authorizeScopedRequest } from "../worker/auth.ts";
import { recoveryList } from "../worker/d1-recovery.ts";

const TEAM = "cow31-scope-test.cloudflareaccess.com";
const AUD = "cow31-scope-aud";
const TENANT = "urban-cowboy";
const OTHER = "other-property";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = publicKey.export({ format: "jwk" }) as { n: string; e: string };
const jwks = {
  keys: [{ kid: "scope-kid", kty: "RSA", alg: "RS256", use: "sig", n: jwk.n, e: jwk.e }],
};

const originalFetch = globalThis.fetch;
globalThis.fetch = (async (input: unknown) => {
  if (String(input) === `https://${TEAM}/cdn-cgi/access/certs`) {
    return new Response(JSON.stringify(jwks), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }
  return new Response("not found", { status: 404 });
}) as typeof fetch;

test.after(() => {
  globalThis.fetch = originalFetch;
});

const b64u = (value: string | Uint8Array) => Buffer.from(value).toString("base64url");

function token(email: string): string {
  const header = { alg: "RS256", typ: "JWT", kid: "scope-kid" };
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: "principal-1",
    email,
    groups: [] as string[],
    iss: `https://${TEAM}`,
    aud: AUD,
    exp: now + 600,
    nbf: now - 60,
  };
  const input = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(payload))}`;
  return `${input}.${b64u(sign("RSA-SHA256", Buffer.from(input), privateKey))}`;
}

const viewerJwt = token("viewer@example.com");
const adminJwt = token("admin@example.com");

function request(path: string, jwt: string): Request {
  return new Request(`https://example.com${path}`, {
    headers: { "cf-access-jwt-assertion": jwt },
  });
}

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE tenants (id TEXT PRIMARY KEY);
    CREATE TABLE locations (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL);
    CREATE TABLE analytics_daily (location_id TEXT, tenant_id TEXT NOT NULL, day TEXT NOT NULL, metric TEXT NOT NULL, value REAL NOT NULL, currency TEXT NOT NULL DEFAULT '');
    CREATE TABLE analytics_events (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, location_id TEXT, session_id TEXT, event_type TEXT NOT NULL, payload_json TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE guest_sessions (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, location_id TEXT);
    CREATE TABLE cart_abandonments (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE users (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, auth_provider TEXT NOT NULL DEFAULT 'cloudflare_access', external_subject TEXT NOT NULL, email TEXT NOT NULL COLLATE NOCASE, display_name TEXT, role TEXT NOT NULL DEFAULT 'viewer', status TEXT NOT NULL DEFAULT 'invited', is_global INTEGER NOT NULL DEFAULT 0, last_sign_in_at TEXT, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE user_locations (tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, location_id TEXT NOT NULL, PRIMARY KEY (tenant_id, user_id, location_id));
    CREATE TABLE audit_logs (id TEXT PRIMARY KEY, tenant_id TEXT, actor TEXT, action TEXT NOT NULL, target_type TEXT, target_id TEXT, metadata_json TEXT, created_at TEXT DEFAULT (datetime('now')));
  `);
  db.exec(readFileSync(new URL("../migration-history/0001-0048/0029_system_administration.sql", import.meta.url), "utf8"));
  // Use relative dates so tests don't become flaky when the 30-day window shifts.
  const testDay = new Date();
  testDay.setUTCDate(testDay.getUTCDate() - 5);
  const testDayStr = testDay.toISOString().split("T")[0];
  const testTimestamp = testDay.toISOString().replace("T", " ").split(".")[0] + "Z";
  db.prepare("INSERT INTO analytics_daily (tenant_id, location_id, day, metric, value, currency) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
    .run(TENANT, null, testDayStr, "revenue", 100, "");
  db.prepare("INSERT INTO analytics_daily (tenant_id, location_id, day, metric, value, currency) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
    .run(OTHER, null, testDayStr, "revenue", 9000, "");
  db.prepare("INSERT INTO guest_sessions (id, tenant_id) VALUES (?1, ?2)").run("session-own", TENANT);
  db.prepare("INSERT INTO guest_sessions (id, tenant_id) VALUES (?1, ?2)").run("session-other", OTHER);
  db.prepare("INSERT INTO cart_abandonments (id, session_id, created_at) VALUES (?1, ?2, ?3)")
    .run("cart-own", "session-own", testTimestamp);
  db.prepare("INSERT INTO cart_abandonments (id, session_id, created_at) VALUES (?1, ?2, ?3)")
    .run("cart-other", "session-other", testTimestamp);

  const queries: string[] = [];
  const bindings: unknown[][] = [];
  const d1 = {
    prepare(sql: string) {
      queries.push(sql);
      let params: unknown[] = [];
      const stmt = {
        get sql() {
          return sql;
        },
        get params() {
          return params;
        },
        bind(...values: unknown[]) {
          params = values;
          bindings.push(values);
          return stmt;
        },
        async all() {
          return { results: db.prepare(sql).all(...params), success: true };
        },
        async first() {
          return db.prepare(sql).get(...params) ?? null;
        },
        async run() {
          db.prepare(sql).run(...params);
          return { success: true };
        },
      };
      return stmt;
    },
    async batch(statements: Array<{ sql: string; params: unknown[] }>) {
      db.exec("BEGIN");
      try {
        for (const s of statements) db.prepare(s.sql).run(...s.params);
        db.exec("COMMIT");
        return [];
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };
  const env = {
    CF_ACCESS_TEAM_DOMAIN: TEAM,
    CF_ACCESS_AUD: AUD,
    ADMIN_EMAILS: "admin@example.com",
    PORTFOLIO_ADMIN_EMAILS: "admin@example.com,viewer@example.com",
    TENANT_ID: TENANT,
    DB: d1,
  };
  return { db, env, queries, bindings };
}

test("authorizeScopedRequest returns the configured tenant from server bindings", async () => {
  const f = fixture();
  try {
    const result = await authorizeScopedRequest(request("/api/analytics/summary", viewerJwt), f.env, "viewer");
    assert.ok(!(result instanceof Response));
    assert.equal(result.tenantId, TENANT);
  } finally {
    f.db.close();
  }
});

test("analytics binds the configured tenant and accepts a matching caller value", async () => {
  const f = fixture();
  try {
    const response = await analyticsSummary({
      request: request("/api/analytics/summary", viewerJwt),
      env: f.env,
    });
    assert.equal(response.status, 200);
    const body = await response.json() as { items: Array<{ tenant_id: string }> };
    assert.deepEqual(body.items.map((row) => row.tenant_id), [TENANT]);
    // COW-163/165: the directory overlay may read users rows before the
    // analytics read. Every analytics bind must use the configured tenant and
    // never the other tenant; report filter binds are separate values.
    // The daily query binds tenant, from, to; the event query adds more.
    // Check that tenant appears as a binding and other tenant does not.
    assert.ok(f.bindings.some((b) => b.includes(TENANT)));
    assert.ok(!f.bindings.some((b) => b.includes(OTHER)));
  } finally {
    f.db.close();
  }
});

test("cross-tenant analytics is denied before D1 is queried", async () => {
  const f = fixture();
  try {
    const response = await analyticsSummary({
      request: request("/api/analytics/summary?tenant=other-property", viewerJwt),
      env: f.env,
    });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: "forbidden" });
    assert.equal(f.queries.length, 0);
  } finally {
    f.db.close();
  }
});

test("recovery binds the configured tenant for an admin", async () => {
  const f = fixture();
  try {
    const response = await recoveryList({ request: request("/api/recovery", adminJwt), env: f.env });
    assert.equal(response.status, 200);
    const body = await response.json() as { items: Array<{ id: string }> };
    assert.deepEqual(body.items.map((row) => row.id), ["cart-own"]);
    assert.deepEqual(f.bindings.filter((b) => b.length === 1), [[TENANT]]);
  } finally {
    f.db.close();
  }
});

test("an admin cannot select another tenant's guest data", async () => {
  const f = fixture();
  try {
    const response = await recoveryList({
      request: request("/api/recovery?tenant=other-property", adminJwt),
      env: f.env,
    });
    assert.equal(response.status, 403);
    assert.equal(f.queries.length, 0);
  } finally {
    f.db.close();
  }
});

test("a viewer cannot reach recovery at any tenant", async () => {
  const f = fixture();
  try {
    const response = await recoveryList({ request: request("/api/recovery", viewerJwt), env: f.env });
    assert.equal(response.status, 403);
    // COW-163: a directory lookup (users table only) may run before the role
    // check so directory grants/kill-switches apply. Guest data is still
    // never read for a denied caller.
    assert.equal(
      f.queries.filter((q) => /guest_sessions|cart_abandonments/.test(q)).length,
      0,
      "denied viewers never touch guest recovery data",
    );
  } finally {
    f.db.close();
  }
});

test("missing tenant scope fails closed before D1 is queried", async () => {
  const f = fixture();
  try {
    const env = { ...f.env };
    delete env.TENANT_ID;
    const response = await analyticsSummary({ request: request("/api/analytics/summary", viewerJwt), env });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "tenant_scope_not_configured" });
    assert.equal(f.queries.length, 0);
  } finally {
    f.db.close();
  }
});
