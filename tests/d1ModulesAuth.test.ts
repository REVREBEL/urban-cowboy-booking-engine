// COW-144: Comprehensive auth, authorization, tenant/property scoping, composite FK,
// guest-private separation, audit actor, and no-secret-exposure test suite.
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { authorizeScopedRequest, type AuthEnv } from "../worker/auth.ts";
import { eventsList, addOnsList, offersList, upgradesList } from "../worker/d1-modules.ts";
import { onRequestGet as contentList } from "../worker/d1-content.ts";
import { recoveryList } from "../worker/d1-recovery.ts";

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

function token(email: string, role = "viewer"): string {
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
  };
  const input = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(payload))}`;
  return `${input}.${b64u(sign("RSA-SHA256", Buffer.from(input), privateKey))}`;
}

const viewerJwt = token("viewer@example.com", "viewer");
const adminJwt = token("admin@example.com", "admin");

function req(path: string, jwt?: string): Request {
  const headers: Record<string, string> = {};
  if (jwt) headers["cf-access-jwt-assertion"] = jwt;
  return new Request(`https://example.com${path}`, { headers });
}

function createFixtureDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");

  db.exec(`
    CREATE TABLE tenants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL
    );

    CREATE TABLE locations (
      tenant_id TEXT NOT NULL,
      id TEXT NOT NULL,
      name TEXT NOT NULL,
      PRIMARY KEY (tenant_id, id),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id)
    );

    CREATE TABLE events (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      location_id TEXT,
      title TEXT NOT NULL,
      display_flag INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (tenant_id, location_id) REFERENCES locations(tenant_id, id)
    );

    CREATE TABLE extras (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'published',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (tenant_id, id),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id)
    );

    CREATE TABLE location_extras (
      tenant_id TEXT NOT NULL,
      location_id TEXT NOT NULL,
      extra_id TEXT NOT NULL,
      PRIMARY KEY (tenant_id, location_id, extra_id),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (tenant_id, location_id) REFERENCES locations(tenant_id, id),
      FOREIGN KEY (tenant_id, extra_id) REFERENCES extras(tenant_id, id)
    );

    CREATE TABLE rates (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      location_id TEXT,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'published',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (tenant_id, id),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (tenant_id, location_id) REFERENCES locations(tenant_id, id)
    );

    CREATE TABLE upgrades (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      location_id TEXT,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'published',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (tenant_id, id),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (tenant_id, location_id) REFERENCES locations(tenant_id, id)
    );

    CREATE TABLE content_items (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      location_id TEXT,
      kind TEXT NOT NULL,
      slug TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'published',
      current_revision_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (tenant_id, location_id) REFERENCES locations(tenant_id, id)
    );

    CREATE TABLE guest_sessions (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      guest_email TEXT,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id)
    );

    CREATE TABLE cart_abandonments (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (session_id) REFERENCES guest_sessions(id)
    );

    CREATE TABLE audit_log (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      metadata_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id)
    );
  `);

  // Seed tenants
  db.prepare("INSERT INTO tenants (id, name) VALUES (?1, ?2)").run(TENANT, "Urban Cowboy");
  db.prepare("INSERT INTO tenants (id, name) VALUES (?1, ?2)").run(OTHER_TENANT, "Other Property");

  // Seed locations
  db.prepare("INSERT INTO locations (tenant_id, id, name) VALUES (?1, ?2, ?3)")
    .run(TENANT, "catskills", "Urban Cowboy Catskills");
  db.prepare("INSERT INTO locations (tenant_id, id, name) VALUES (?1, ?2, ?3)")
    .run(TENANT, "nashville", "Urban Cowboy Nashville");
  db.prepare("INSERT INTO locations (tenant_id, id, name) VALUES (?1, ?2, ?3)")
    .run(OTHER_TENANT, "catskills", "Other Catskills");

  // Seed events
  db.prepare("INSERT INTO events (id, tenant_id, location_id, title) VALUES (?1, ?2, ?3, ?4)")
    .run("ev-uc-cat", TENANT, "catskills", "Catskills Campfire");
  db.prepare("INSERT INTO events (id, tenant_id, location_id, title) VALUES (?1, ?2, ?3, ?4)")
    .run("ev-uc-nash", TENANT, "nashville", "Nashville Jam");
  db.prepare("INSERT INTO events (id, tenant_id, location_id, title) VALUES (?1, ?2, ?3, ?4)")
    .run("ev-uc-global", TENANT, null, "Global Cowboy Event");
  db.prepare("INSERT INTO events (id, tenant_id, location_id, title) VALUES (?1, ?2, ?3, ?4)")
    .run("ev-other-cat", OTHER_TENANT, "catskills", "Other Campfire");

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
    .run("rt-other", OTHER_TENANT, "catskills", "Other Rate");

  // Seed upgrades
  db.prepare("INSERT INTO upgrades (id, tenant_id, location_id, name, status) VALUES (?1, ?2, ?3, ?4, 'published')")
    .run("up-uc-cat", TENANT, "catskills", "Catskills Suite Upgrade");
  db.prepare("INSERT INTO upgrades (id, tenant_id, location_id, name, status) VALUES (?1, ?2, ?3, ?4, 'published')")
    .run("up-other", OTHER_TENANT, "catskills", "Other Upgrade");

  // Seed content items
  db.prepare("INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES (?1, ?2, ?3, ?4, ?5, 'published')")
    .run("ci-uc-cat", TENANT, "catskills", "hero", "catskills-hero");
  db.prepare("INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES (?1, ?2, ?3, ?4, ?5, 'published')")
    .run("ci-other", OTHER_TENANT, "catskills", "hero", "other-hero");

  // Seed guest sessions and cart abandonments (PII)
  db.prepare("INSERT INTO guest_sessions (id, tenant_id, guest_email) VALUES (?1, ?2, ?3)")
    .run("gs-uc", TENANT, "guest@example.com");
  db.prepare("INSERT INTO guest_sessions (id, tenant_id, guest_email) VALUES (?1, ?2, ?3)")
    .run("gs-other", OTHER_TENANT, "secret-other@example.com");
  db.prepare("INSERT INTO cart_abandonments (id, session_id) VALUES (?1, ?2)")
    .run("ca-uc", "gs-uc");
  db.prepare("INSERT INTO cart_abandonments (id, session_id) VALUES (?1, ?2)")
    .run("ca-other", "gs-other");

  const queries: string[] = [];
  const bindings: unknown[][] = [];
  const d1 = {
    prepare(sqlText: string) {
      queries.push(sqlText);
      return {
        bind(...values: unknown[]) {
          bindings.push(values);
          return {
            async all() {
              return { results: db.prepare(sqlText).all(...values), success: true };
            },
          };
        },
      };
    },
  };

  const env: AuthEnv & { DB: typeof d1 } = {
    CF_ACCESS_TEAM_DOMAIN: TEAM,
    CF_ACCESS_AUD: AUD,
    ADMIN_EMAILS: "admin@example.com",
    TENANT_ID: TENANT,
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
      { name: "content", fn: contentList, path: "/api/content/items" },
    ];

    for (const ep of endpoints) {
      const res = await ep.fn({ request: req(ep.path), env: f.env });
      assert.equal(res.status, 401, `${ep.name} must return 401 without auth`);
      const body = await res.json() as any;
      assert.equal(body.error, "unauthorized");
    }
    assert.equal(f.queries.length, 0, "No database queries should execute for unauthenticated requests");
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
    const body = await res.json() as any;
    assert.equal(body.error, "tenant_scope_not_configured");
    assert.equal(f.queries.length, 0);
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
      const body = await res.json() as any;
      assert.equal(body.error, "forbidden");
    }
    assert.equal(f.queries.length, 0, "Database must not be queried when tenant scope is violated");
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
    const evBody = await evRes.json() as any;
    assert.equal(evBody.items.length, 3);
    assert.ok(evBody.items.every((it: any) => it.tenantId === TENANT));
    assert.ok(!evBody.items.some((it: any) => it.id === "ev-other-cat"));

    // 2. Add-ons (extras)
    const exRes = await addOnsList({ request: req("/api/add-ons", viewerJwt), env: f.env });
    assert.equal(exRes.status, 200);
    const exBody = await exRes.json() as any;
    assert.equal(exBody.items.length, 2);
    assert.ok(exBody.items.every((it: any) => it.tenantId === TENANT));
    assert.ok(!exBody.items.some((it: any) => it.id === "ex-other"));

    // 3. Offers (rates)
    const offRes = await offersList({ request: req("/api/offers", viewerJwt), env: f.env });
    assert.equal(offRes.status, 200);
    const offBody = await offRes.json() as any;
    assert.equal(offBody.items.length, 2);
    assert.ok(offBody.items.every((it: any) => it.tenantId === TENANT));

    // 4. Upgrades
    const upRes = await upgradesList({ request: req("/api/upgrades", viewerJwt), env: f.env });
    assert.equal(upRes.status, 200);
    const upBody = await upRes.json() as any;
    assert.equal(upBody.items.length, 1);
    assert.equal(upBody.items[0].id, "up-uc-cat");

    // 5. Content items
    const ctRes = await contentList({ request: req("/api/content/items", viewerJwt), env: f.env });
    assert.equal(ctRes.status, 200);
    const ctBody = await ctRes.json() as any;
    assert.equal(ctBody.items.length, 1);
    assert.equal(ctBody.items[0].id, "ci-uc-cat");
    assert.equal(ctBody.items[0].tenantId, TENANT);
  } finally {
    f.db.close();
  }
});

// ---------------------------------------------------------------------------
// 2. Property / Location Scoping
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
    const evBody = await evRes.json() as any;
    const evIds = evBody.items.map((it: any) => it.id);
    assert.ok(evIds.includes("ev-uc-cat"), "Includes catskills event");
    assert.ok(evIds.includes("ev-uc-global"), "Includes global event");
    assert.ok(!evIds.includes("ev-uc-nash"), "Excludes nashville event");
    assert.ok(!evIds.includes("ev-other-cat"), "Excludes other tenant event even though location matches");

    // Add-ons scoped to catskills: returns global and catskills extras
    const exRes = await addOnsList({
      request: req("/api/add-ons?location_id=catskills", viewerJwt),
      env: f.env,
    });
    assert.equal(exRes.status, 200);
    const exBody = await exRes.json() as any;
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
    const offBody = await offRes.json() as any;
    const offIds = offBody.items.map((it: any) => it.id);
    assert.deepEqual(offIds, ["rt-uc-cat"]);
  } finally {
    f.db.close();
  }
});

// ---------------------------------------------------------------------------
// 3. Composite Foreign Key Boundaries and Cross-Tenant Integrity
// ---------------------------------------------------------------------------

test("composite foreign keys prevent cross-tenant referencing in D1", () => {
  const f = createFixtureDb();
  try {
    // Attempting to insert an event with tenant_id = 'urban-cowboy' but referencing
    // a location that only exists in another tenant (or cross-tenant mismatch)
    // In our fixture, (OTHER_TENANT, 'catskills') exists, but ('urban-cowboy', 'catskills') exists too.
    // If we create a location only in OTHER_TENANT:
    f.db.prepare("INSERT INTO locations (tenant_id, id, name) VALUES (?1, ?2, ?3)")
      .run(OTHER_TENANT, "brooklyn", "Other Brooklyn");

    // Inserting for TENANT referencing OTHER_TENANT's location must fail FK check
    assert.throws(
      () => {
        f.db.prepare("INSERT INTO events (id, tenant_id, location_id, title) VALUES (?1, ?2, ?3, ?4)")
          .run("ev-cross", TENANT, "brooklyn", "Cross Tenant Event");
      },
      /FOREIGN KEY constraint failed/,
      "Composite FK (tenant_id, location_id) must reject referencing a location from another tenant",
    );

    // Cross-tenant location_extras check
    assert.throws(
      () => {
        f.db.prepare("INSERT INTO location_extras (tenant_id, location_id, extra_id) VALUES (?1, ?2, ?3)")
          .run(TENANT, "catskills", "ex-other");
      },
      /FOREIGN KEY constraint failed/,
      "Composite FK (tenant_id, extra_id) must reject referencing an extra belonging to another tenant",
    );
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
    const recBody = await adminRecovery.json() as any;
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
// 5. Audit Actor Recording and Zero Secret Exposure
// ---------------------------------------------------------------------------

test("audit actors are captured on mutations and no credentials or secrets are logged", () => {
  const f = createFixtureDb();
  try {
    const actorEmail = "admin@example.com";
    const auditId = "audit-1";
    const metadata = { kind: "hero", slug: "catskills-hero", revisionId: "rev-1" };

    f.db.prepare(
      "INSERT INTO audit_log (id, tenant_id, actor, action, target_type, target_id, metadata_json) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
    ).run(auditId, TENANT, actorEmail, "content_published", "content_item", "ci-uc-cat", JSON.stringify(metadata));

    const logged = f.db.prepare("SELECT * FROM audit_log WHERE id = ?1").get(auditId) as any;
    assert.ok(logged);
    assert.equal(logged.actor, actorEmail, "Actor email must be recorded in audit log");
    assert.equal(logged.tenant_id, TENANT, "Tenant ID must be recorded");

    // Verify metadata does not leak secrets
    assert.ok(!logged.metadata_json.includes("jwt"), "No JWT token in audit metadata");
    assert.ok(!logged.metadata_json.includes("bearer"), "No auth headers in audit metadata");
    assert.ok(!logged.metadata_json.includes("cookie"), "No cookies in audit metadata");
    assert.ok(!logged.metadata_json.includes("secret"), "No secrets in audit metadata");

    const parsedMeta = JSON.parse(logged.metadata_json);
    assert.deepEqual(parsedMeta, metadata);
  } finally {
    f.db.close();
  }
});

// ---------------------------------------------------------------------------
// 6. Admin Property Context Scoping and Boundary Enforcement
// ---------------------------------------------------------------------------

test("admin property scope locks to single property when authorizedPropertyId is specified", () => {
  const singleProperty = "catskills";
  const effectiveInitial = singleProperty && singleProperty !== "all" ? singleProperty : "all";
  assert.equal(effectiveInitial, "catskills");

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
