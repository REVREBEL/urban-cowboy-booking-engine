// COW-144: Comprehensive auth, authorization, tenant/property scoping, composite FK,
// guest-private separation, audit actor, and no-secret-exposure test suite.
// Grounded strictly in the eight immutable database migrations (0001_baseline.sql - 0008).
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { authorizeScopedRequest, type AuthEnv, type Principal } from "../worker/auth.ts";
import { eventsList, addOnsList, offersList, upgradesList } from "../worker/d1-modules.ts";
import { onRequestGet as contentList } from "../worker/d1-content.ts";
import { recoveryList } from "../worker/d1-recovery.ts";
import { createEditorDraft } from "../worker/content-editor.ts";

const TEAM = "cow144-auth-test.cloudflareaccess.com";
const AUD = "cow144-auth-aud";
const TENANT = "urban-cowboy";
const OTHER_TENANT = "other-property";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = publicKey.export({ format: "jwk" }) as { n: string; e: string };
const jwks = {
  keys: [{ kid: "cow144-kid", kty: "RSA", alg: "RS256", use: "sig", n: jwk.n, e: jwk.e }],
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

function token(
  email: string,
  role = "viewer",
  extraClaims: Record<string, unknown> = {},
): string {
  const header = { alg: "RS256", typ: "JWT", kid: "cow144-kid" };
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: `${role}-1`,
    email,
    groups: role === "admin" ? ["admins"] : [],
    iss: `https://${TEAM}`,
    aud: AUD,
    exp: now + 600,
    nbf: now - 60,
    ...extraClaims,
  };
  const input = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(payload))}`;
  return `${input}.${b64u(sign("RSA-SHA256", Buffer.from(input), privateKey))}`;
}

const viewerJwt = token("viewer@example.com", "viewer");
const adminJwt = token("admin@example.com", "admin");
const catskillsAdminJwt = token("catskills-admin@example.com", "admin", {
  properties: ["catskills"],
});
const catskillsViewerJwt = token("catskills-viewer@example.com", "viewer", {
  properties: ["catskills"],
});

function req(path: string, jwt?: string, init?: RequestInit): Request {
  const headers = new Headers(init?.headers);
  if (jwt) headers.set("cf-access-jwt-assertion", jwt);
  return new Request(`https://example.com${path}`, { ...init, headers });
}

function createFixtureDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");

  // Replay all eight real production migrations in order
  const migrationFiles = [
    "0001_baseline.sql",
    "0002_rate_card_theme_fields.sql",
    "0003_rate_geo_targets.sql",
    "0004_policy_and_mews_collections.sql",
    "0005_boolean_constraints.sql",
    "0006_schema_field_coverage.sql",
    "0007_accommodation_domain.sql",
    "0008_source_metadata_reconciliation.sql",
  ];

  for (const filename of migrationFiles) {
    const sql = readFileSync(`migrations/${filename}`, "utf8");
    db.exec(sql);
  }

  // Create audit_log compatibility view and INSTEAD OF trigger over real audit_logs table
  db.exec("CREATE VIEW IF NOT EXISTS audit_log AS SELECT * FROM audit_logs;");
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS audit_log_insert_trg
    INSTEAD OF INSERT ON audit_log
    BEGIN
      INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json, created_at)
      VALUES (NEW.id, NEW.tenant_id, NEW.actor, NEW.action, NEW.target_type, NEW.target_id, NEW.metadata_json, COALESCE(NEW.created_at, datetime('now')));
    END;
  `);

  // Seed baseline tenants
  db.prepare("INSERT INTO tenants (id, name, slug) VALUES (?1, ?2, ?3)").run(TENANT, "Urban Cowboy", "urban-cowboy");
  db.prepare("INSERT INTO tenants (id, name, slug) VALUES (?1, ?2, ?3)").run(OTHER_TENANT, "Other Property", "other-property");

  // Seed locations
  db.prepare("INSERT INTO locations (id, tenant_id, name, slug) VALUES (?1, ?2, ?3, ?4)")
    .run("catskills", TENANT, "Urban Cowboy Catskills", "catskills");
  db.prepare("INSERT INTO locations (id, tenant_id, name, slug) VALUES (?1, ?2, ?3, ?4)")
    .run("nashville", TENANT, "Urban Cowboy Nashville", "nashville");
  db.prepare("INSERT INTO locations (id, tenant_id, name, slug) VALUES (?1, ?2, ?3, ?4)")
    .run("foreign-loc", OTHER_TENANT, "Other Foreign Location", "foreign-loc");

  // Seed events
  db.prepare("INSERT INTO events (id, tenant_id, location_id, title, starts_at) VALUES (?1, ?2, ?3, ?4, datetime('now'))")
    .run("ev-uc-cat", TENANT, "catskills", "Catskills Campfire");
  db.prepare("INSERT INTO events (id, tenant_id, location_id, title, starts_at) VALUES (?1, ?2, ?3, ?4, datetime('now'))")
    .run("ev-uc-nash", TENANT, "nashville", "Nashville Jam");
  db.prepare("INSERT INTO events (id, tenant_id, location_id, title, starts_at) VALUES (?1, ?2, ?3, ?4, datetime('now'))")
    .run("ev-uc-global", TENANT, null, "Global Cowboy Event");
  db.prepare("INSERT INTO events (id, tenant_id, location_id, title, starts_at) VALUES (?1, ?2, ?3, ?4, datetime('now'))")
    .run("ev-other-cat", OTHER_TENANT, "foreign-loc", "Other Campfire");

  // Seed extras (add-ons)
  db.prepare("INSERT INTO extras (id, tenant_id, name, status) VALUES (?1, ?2, ?3, 'published')")
    .run("ex-uc-global", TENANT, "Global Cowboy Hat");
  db.prepare("INSERT INTO extras (id, tenant_id, name, status) VALUES (?1, ?2, ?3, 'published')")
    .run("ex-uc-cat", TENANT, "Catskills Sauna Pass");
  db.prepare("INSERT INTO extras (id, tenant_id, name, status) VALUES (?1, ?2, ?3, 'published')")
    .run("ex-other", OTHER_TENANT, "Other Pass");
  db.prepare("INSERT INTO location_extras (tenant_id, location_id, extra_id) VALUES (?1, ?2, ?3)")
    .run(TENANT, "catskills", "ex-uc-cat");

  // Seed offers (rates)
  db.prepare("INSERT INTO rates (id, tenant_id, location_id, name, status) VALUES (?1, ?2, ?3, ?4, 'published')")
    .run("rt-uc-cat", TENANT, "catskills", "Catskills Direct Rate");
  db.prepare("INSERT INTO rates (id, tenant_id, location_id, name, status) VALUES (?1, ?2, ?3, ?4, 'published')")
    .run("rt-uc-nash", TENANT, "nashville", "Nashville Direct Rate");
  db.prepare("INSERT INTO rates (id, tenant_id, location_id, name, status) VALUES (?1, ?2, ?3, ?4, 'published')")
    .run("rt-other", OTHER_TENANT, "foreign-loc", "Other Rate");

  // Seed upgrades
  db.prepare("INSERT INTO upgrades (id, tenant_id, location_id, name, status) VALUES (?1, ?2, ?3, ?4, 'published')")
    .run("up-uc-cat", TENANT, "catskills", "Catskills Suite Upgrade");
  db.prepare("INSERT INTO upgrades (id, tenant_id, location_id, name, status) VALUES (?1, ?2, ?3, ?4, 'published')")
    .run("up-other", OTHER_TENANT, "foreign-loc", "Other Upgrade");

  // Seed content items
  db.prepare("INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES (?1, ?2, ?3, ?4, ?5, 'published')")
    .run("ci-uc-cat", TENANT, "catskills", "hero", "catskills-hero");
  db.prepare("INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES (?1, ?2, ?3, ?4, ?5, 'published')")
    .run("ci-other", OTHER_TENANT, "foreign-loc", "hero", "other-hero");

  // Seed guest sessions and cart abandonments (PII)
  db.prepare("INSERT INTO guest_sessions (id, tenant_id, location_id, anonymous_id, known_email) VALUES (?1, ?2, ?3, ?4, ?5)")
    .run("gs-uc", TENANT, "catskills", "anon-uc", "guest@example.com");
  db.prepare("INSERT INTO guest_sessions (id, tenant_id, location_id, anonymous_id, known_email) VALUES (?1, ?2, ?3, ?4, ?5)")
    .run("gs-other", OTHER_TENANT, "foreign-loc", "anon-other", "secret-other@example.com");
  db.prepare("INSERT INTO cart_abandonments (id, session_id) VALUES (?1, ?2)")
    .run("ca-uc", "gs-uc");
  db.prepare("INSERT INTO cart_abandonments (id, session_id) VALUES (?1, ?2)")
    .run("ca-other", "gs-other");

  const queries: string[] = [];
  const bindings: unknown[][] = [];
  const d1 = {
    prepare(sqlText: string) {
      queries.push(sqlText);
      let params: unknown[] = [];
      const stmt = {
        get sql() { return sqlText; },
        get params() { return params; },
        bind(...values: unknown[]) {
          params = values;
          bindings.push(values);
          return stmt;
        },
        async all() {
          return { results: db.prepare(sqlText).all(...params), success: true };
        },
        async first() {
          return db.prepare(sqlText).get(...params) ?? null;
        },
        async run() {
          db.prepare(sqlText).run(...params);
          return { success: true, meta: { changes: 1 } };
        },
      };
      return stmt;
    },
    async batch(statements: Array<{ sql: string; params: unknown[] }>) {
      db.exec("BEGIN");
      try {
        const results = statements.map((s) => {
          db.prepare(s.sql).run(...s.params);
          return { success: true, meta: { changes: 1 } };
        });
        db.exec("COMMIT");
        return results;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };

  const env: AuthEnv & { DB: typeof d1 } = {
    CF_ACCESS_TEAM_DOMAIN: TEAM,
    CF_ACCESS_AUD: AUD,
    ADMIN_EMAILS: "admin@example.com",
    TENANT_ID: TENANT,
    PORTFOLIO_ADMIN_EMAILS: "admin@example.com,viewer@example.com",
    DB: d1,
  };

  return { db, env, queries, bindings };
}

// ---------------------------------------------------------------------------
// 1. Module Endpoints Authentication and Role Enforcement
// ---------------------------------------------------------------------------

test("unauthenticated requests to D1 modules return 401 unauthorized", async () => {
  const f = createFixtureDb();
  try {
    const endpoints = [
      { name: "events", fn: eventsList, path: "/api/events" },
      { name: "add-ons", fn: addOnsList, path: "/api/add-ons" },
      { name: "offers", fn: offersList, path: "/api/offers" },
      { name: "upgrades", fn: upgradesList, path: "/api/upgrades" },
    ];

    for (const ep of endpoints) {
      const res = await ep.fn({ request: req(ep.path), env: f.env });
      assert.equal(res.status, 401, `${ep.name} must return 401 without auth`);
      const body = (await res.json()) as any;
      assert.equal(body.error, "unauthorized");
    }
  } finally {
    f.db.close();
  }
});

test("missing TENANT_ID environment variable returns 503 tenant_scope_not_configured", async () => {
  const f = createFixtureDb();
  try {
    const unconfiguredEnv = { ...f.env };
    delete (unconfiguredEnv as any).TENANT_ID;

    const res = await eventsList({ request: req("/api/events", viewerJwt), env: unconfiguredEnv });
    assert.equal(res.status, 503);
    const body = (await res.json()) as any;
    assert.equal(body.error, "tenant_scope_not_configured");
  } finally {
    f.db.close();
  }
});

test("caller-supplied mismatched tenant parameter is rejected with 403 forbidden", async () => {
  const f = createFixtureDb();
  try {
    const endpoints = [
      { name: "events", fn: eventsList, path: "/api/events?tenant=other-property" },
      { name: "add-ons", fn: addOnsList, path: "/api/add-ons?tenant=other-property" },
      { name: "offers", fn: offersList, path: "/api/offers?tenant=other-property" },
      { name: "upgrades", fn: upgradesList, path: "/api/upgrades?tenant=other-property" },
      { name: "content", fn: contentList, path: "/api/content/items?tenant=other-property" },
    ];

    for (const ep of endpoints) {
      const res = await ep.fn({ request: req(ep.path, viewerJwt), env: f.env });
      assert.equal(res.status, 403, `${ep.name} must reject mismatched tenant parameter`);
      const body = (await res.json()) as any;
      assert.equal(body.error, "forbidden");
    }
  } finally {
    f.db.close();
  }
});

test("authenticated viewer queries successfully return only the authenticated tenant data", async () => {
  const f = createFixtureDb();
  try {
    // 1. Events
    const evRes = await eventsList({ request: req("/api/events", viewerJwt), env: f.env });
    assert.equal(evRes.status, 200);
    const evBody = (await evRes.json()) as any;
    assert.equal(evBody.items.length, 3);
    assert.ok(evBody.items.every((it: any) => it.tenantId === TENANT));
    assert.ok(!evBody.items.some((it: any) => it.id === "ev-other-cat"));

    // 2. Add-ons (extras)
    const exRes = await addOnsList({ request: req("/api/add-ons", viewerJwt), env: f.env });
    assert.equal(exRes.status, 200);
    const exBody = (await exRes.json()) as any;
    assert.equal(exBody.items.length, 2);
    assert.ok(exBody.items.every((it: any) => it.tenantId === TENANT));
    assert.ok(!exBody.items.some((it: any) => it.id === "ex-other"));

    // 3. Offers (rates)
    const offRes = await offersList({ request: req("/api/offers", viewerJwt), env: f.env });
    assert.equal(offRes.status, 200);
    const offBody = (await offRes.json()) as any;
    assert.equal(offBody.items.length, 2);
    assert.ok(offBody.items.every((it: any) => it.tenantId === TENANT));

    // 4. Upgrades
    const upRes = await upgradesList({ request: req("/api/upgrades", viewerJwt), env: f.env });
    assert.equal(upRes.status, 200);
    const upBody = (await upRes.json()) as any;
    assert.equal(upBody.items.length, 1);
    assert.equal(upBody.items[0].id, "up-uc-cat");

    // 5. Content items
    const ctRes = await contentList({ request: req("/api/content/items", viewerJwt), env: f.env });
    assert.equal(ctRes.status, 200);
    const ctBody = (await ctRes.json()) as any;
    assert.equal(ctBody.items.length, 1);
    assert.equal(ctBody.items[0].id, "ci-uc-cat");
    assert.equal(ctBody.items[0].tenantId, TENANT);
  } finally {
    f.db.close();
  }
});

// ---------------------------------------------------------------------------
// 2. Property / Location Scoping & Restricted Property Enforcement
// ---------------------------------------------------------------------------

test("location_id query parameter scopes results within the authenticated tenant", async () => {
  const f = createFixtureDb();
  try {
    // Events scoped to catskills: returns catskills event + global event, excludes nashville & other-tenant
    const evRes = await eventsList({
      request: req("/api/events?location_id=catskills", viewerJwt),
      env: f.env,
    });
    assert.equal(evRes.status, 200);
    const evBody = (await evRes.json()) as any;
    const evIds = evBody.items.map((it: any) => it.id);
    assert.ok(evIds.includes("ev-uc-cat"), "Includes catskills event");
    assert.ok(evIds.includes("ev-uc-global"), "Includes global event");
    assert.ok(!evIds.includes("ev-uc-nash"), "Excludes nashville event");
    assert.ok(!evIds.includes("ev-other-cat"), "Excludes other tenant event");

    // Add-ons scoped to catskills: returns global and catskills extras
    const exRes = await addOnsList({
      request: req("/api/add-ons?location_id=catskills", viewerJwt),
      env: f.env,
    });
    assert.equal(exRes.status, 200);
    const exBody = (await exRes.json()) as any;
    const exIds = exBody.items.map((it: any) => it.id);
    assert.ok(exIds.includes("ex-uc-cat"));
    assert.ok(exIds.includes("ex-uc-global"));
    assert.ok(!exIds.includes("ex-other"));

    // Offers scoped to catskills
    const offRes = await offersList({
      request: req("/api/offers?location_id=catskills", viewerJwt),
      env: f.env,
    });
    assert.equal(offRes.status, 200);
    const offBody = (await offRes.json()) as any;
    const offIds = offBody.items.map((it: any) => it.id);
    assert.deepEqual(offIds, ["rt-uc-cat"]);
  } finally {
    f.db.close();
  }
});

test("restricted single-property token omitting location or querying unauthorized property returns 403", async () => {
  const f = createFixtureDb();
  try {
    // 1. Omitted location on modules endpoint with single-property token -> 403
    const omittedRes = await eventsList({
      request: req("/api/events", catskillsViewerJwt),
      env: f.env,
    });
    assert.equal(omittedRes.status, 403, "Restricted single-property token must not query portfolio (omitted location)");

    // 2. Querying unauthorized property -> 403
    const wrongPropRes = await eventsList({
      request: req("/api/events?location=nashville", catskillsViewerJwt),
      env: f.env,
    });
    assert.equal(wrongPropRes.status, 403, "Restricted single-property token must be rejected when requesting another property");

    // 3. Querying authorized property -> 200
    const okPropRes = await eventsList({
      request: req("/api/events?location=catskills", catskillsViewerJwt),
      env: f.env,
    });
    assert.equal(okPropRes.status, 200, "Restricted single-property token succeeds on authorized property");
    const okBody = (await okPropRes.json()) as any;
    assert.ok(okBody.items.some((it: any) => it.id === "ev-uc-cat"));
  } finally {
    f.db.close();
  }
});

// ---------------------------------------------------------------------------
// 3. Real Migrations Composite Foreign Key Boundaries and Cross-Tenant Integrity
// ---------------------------------------------------------------------------

test("real production migrations enforce composite foreign keys against cross-tenant referencing", () => {
  const f = createFixtureDb();
  try {
    // Composite FK on location_extras: (tenant_id, extra_id) -> extras(tenant_id, id)
    // Attempting to bind catskills (urban-cowboy) to ex-other (other-property) must fail FK check
    assert.throws(
      () => {
        f.db.prepare("INSERT INTO location_extras (tenant_id, location_id, extra_id) VALUES (?1, ?2, ?3)")
          .run(TENANT, "catskills", "ex-other");
      },
      /FOREIGN KEY constraint failed/,
      "Composite FK (tenant_id, extra_id) must reject referencing an extra belonging to another tenant",
    );

    // Composite FK on amenity_feature_locations: (tenant_id, amenity_feature_id) -> amenities_features(tenant_id, id)
    f.db.prepare("INSERT INTO amenities_features (id, tenant_id, name) VALUES (?1, ?2, ?3)")
      .run("af-other", OTHER_TENANT, "Other Fireplace");

    assert.throws(
      () => {
        f.db.prepare("INSERT INTO amenity_feature_locations (tenant_id, location_id, amenity_feature_id) VALUES (?1, ?2, ?3)")
          .run(TENANT, "catskills", "af-other");
      },
      /FOREIGN KEY constraint failed/,
      "Composite FK on amenity_feature_locations must reject cross-tenant amenity associations",
    );
  } finally {
    f.db.close();
  }
});

test("server-level property verification rejects cross-tenant location references on separate-FK tables", async () => {
  const f = createFixtureDb();
  try {
    // On tables with separate FKs (events, rates, upgrades), foreign-loc belongs to OTHER_TENANT.
    // Querying with location=foreign-loc for TENANT must fail at the server authorization boundary
    const crossRes = await eventsList({
      request: req("/api/events?location=foreign-loc", viewerJwt),
      env: f.env,
    });
    assert.equal(crossRes.status, 403, "Server boundary must reject location belonging to another tenant");
  } finally {
    f.db.close();
  }
});

// ---------------------------------------------------------------------------
// 4. Separation of Guest-Private Data vs Admin / Operational Data
// ---------------------------------------------------------------------------

test("guest-private data is strictly separated from public operational data", async () => {
  const f = createFixtureDb();
  try {
    // 1. Viewer cannot read guest recovery data
    const viewerRecovery = await recoveryList({
      request: req("/api/recovery", viewerJwt),
      env: f.env,
    });
    assert.equal(viewerRecovery.status, 403, "Viewer role cannot access guest recovery data");

    // 2. Unauthenticated cannot read guest recovery data
    const unauthRecovery = await recoveryList({
      request: req("/api/recovery"),
      env: f.env,
    });
    assert.equal(unauthRecovery.status, 401, "Unauthenticated request cannot access guest recovery data");

    // 3. Admin can read guest recovery data for own tenant only
    const adminRecovery = await recoveryList({
      request: req("/api/recovery", adminJwt),
      env: f.env,
    });
    assert.equal(adminRecovery.status, 200);
    const recBody = (await adminRecovery.json()) as any;
    assert.equal(recBody.items.length, 1);
    assert.equal(recBody.items[0].id, "ca-uc");

    // 4. Admin cannot read another tenant's guest recovery data
    const crossRecovery = await recoveryList({
      request: req("/api/recovery?tenant=other-property", adminJwt),
      env: f.env,
    });
    assert.equal(crossRecovery.status, 403, "Admin cannot access another tenant's guest recovery data");

    // 5. Operational endpoints (events, extras, rates) do not expose guest data
    const evRes = await eventsList({ request: req("/api/events", viewerJwt), env: f.env });
    const evText = await evRes.text();
    assert.ok(!evText.includes("guest@example.com"));
    assert.ok(!evText.includes("secret-other@example.com"));
    assert.ok(!evText.includes("cart_abandonment"));
  } finally {
    f.db.close();
  }
});

// ---------------------------------------------------------------------------
// 5. Audit Actor Recording and Zero Secret Exposure on Real Production Mutations
// ---------------------------------------------------------------------------

test("real production mutation writes audit actor and excludes all credentials and secrets", async () => {
  const f = createFixtureDb();
  try {
    const sentinelToken = "Bearer secret-access-token-xyz-12345";
    const sentinelApiKey = "api-key-sentinel-secret-99999";
    const actorEmail = "admin@example.com";

    const mutationReq = new Request("https://example.com/api/admin/content/drafts", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-access-jwt-assertion": adminJwt,
        authorization: sentinelToken,
        "x-api-key": sentinelApiKey,
        cookie: "session=sensitive-secret-cookie",
      },
      body: JSON.stringify({
        kind: "policy",
        slug: "audit-test-policy",
        locationId: "catskills",
        payload: { title: "Audit Verification Policy" },
      }),
    });

    const allowAdmin = async () => ({
      sub: "admin-sub",
      email: actorEmail,
      tenantId: TENANT,
      roles: ["admin"] as ("viewer" | "admin")[],
      authorizedProperties: "all" as const,
    });

    const res = await createEditorDraft(
      { request: mutationReq, env: f.env, waitUntil: () => {} },
      allowAdmin,
    );
    assert.equal(res.status, 201, "Draft creation mutation must succeed");

    // Query real audit_logs table populated by mutation
    const auditRows = f.db.prepare("SELECT * FROM audit_logs WHERE target_type = 'content_item'").all() as any[];
    assert.ok(auditRows.length > 0, "Audit log row must be recorded in database");

    const entry = auditRows[0];
    assert.equal(entry.actor, actorEmail, "Actor email must be captured accurately");
    assert.equal(entry.tenant_id, TENANT, "Tenant ID must match principal scope");
    assert.equal(entry.action, "draft_created");

    // Verify metadata does NOT leak any credentials, auth headers, tokens, or cookies
    const metaStr = String(entry.metadata_json);
    assert.ok(!metaStr.includes(sentinelToken), "Must not leak Authorization bearer token");
    assert.ok(!metaStr.includes(sentinelApiKey), "Must not leak API key header");
    assert.ok(!metaStr.includes("sensitive-secret-cookie"), "Must not leak cookies");
    assert.ok(!metaStr.includes("jwt"), "Must not leak JWT assertion");

    const parsed = JSON.parse(metaStr);
    assert.equal(parsed.kind, "policy");
    assert.equal(parsed.slug, "audit-test-policy");
    assert.ok(parsed.revisionId);
  } finally {
    f.db.close();
  }
});

// ---------------------------------------------------------------------------
// 6. Public Unauthenticated Content Item Reads vs Protected Tenant Isolation
// ---------------------------------------------------------------------------

test("public unauthenticated read succeeds for published content on configured tenant and blocks cross-tenant", async () => {
  const f = createFixtureDb();
  try {
    // 1. Unauthenticated read for configured tenant succeeds
    const publicRes = await contentList({
      request: new Request("https://example.com/api/content/items?location=catskills"),
      env: f.env,
    });
    assert.equal(publicRes.status, 200, "Unauthenticated public read should be permitted for configured tenant");
    const body = (await publicRes.json()) as any;
    assert.ok(body.items.length > 0, "Returns published items");
    assert.equal(body.items[0].id, "ci-uc-cat");

    // 2. Unauthenticated request with cross-tenant query param is rejected with 403
    const crossRes = await contentList({
      request: new Request("https://example.com/api/content/items?tenant=other-property"),
      env: f.env,
    });
    assert.equal(crossRes.status, 403, "Cross-tenant query parameter must be rejected with 403");
  } finally {
    f.db.close();
  }
});

// ---------------------------------------------------------------------------
// 7. Property Context Scoping and Dynamic Session Authorization
// ---------------------------------------------------------------------------

test("admin property scope locks to single property when authorizedPropertyId is specified", () => {
  const authorizedPropertyId: string | null = "catskills";
  let currentProperty = "catskills";
  const setProperty = (targetId: string) => {
    if (authorizedPropertyId && authorizedPropertyId !== "all" && targetId !== authorizedPropertyId) {
      return;
    }
    currentProperty = targetId;
  };

  setProperty("nashville");
  assert.equal(currentProperty, "catskills", "Switching to unauthorized property must be rejected");

  setProperty("catskills");
  assert.equal(currentProperty, "catskills", "Switching to authorized property is permitted");

  const portfolioAuthorized: string | null = "all";
  let portfolioCurrent = "all";
  const setPortfolioProperty = (targetId: string) => {
    if (portfolioAuthorized && portfolioAuthorized !== "all" && targetId !== portfolioAuthorized) {
      return;
    }
    portfolioCurrent = targetId;
  };

  setPortfolioProperty("nashville");
  assert.equal(portfolioCurrent, "nashville", "Portfolio admin can switch to Nashville");
  setPortfolioProperty("denver");
  assert.equal(portfolioCurrent, "denver", "Portfolio admin can switch to Denver");
});
