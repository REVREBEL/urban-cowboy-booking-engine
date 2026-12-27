// COW-144: Comprehensive auth, authorization, tenant/property scoping, composite FK,
// guest-private separation, audit actor, and no-secret-exposure test suite.
// Grounded strictly in the eight immutable database migrations (0001_baseline.sql - 0008).
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { authorizeScopedRequest, type AuthEnv, type Principal } from "../worker/auth.ts";
import { eventsList, addOnsList, offersList, upgradesList } from "../worker/d1-modules.ts";
import { onRequestGet as contentList } from "../worker/d1-content.ts";
import { recoveryList } from "../worker/d1-recovery.ts";
import { createEditorDraft } from "../worker/content-editor.ts";
import { build } from "esbuild";
import { proxyDashboardRequest } from "../admin-app/lib/api-proxy.ts";
import { BOOKING_API_ORIGIN } from "../admin-app/lib/env.ts";
import { verifyAccessJwt } from "../worker/access.ts";
import { listAuthorizedProperties } from "../worker/property-access.ts";
import { sessionFromClaims, sessionFromVerifiedScope, can } from "../admin-app/lib/auth.ts";
import { getAdminSession, clearSessionCache } from "../admin-app/lib/session.ts";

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
    "0029_system_administration.sql",
  ];

  for (const filename of migrationFiles) {
    const sql = readFileSync(`migration-history/0001-0048/${filename}`, "utf8");
    db.exec(sql);
  }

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

  // Seed a policy owned by the test tenant for entity-link ownership checks
  db.prepare("INSERT INTO policies (id, tenant_id, type_id, name) VALUES (?1, ?2, ?3, ?4)")
    .run("audit-test-policy", TENANT, "property", "Audit Verification Policy");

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

  // Editorial entity links (migration 0009) used by the content editor.
  db.exec("CREATE TABLE IF NOT EXISTS editorial_entity_links (tenant_id TEXT NOT NULL, content_item_id TEXT NOT NULL, kind TEXT NOT NULL, group_location_id TEXT, location_id TEXT, building_id TEXT, room_type_id TEXT, room_type_group_id TEXT, amenity_id TEXT, policy_definition_id TEXT, activity_id TEXT, rate_id TEXT, extra_id TEXT, outlet_id TEXT, event_id TEXT, upgrade_id TEXT, icon_id TEXT, rate_theme_id TEXT, setting_id TEXT, copy_id TEXT, updated_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (tenant_id, content_item_id), FOREIGN KEY (tenant_id) REFERENCES tenants(id), FOREIGN KEY (content_item_id) REFERENCES content_items(id) ON DELETE CASCADE)");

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
        entityLink: { policyDefinitionId: "audit-test-policy" },
        payload: { title: "Audit Verification Policy", testMarker: sentinelApiKey },
      }),
    });

    const res = await createEditorDraft({ request: mutationReq, env: f.env, waitUntil: () => {} });
    assert.equal(res.status, 201, "Draft creation mutation must succeed");
    const responseText = await res.text();
    for (const marker of [sentinelToken, sentinelApiKey, adminJwt, "sensitive-secret-cookie"]) assert.ok(!responseText.includes(marker));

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
    assert.ok(!metaStr.includes(adminJwt), "Must not leak JWT assertion");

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

test("missing property grants never imply portfolio access", async () => {
  const f = createFixtureDb();
  try {
    const env = { ...f.env, PORTFOLIO_ADMIN_EMAILS: undefined, PORTFOLIO_ADMIN_GROUPS: undefined, PROPERTY_GRANTS: undefined };
    const denied = await eventsList({ request: req("/api/content/events", adminJwt), env });
    assert.equal(denied.status, 403);
  } finally { f.db.close(); }
});

test("real Worker and admin proxy enforce canonical property grants and deny unsupported operations", async (t) => {
  const bundled = await build({ entryPoints: ["worker/index.ts"], bundle: true, write: false, platform: "node", format: "esm" });
  const dir = mkdtempSync(join(tmpdir(), "cow144-worker-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "worker.mjs");
  writeFileSync(file, bundled.outputFiles[0].contents);
  const { default: worker } = await import(pathToFileURL(file).href);
  const f = createFixtureDb();
  const ctx = { waitUntil() {} } as any;
  const previousOrigin = process.env.API_BASE_URL;
  process.env.API_BASE_URL = BOOKING_API_ORIGIN;
  // Signed identity, no injected authorizer; use the production Worker dispatcher.
  const direct = (path: string, jwt: string, init?: RequestInit) => worker.fetch(req(path, jwt, init), f.env as any, ctx);
  try {
    const restricted = catskillsAdminJwt;
    const count = () => f.db.prepare("SELECT COUNT(*) AS n FROM content_items").get()?.n;
    const before = count();
    const scope = await direct("/api/admin/property-scope", restricted);
    assert.equal(scope.status, 200);
    const options = await scope.json() as any;
    assert.equal(options.portfolio, false);
    assert.deepEqual(options.items.map((row: any) => row.id), ["catskills"]);
    for (const path of [
      "/api/content/events", "/api/content/events?location=all",
      "/api/content/events?location=nashville", "/api/content/events?location=foreign-loc",
      "/api/content/events?location=catskills&location_id=nashville",
      "/api/content/events?location=", "/api/admin/icons", "/api/admin/amenities",
      "/api/admin/app-settings", "/api/admin/site-settings", "/api/analytics/summary",
      "/api/content/editor/items", "/api/content/editor/items/ci-uc-global",
      "/api/admin/rooms/unknown/photos", "/api/admin/rooms/unknown/hotspots",
      "/api/content/events/venues",
    ]) assert.equal((await direct(path, restricted)).status, 403, path);
    for (const tenant of [TENANT,OTHER_TENANT]) {
      f.db.prepare("UPDATE amenity_feature_categories SET name=?2 WHERE tenant_id=?1 AND id='rooms'").run(tenant,tenant+" rooms");
      f.db.prepare("UPDATE amenity_feature_types SET name=?2 WHERE tenant_id=?1 AND id='feature'").run(tenant,tenant+" feature");
    }
    f.db.prepare("UPDATE amenity_feature_categories SET name='Inactive outlet',active=0 WHERE tenant_id=?1 AND id='outlet'").run(TENANT);
    const refs = await direct("/api/admin/references",adminJwt);
    assert.equal(refs.status,200);
    const refsData = await refs.json() as any;
    assert.equal(refsData.tenantId,TENANT);
    assert.ok(refsData.domains.locations.every((row:any)=>row.tenant_id===TENANT));
    assert.equal(refsData.domains.amenity_feature_categories.find((r:any)=>r.id==="rooms").name,TENANT+" rooms");
    assert.ok(refsData.domains.amenity_feature_categories.every((r:any)=>r.tenant_id===TENANT));
    assert.equal(refsData.domains.amenity_feature_categories.find((r:any)=>r.id==="outlet").active,0);
    f.db.prepare("UPDATE amenity_feature_types SET active=0 WHERE tenant_id=? AND id='amenity'").run(TENANT);
    const narrowed = await direct("/api/admin/references?location=catskills",restricted);
    assert.equal(narrowed.status,200);
    const narrowData = await narrowed.json() as any;
    assert.deepEqual(narrowData.domains.locations.map((r:any)=>r.id),["catskills"]);
    assert.equal(narrowData.domains.amenity_feature_categories,undefined);
    for(const path of ["/api/admin/references","/api/admin/references?location=nashville","/api/admin/references?location=foreign-loc"]) assert.equal((await direct(path,restricted)).status,403);
    assert.equal((await worker.fetch(req("/api/admin/references"),f.env as any,ctx)).status,401);
    const createFeature = (categoryId:string,typeId:string,slug:string)=>direct("/api/admin/amenities-features",adminJwt,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:slug,slug,typeId,categoryId,isGlobal:true,locationIds:[]})});
    assert.equal((await createFeature("rooms","feature","verified-feature")).status,201);
    assert.equal((await createFeature("outlet","feature","inactive-feature")).status,400);
    assert.equal((await createFeature("rooms","amenity","missing-feature")).status,400);
    assert.equal(f.db.prepare("SELECT COUNT(*) n FROM amenities_features WHERE tenant_id=? AND slug IN ('inactive-feature','missing-feature')").get(TENANT)?.n,0);
    const allowed = await direct("/api/content/events?location=catskills", restricted);
    assert.equal(allowed.status, 200);
    assert.deepEqual((await allowed.json() as any).items.map((row: any) => row.id).sort(), ["ev-uc-cat","ev-uc-global"]);
    f.db.prepare("INSERT INTO media_assets (id,tenant_id,location_id,kind,original_filename) VALUES (?1,?2,?3,'image',?4)").run("asset-cat",TENANT,"catskills","catskills.jpg");
    f.db.prepare("INSERT INTO media_assets (id,tenant_id,location_id,kind,original_filename) VALUES (?1,?2,?3,'image',?4)").run("asset-nash",TENANT,"nashville","nashville.jpg");
    const scopedMedia = await direct("/api/admin/media?location=catskills", restricted);
    assert.equal(scopedMedia.status, 200);
    assert.deepEqual((await scopedMedia.json() as any).items.map((row:any)=>row.id), ["asset-cat"]);
    const unsupported = [
      ["POST", "/api/admin/icons"], ["POST", "/api/admin/icons/check"],
      ["PATCH", "/api/admin/icons/00000000-0000-0000-0000-000000000001/scope"],
      ["POST", "/api/admin/amenities-features"], ["PATCH", "/api/admin/amenities-features/fixture/scope"],
      ["PATCH", "/api/admin/amenities-features/fixture/icon"], ["POST", "/api/admin/app-settings"],
      ["PATCH", "/api/admin/app-settings/fixture"], ["POST", "/api/content/editor/items"],
      ["PATCH", "/api/content/editor/items/ci-uc-cat"], ["PATCH", "/api/content/editor/items/ci-uc-cat/metadata"],
      ["POST", "/api/content/editor/items/ci-uc-cat/publish"], ["POST", "/api/content/editor/items/ci-uc-cat/rollback"],
      ["POST", "/api/admin/rooms/fixture/hotspots"], ["PATCH", "/api/admin/rooms/fixture/hotspots/pin"],
      ["DELETE", "/api/admin/rooms/fixture/hotspots/pin"], ["POST", "/api/admin/rooms/fixture/hotspots/publish"],
      ["POST", "/api/admin/rooms/fixture/hotspots/rollback"], ["POST", "/api/admin/rooms/fixture/hotspots/plan"],
      ["POST", "/api/admin/rooms/fixture/hotspots/apply"], ["POST", "/api/content/snapshots"],
      ["POST", "/api/content/snapshots/rollback"], ["POST", "/api/content/events/preview"],
    ];
    for (const [method,path] of unsupported) {
      const init = {method,headers:{"content-type":"application/json"},body:"{}"};
      assert.equal((await direct(path,restricted,init)).status,403,method+" "+path);
      assert.equal((await direct(path,viewerJwt,init)).status,403,method+" "+path+" viewer");
    }
    assert.equal(count(), before);
    assert.equal((await direct("/api/admin/icons?location=nashville", restricted)).status,403);
    // Portfolio administrators and property-granted users may read scoped amenities.
    for (const [id, tenant, global, location] of [
      ["scope-cat", TENANT, 0, "catskills"],
      ["scope-nash", TENANT, 0, "nashville"],
      ["scope-other", OTHER_TENANT, 1, null],
    ] as const) {
      f.db.prepare("INSERT INTO amenities_features (id,tenant_id,name,is_global) VALUES (?1,?2,?3,?4)").run(id,tenant,id,global);
      if (location) f.db.prepare("INSERT INTO amenity_feature_locations (tenant_id,location_id,amenity_feature_id) VALUES (?1,?2,?3)").run(tenant,location,id);
    }
    for (const endpoint of ["/api/admin/amenities", "/api/admin/amenities-features"]) {
      for (const jwt of [adminJwt, restricted]) {
        const response = await direct(`${endpoint}?location=catskills`, jwt);
        assert.equal(response.status, 200);
        const items = (await response.json() as any).items;
        assert.ok(items.some((row:any) => row.id === "scope-cat"));
        assert.ok(items.some((row:any) => row.name === "verified-feature"));
        assert.ok(!items.some((row:any) => ["scope-nash", "scope-other"].includes(row.id)));
      }
      assert.equal((await direct(`${endpoint}?location=nashville`, restricted)).status, 403);
      assert.equal((await direct(`${endpoint}?location=foreign-loc`, adminJwt)).status, 403);
    }
    const attempt = { method: "POST", headers: {"content-type":"application/json"}, body: JSON.stringify({kind:"policy",slug:"forbidden-scope",locationId:"nashville",payload:{title:"Rejected"}}) };
    assert.equal((await direct("/api/content/editor/items", restricted, attempt)).status, 403);
    assert.equal(count(), before);
    const proxyFetch: typeof fetch = async (input, init) => worker.fetch(new Request(String(input), init), f.env as any, ctx);
    const proxyGet = (path: string, jwt: string) => proxyDashboardRequest(new Request("https://admin.example.test"+path), jwt, {fetchImpl: proxyFetch});
    assert.equal((await proxyGet("/api/content/events?location=nashville", restricted)).status, 403);
    const throughProxy = await proxyGet("/api/content/events?location=catskills", restricted);
    assert.equal(throughProxy.status, 200);
    assert.deepEqual((await throughProxy.json() as any).items.map((row: any) => row.id).sort(), ["ev-uc-cat","ev-uc-global"]);
    const deniedWrite = await proxyDashboardRequest(new Request("https://admin.example.test/api/content/editor/items", {...attempt,headers:{"content-type":"application/json",origin:"https://admin.example.test"}}), restricted, {fetchImpl:proxyFetch});
    assert.equal(deniedWrite.status, 403);
    assert.equal(count(), before);
    // The deployed separate FK permits this legacy inconsistency; the service must not expose it.
    f.db.prepare("INSERT INTO events (id,tenant_id,location_id,title,starts_at) VALUES ('legacy-cross',?1,'foreign-loc','Invalid',datetime('now'))").run(TENANT);
    const portfolio = await direct("/api/content/events", adminJwt);
    assert.equal(portfolio.status,200);
    assert.ok(!(await portfolio.json() as any).items.some((row:any)=>row.id==="legacy-cross"));
    f.db.prepare("INSERT INTO content_items (id,tenant_id,location_id,kind,slug,status) VALUES ('legacy-cross-item',?1,'foreign-loc','policy','invalid','published')").run(TENANT);
    assert.equal((await direct("/api/content/editor/items/legacy-cross-item",adminJwt)).status,403);
    const publicItems = await contentList({request:req("/api/content/items"),env:f.env as any});
    assert.equal(publicItems.status,200);
    assert.ok(!(await publicItems.json() as any).items.some((row:any)=>row.id==="legacy-cross-item"));
    assert.equal((await direct("/api/content/events?location=catskills", token("admin@example.com","admin",{exp:1}))).status,401);
  } finally {
    if (previousOrigin === undefined) delete process.env.API_BASE_URL; else process.env.API_BASE_URL = previousOrigin;
    f.db.close();
  }
});
test("JWKS network failure, timeout and malformed response fail closed", async () => {
  const saved = globalThis.fetch;
  try {
    for (const mode of ["reject", "timeout", "malformed"]) {
      let called = 0;
      globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
        called++;
        assert.ok(init?.signal);
        if (mode === "reject") throw new Error("network unavailable");
        if (mode === "timeout") throw new DOMException("expired", "TimeoutError");
        return new Response("not json");
      }) as typeof fetch;
      assert.equal(await verifyAccessJwt(adminJwt, {CF_ACCESS_TEAM_DOMAIN: mode+".cloudflareaccess.com",CF_ACCESS_AUD:AUD}),null);
      assert.ok(called > 0);
    }
  } finally { globalThis.fetch = saved; }
});

test("signed managed administrator gains directory scope without env grants, and revocation fails closed", async () => {
  const f = createFixtureDb();
  const jwt = token("managed@example.com", "viewer", { sub: "managed-sub" });
  const request = req("/api/admin/property-scope", jwt);
  try {
    const claims = await verifyAccessJwt(jwt, f.env);
    assert.ok(claims);
    const bootstrap = sessionFromClaims(claims, f.env);
    assert.deepEqual(bootstrap.authorizedProperties, []);
    f.db.prepare("INSERT INTO users (id,tenant_id,auth_provider,external_subject,email,role,status,is_global) VALUES (?1,?2,'cloudflare_access',?3,?4,'admin','active',0)")
      .run("managed-admin", TENANT, "managed-sub", "managed@example.com");
    const denied = await listAuthorizedProperties(request, f.env as any);
    assert.equal(denied.status, 403);
    f.db.prepare("UPDATE users SET is_global=1 WHERE id=?1").run("managed-admin");
    const response = await listAuthorizedProperties(request, f.env as any);
    assert.equal(response.status, 200);
    const hydrated = sessionFromVerifiedScope(bootstrap, await response.json());
    assert.equal(hydrated.authorizedProperties, "all");
    assert.equal(can(hydrated, "settings"), true);
    assert.deepEqual(hydrated.propertyOptions?.map(p => p.id).sort(), ["all", "catskills", "nashville"]);

    // Exercise getAdminSession directly with mock request headers and proxy response
    const savedFetch = globalThis.fetch;
    const prevTeam = process.env.CF_ACCESS_TEAM_DOMAIN;
    const prevAud = process.env.CF_ACCESS_AUD;
    const prevTenant = process.env.TENANT_ID;
    const prevApiBase = process.env.API_BASE_URL;
    process.env.CF_ACCESS_TEAM_DOMAIN = TEAM;
    process.env.CF_ACCESS_AUD = AUD;
    process.env.TENANT_ID = TENANT;
    process.env.API_BASE_URL = "https://book.urbancowboy.revrebel.io";
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("/api/admin/property-scope")) {
        return listAuthorizedProperties(req("/api/admin/property-scope", jwt), f.env as any);
      }
      return savedFetch(input, init);
    };
    try {
      clearSessionCache();
      const mockHeaders = new Headers({ "cf-access-jwt-assertion": jwt });
      const productionSession = await getAdminSession(mockHeaders);
      assert.ok(productionSession);
      assert.equal(productionSession.authorizedProperties, "all");
      assert.equal(can(productionSession, "settings"), true);
      assert.deepEqual(productionSession.propertyOptions?.map(p => p.id).sort(), ["all", "catskills", "nashville"]);
    } finally {
      globalThis.fetch = savedFetch;
      clearSessionCache();
      if (prevTeam !== undefined) process.env.CF_ACCESS_TEAM_DOMAIN = prevTeam; else delete process.env.CF_ACCESS_TEAM_DOMAIN;
      if (prevAud !== undefined) process.env.CF_ACCESS_AUD = prevAud; else delete process.env.CF_ACCESS_AUD;
      if (prevTenant !== undefined) process.env.TENANT_ID = prevTenant; else delete process.env.TENANT_ID;
      if (prevApiBase !== undefined) process.env.API_BASE_URL = prevApiBase; else delete process.env.API_BASE_URL;
    }
    f.db.prepare("UPDATE users SET is_global=0, role='viewer' WHERE id=?1").run("managed-admin");
    f.db.prepare("INSERT INTO user_locations (tenant_id,user_id,location_id) VALUES (?1,?2,?3)").run(TENANT,"managed-admin","catskills");
    const restricted = await listAuthorizedProperties(request, f.env as any);
    const narrowed = sessionFromVerifiedScope(hydrated, await restricted.json());
    assert.deepEqual(narrowed.authorizedProperties, ["catskills"]);
    assert.equal(can(narrowed, "edit"), false);
    assert.deepEqual(narrowed.propertyOptions?.map(p => p.id), ["catskills"]);
    f.db.prepare("UPDATE users SET status='suspended' WHERE id=?1").run("managed-admin");
    assert.equal((await listAuthorizedProperties(request, f.env as any)).status, 403);
  } finally { f.db.close(); }
});
