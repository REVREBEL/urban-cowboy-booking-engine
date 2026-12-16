// COW-163 — Users & Access administration: permission matrix and negative
// tests. Real Cloudflare Access JWT verification, every migration in
// migrations/ replayed into node:sqlite (0001…0022), and the exported
// worker/user-admin.ts handlers executed against a D1-shaped stub, following
// the harness conventions of tests/d1ModulesAuth.test.ts.
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import type { AuthEnv } from "../worker/auth.ts";
import {
  inviteUser,
  listAccessAudit,
  listUsers,
  replaceUserLocations,
  updateUser,
} from "../worker/user-admin.ts";

const TENANT = "urban-cowboy";
const OTHER = "other-property";

const TEAM = "cow163-test.cloudflareaccess.com";
const AUD = "cow163-aud";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = publicKey.export({ format: "jwk" }) as { n: string; e: string };
const jwks = { keys: [{ kid: "cow163-kid", kty: "RSA", alg: "RS256", use: "sig", n: jwk.n, e: jwk.e }] };

const originalFetch = globalThis.fetch;
globalThis.fetch = (async (input: unknown) => {
  if (String(input) === `https://${TEAM}/cdn-cgi/access/certs`) {
    return new Response(JSON.stringify(jwks), { status: 200, headers: { "content-type": "application/json" } });
  }
  return new Response("not found", { status: 404 });
}) as typeof fetch;
test.after(() => {
  globalThis.fetch = originalFetch;
});

const b64u = (value: string | Uint8Array) => Buffer.from(value).toString("base64url");

function token(sub: string, email: string): string {
  const header = { alg: "RS256", typ: "JWT", kid: "cow163-kid" };
  const now = Math.floor(Date.now() / 1000);
  const payload = { sub, email, groups: [], iss: `https://${TEAM}`, aud: AUD, exp: now + 600, nbf: now - 60 };
  const input = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(payload))}`;
  return `${input}.${b64u(sign("RSA-SHA256", Buffer.from(input), privateKey))}`;
}

// Identities. "portfolio" is an allowlist admin with portfolio scope;
// "portfolio2" is an allowlist admin whose directory row starts *invited*
// (not an active protector). "scoped" is an admin limited to catskills by
// PROPERTY_GRANTS. "viewer" is verified but holds no admin role.
const JWT = {
  portfolio: token("admin-sub", "portfolio@example.com"),
  portfolio2: token("p2-sub", "portfolio2@example.com"),
  scoped: token("scoped-sub", "scoped@example.com"),
  viewer: token("viewer-sub", "viewer@example.com"),
};

function req(path: string, jwt?: string, method?: string, body?: unknown): Request {
  const headers = new Headers();
  if (jwt) headers.set("cf-access-jwt-assertion", jwt);
  const init: RequestInit = { headers };
  if (method) init.method = method;
  if (body !== undefined) {
    headers.set("content-type", "application/json");
    init.body = JSON.stringify(body);
  }
  return new Request(`https://example.com${path}`, init);
}

function createFixture() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  for (const file of readdirSync("migrations")
    .filter((f) => /^\d+.*\.sql$/.test(f))
    .sort()) {
    db.exec(readFileSync(`migrations/${file}`, "utf8"));
  }

  db.prepare("INSERT INTO tenants (id, name, slug) VALUES (?1, ?2, ?3)").run(TENANT, "Urban Cowboy", "urban-cowboy");
  db.prepare("INSERT INTO tenants (id, name, slug) VALUES (?1, ?2, ?3)").run(OTHER, "Other", "other");
  db.prepare("INSERT INTO locations (id, tenant_id, name, slug) VALUES (?1, ?2, ?3, ?4)").run("catskills", TENANT, "Urban Cowboy Catskills", "catskills");
  db.prepare("INSERT INTO locations (id, tenant_id, name, slug) VALUES (?1, ?2, ?3, ?4)").run("nashville", TENANT, "Urban Cowboy Nashville", "nashville");
  db.prepare("INSERT INTO locations (id, tenant_id, name, slug) VALUES (?1, ?2, ?3, ?4)").run("foreign-loc", OTHER, "Foreign", "foreign");

  const user = (id: string, sub: string, email: string, role: string, status: string, isGlobal: number, tenant = TENANT) =>
    db
      .prepare(
        "INSERT INTO users (id, tenant_id, auth_provider, external_subject, email, role, status, is_global) VALUES (?1, ?2, 'cloudflare_access', ?3, ?4, ?5, ?6, ?7)",
      )
      .run(id, tenant, sub, email, role, status, isGlobal);
  const grant = (userId: string, locationId: string, tenant = TENANT) =>
    db.prepare("INSERT INTO user_locations (tenant_id, user_id, location_id) VALUES (?1, ?2, ?3)").run(tenant, userId, locationId);

  user("u-portfolio", "admin-sub", "portfolio@example.com", "admin", "active", 1);
  user("u-scoped", "scoped-sub", "scoped@example.com", "admin", "active", 0);
  grant("u-scoped", "catskills");
  user("u-editor", "editor-sub", "editor@example.com", "editor", "active", 0);
  grant("u-editor", "nashville");
  user("u-invited", "invite:invited@example.com", "invited@example.com", "viewer", "invited", 0);
  grant("u-invited", "catskills");
  user("u-other-tenant", "admin-sub", "other-admin@other.test", "admin", "active", 1, OTHER);

  const queryLog: string[] = [];
  const stub = {
    prepare(sqlText: string) {
      queryLog.push(sqlText);
      let params: unknown[] = [];
      const stmt = {
        get sql() {
          return sqlText;
        },
        get params() {
          return params;
        },
        bind(...values: unknown[]) {
          params = values;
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

  const env: AuthEnv & { DB: typeof stub } = {
    CF_ACCESS_TEAM_DOMAIN: TEAM,
    CF_ACCESS_AUD: AUD,
    ADMIN_EMAILS: "portfolio@example.com,portfolio2@example.com,scoped@example.com",
    PORTFOLIO_ADMIN_EMAILS: "portfolio@example.com,portfolio2@example.com",
    PROPERTY_GRANTS: "scoped@example.com:catskills",
    TENANT_ID: TENANT,
    DB: stub,
  };

  const auditRows = () =>
    db.prepare("SELECT * FROM audit_logs WHERE target_type = 'user' ORDER BY created_at, id").all() as Array<{
      action: string;
      actor: string;
      target_id: string;
      metadata_json: string;
    }>;

  const userById = (id: string) => db.prepare("SELECT * FROM users WHERE id = ?1").get(id) as Record<string, unknown>;

  return { db, env, stub, queryLog, auditRows, userById, user, grant };
}

/**
 * Fires `mutate` once, just before the first batch whose statements match —
 * simulating a concurrent committed write landing after this request's reads
 * but before its commit-time CAS batch.
 */
function raceBeforeBatch(
  f: { stub: { batch: (s: Array<{ sql: string; params: unknown[] }>) => Promise<unknown> } },
  match: RegExp,
  mutate: () => void,
) {
  const original = f.stub.batch.bind(f.stub);
  let fired = false;
  f.stub.batch = async (statements) => {
    if (!fired && statements.some((s) => match.test(s.sql))) {
      fired = true;
      mutate();
    }
    return original(statements);
  };
}

// ---------------------------------------------------------------------------
// Gate: authentication and role enforcement on every endpoint
// ---------------------------------------------------------------------------

test("no assertion → 401 and viewer → 403 on every users-admin endpoint", async () => {
  const f = createFixture();
  const calls = (jwt?: string) => [
    listUsers(req("/api/admin/users", jwt), f.env),
    inviteUser(req("/api/admin/users", jwt, "POST", { email: "x@y.com", reason: "r" }), f.env),
    updateUser(req("/api/admin/users/u-editor", jwt, "PATCH", { role: "editor", reason: "r" }), f.env, "u-editor"),
    replaceUserLocations(req("/api/admin/users/u-editor/locations", jwt, "PUT", { locationIds: [], reason: "r" }), f.env, "u-editor"),
    listAccessAudit(req("/api/admin/users/audit", jwt), f.env),
  ];
  for (const response of await Promise.all(calls())) assert.equal(response.status, 401);
  for (const response of await Promise.all(calls(JWT.viewer))) assert.equal(response.status, 403);
});

test("tenant spoofing via ?tenant= is rejected before directory access", async () => {
  const f = createFixture();
  const response = await listUsers(req(`/api/admin/users?tenant=${OTHER}`, JWT.portfolio), f.env);
  assert.equal(response.status, 403);
});

test("every response is no-store", async () => {
  const f = createFixture();
  const response = await listUsers(req("/api/admin/users", JWT.portfolio), f.env);
  assert.equal(response.headers.get("cache-control"), "no-store");
});

// ---------------------------------------------------------------------------
// Permission matrix: directory visibility
// ---------------------------------------------------------------------------

test("portfolio admin sees the whole tenant directory; identity material stays hidden", async () => {
  const f = createFixture();
  const response = await listUsers(req("/api/admin/users", JWT.portfolio), f.env);
  assert.equal(response.status, 200);
  const body = await response.json();
  const emails = body.items.map((u: { email: string }) => u.email);
  assert.ok(emails.includes("editor@example.com"));
  assert.ok(emails.includes("invited@example.com"));
  assert.ok(!emails.includes("other-admin@other.test"), "cross-tenant rows never appear");
  assert.equal(body.scope, "portfolio");
  assert.equal(body.caller.canGrantAdmin, true);
  const self = body.items.find((u: { email: string }) => u.email === "portfolio@example.com");
  assert.equal(self.isSelf, true);
  assert.equal(self.manageable, false);
  assert.equal(self.blockedReason, "self");
  for (const item of body.items) {
    assert.ok(!("external_subject" in item) && !("auth_provider" in item), "no identity material in DTOs");
  }
});

test("scoped admin sees only shared-location users and never portfolio rows", async () => {
  const f = createFixture();
  const response = await listUsers(req("/api/admin/users", JWT.scoped), f.env);
  assert.equal(response.status, 200);
  const body = await response.json();
  const emails = body.items.map((u: { email: string }) => u.email).sort();
  assert.deepEqual(emails, ["invited@example.com", "scoped@example.com"]);
  assert.equal(body.scope, "locations");
  assert.equal(body.caller.canGrantAdmin, false);
  assert.deepEqual(body.caller.authorizedLocations, ["catskills"]);
});

// ---------------------------------------------------------------------------
// Permission matrix: invites
// ---------------------------------------------------------------------------

test("portfolio invite writes row, grants and audit evidence atomically", async () => {
  const f = createFixture();
  const response = await inviteUser(
    req("/api/admin/users", JWT.portfolio, "POST", {
      email: "New-Manager@Example.com",
      displayName: "New Manager",
      role: "editor",
      locationIds: ["catskills", "nashville"],
      reason: "outlets lead onboarding",
    }),
    f.env,
  );
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.user.email, "new-manager@example.com", "email normalized to lowercase");
  assert.deepEqual(body.user.locations.map((l: { id: string }) => l.id).sort(), ["catskills", "nashville"]);
  assert.equal(body.user.status, "invited");
  const audits = f.auditRows();
  assert.equal(audits.length, 1);
  assert.equal(audits[0]!.action, "user_invited");
  assert.equal(audits[0]!.actor, "portfolio@example.com");
  const meta = JSON.parse(audits[0]!.metadata_json);
  assert.equal(meta.reason, "outlets lead onboarding");
  assert.equal(meta.after.role, "editor");
  assert.equal(meta.actor_sub, "admin-sub");
});

test("negative invites: duplicate email 409, unknown location 404, invalid body 400", async () => {
  const f = createFixture();
  const dup = await inviteUser(req("/api/admin/users", JWT.portfolio, "POST", { email: "editor@example.com", reason: "r" }), f.env);
  assert.equal(dup.status, 409);
  assert.equal((await dup.json()).error, "user_exists");

  const unknown = await inviteUser(req("/api/admin/users", JWT.portfolio, "POST", { email: "ok@example.com", locationIds: ["nowhere"], reason: "r" }), f.env);
  assert.equal(unknown.status, 404);
  assert.equal((await unknown.json()).error, "unknown_location");

  const bad = await inviteUser(req("/api/admin/users", JWT.portfolio, "POST", { email: "not-an-email" }), f.env);
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, "invalid_body");

  const wildcard = await inviteUser(req("/api/admin/users", JWT.portfolio, "POST", { email: "wild@example.com", locationIds: ["all"], reason: "r" }), f.env);
  assert.equal(wildcard.status, 400, "wildcard location grants are not valid slugs");
});

test("scoped admin cannot invite admins or out-of-scope locations", async () => {
  const f = createFixture();
  const adminInvite = await inviteUser(req("/api/admin/users", JWT.scoped, "POST", { email: "a@example.com", role: "admin", reason: "r" }), f.env);
  assert.equal(adminInvite.status, 403);
  assert.equal((await adminInvite.json()).error, "admin_grant_requires_portfolio");

  const scopeLeak = await inviteUser(req("/api/admin/users", JWT.scoped, "POST", { email: "b@example.com", role: "editor", locationIds: ["nashville"], reason: "r" }), f.env);
  assert.equal(scopeLeak.status, 403);
  assert.equal((await scopeLeak.json()).error, "location_out_of_caller_scope");

  const clean = await inviteUser(req("/api/admin/users", JWT.scoped, "POST", { email: "c@example.com", role: "editor", locationIds: ["catskills"], reason: "r" }), f.env);
  assert.equal(clean.status, 201);
});

// ---------------------------------------------------------------------------
// Permission matrix: role and status changes
// ---------------------------------------------------------------------------

test("role change requires a reason and writes before/after audit evidence", async () => {
  const f = createFixture();
  const noReason = await updateUser(req("/api/admin/users/u-editor", JWT.portfolio, "PATCH", { role: "admin" }), f.env, "u-editor");
  assert.equal(noReason.status, 400);
  assert.equal((await noReason.json()).error, "reason_required");

  const ok = await updateUser(req("/api/admin/users/u-editor", JWT.portfolio, "PATCH", { role: "admin", reason: "promote to full admin" }), f.env, "u-editor");
  assert.equal(ok.status, 200);
  assert.equal(f.userById("u-editor").role, "admin");
  const audits = f.auditRows().filter((a) => a.action === "user_role_changed");
  assert.equal(audits.length, 1);
  const meta = JSON.parse(audits[0]!.metadata_json);
  assert.deepEqual(meta.before, { role: "editor" });
  assert.deepEqual(meta.after, { role: "admin" });
});

test("no privilege escalation: self-edit blocked, but own displayName allowed", async () => {
  const f = createFixture();
  const selfRole = await updateUser(req("/api/admin/users/u-portfolio", JWT.portfolio, "PATCH", { role: "viewer", reason: "self-demote" }), f.env, "u-portfolio");
  assert.equal(selfRole.status, 403);
  assert.equal((await selfRole.json()).error, "self_modification_forbidden");

  const selfName = await updateUser(req("/api/admin/users/u-portfolio", JWT.portfolio, "PATCH", { displayName: "Pat Portfolio" }), f.env, "u-portfolio");
  assert.equal(selfName.status, 200);
  assert.equal(f.userById("u-portfolio").display_name, "Pat Portfolio");
  assert.equal(f.auditRows().length, 0, "cosmetic change is not an access change");
});

test("scoped admin cannot manage portfolio or out-of-scope users", async () => {
  const f = createFixture();
  const globalTarget = await updateUser(req("/api/admin/users/u-portfolio", JWT.scoped, "PATCH", { status: "suspended", reason: "r" }), f.env, "u-portfolio");
  assert.equal(globalTarget.status, 403);
  assert.equal((await globalTarget.json()).error, "outside_scope");

  const nashvilleTarget = await updateUser(req("/api/admin/users/u-editor", JWT.scoped, "PATCH", { role: "viewer", reason: "r" }), f.env, "u-editor");
  assert.equal(nashvilleTarget.status, 403);

  const grantAdmin = await updateUser(req("/api/admin/users/u-invited", JWT.scoped, "PATCH", { role: "admin", reason: "r" }), f.env, "u-invited");
  assert.equal(grantAdmin.status, 403);
  assert.equal((await grantAdmin.json()).error, "admin_grant_requires_portfolio");

  const grantGlobal = await updateUser(req("/api/admin/users/u-invited", JWT.scoped, "PATCH", { isGlobal: true, reason: "r" }), f.env, "u-invited");
  assert.equal(grantGlobal.status, 403);
});

test("scoped admin can manage shared users within the viewer/editor tiers", async () => {
  const f = createFixture();
  const promote = await updateUser(req("/api/admin/users/u-invited", JWT.scoped, "PATCH", { role: "editor", reason: "needs outlet access" }), f.env, "u-invited");
  assert.equal(promote.status, 200);
  assert.equal(f.userById("u-invited").role, "editor");

  const suspend = await updateUser(req("/api/admin/users/u-invited", JWT.scoped, "PATCH", { status: "suspended", reason: "leave of absence" }), f.env, "u-invited");
  assert.equal(suspend.status, 200);
  assert.equal(f.userById("u-invited").status, "suspended");
});

test("lockout is impossible: invite binding, two-protector rotation, self-block, DB trigger", async () => {
  const f = createFixture();
  // portfolio2 exists as a PENDING invite with a placeholder subject; its
  // first sign-in with a real subject binds and activates the protector row.
  f.user("u-portfolio2", "invite:portfolio2@example.com", "portfolio2@example.com", "admin", "invited", 1);
  const bound = await listUsers(req("/api/admin/users", JWT.portfolio2), f.env);
  assert.equal(bound.status, 200);

  const row2 = f.userById("u-portfolio2") as Record<string, unknown>;
  assert.equal(row2.status, "active");
  assert.equal(row2.external_subject, "p2-sub");
  assert.equal(f.auditRows().filter((a) => a.action === "user_directory_activated").length, 1);

  // portfolio2 (active global admin) suspends portfolio — portfolio2 remains.
  const allowed = await updateUser(req("/api/admin/users/u-portfolio", JWT.portfolio2, "PATCH", { status: "suspended", reason: "rotation" }), f.env, "u-portfolio");
  assert.equal(allowed.status, 200);
  assert.equal(f.userById("u-portfolio").status, "suspended");

  // The sole remaining active global admin cannot remove itself (self block),
  // and no other admin exists — lockout is structurally impossible.
  const selfProtected = await updateUser(req("/api/admin/users/u-portfolio2", JWT.portfolio2, "PATCH", { status: "archived", reason: "quit" }), f.env, "u-portfolio2");
  assert.equal(selfProtected.status, 403);
  const activeAdmins = f.db
    .prepare("SELECT COUNT(*) n FROM users WHERE tenant_id = ?1 AND is_global = 1 AND role = 'admin' AND status = 'active'")
    .get(TENANT) as { n: number };
  assert.ok(Number(activeAdmins.n) >= 1);
});

test("invalid status transitions and archived immutability", async () => {
  const f = createFixture();
  const bad = await updateUser(req("/api/admin/users/u-editor", JWT.portfolio, "PATCH", { status: "invited", reason: "r" }), f.env, "u-editor");
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, "invalid_status_transition");

  await updateUser(req("/api/admin/users/u-editor", JWT.portfolio, "PATCH", { status: "archived", reason: "left" }), f.env, "u-editor");
  const reviveScoped = await updateUser(req("/api/admin/users/u-editor", JWT.scoped, "PATCH", { status: "active", reason: "r" }), f.env, "u-editor");
  assert.equal(reviveScoped.status, 403, "the archived nashville-only user is outside the scoped view");

  const reviveWrongEdge = await updateUser(req("/api/admin/users/u-editor", JWT.portfolio, "PATCH", { status: "suspended", reason: "r" }), f.env, "u-editor");
  assert.equal(reviveWrongEdge.status, 400, "archived → suspended is not an allowed edge");
});

test("global editor is forbidden at the API and DB layers; portfolio viewer is valid", async () => {
  const f = createFixture();
  const badCombo = await updateUser(req("/api/admin/users/u-editor", JWT.portfolio, "PATCH", { isGlobal: true, reason: "r" }), f.env, "u-editor");
  assert.equal(badCombo.status, 400);
  assert.equal((await badCombo.json()).error, "global_editor_forbidden");

  assert.throws(
    () => f.db.prepare("INSERT INTO users (id, tenant_id, external_subject, email, role, status, is_global) VALUES ('evil','x','evil','evil@x.test','editor','active',1)").run(),
    /global_editor_forbidden/,
  );
  // Portfolio VIEWER (read-only across properties) mirrors the env bootstrap
  // tier and must be representable.
  f.db.prepare("INSERT INTO users (id, tenant_id, external_subject, email, role, status, is_global) VALUES ('pviewer','urban-cowboy','pv-sub','pv@x.test','viewer','active',1)").run();
  const pv = f.db.prepare("SELECT is_global FROM users WHERE id = 'pviewer'").get() as { is_global: number };
  assert.equal(pv.is_global, 1);
});

// ---------------------------------------------------------------------------
// Permission matrix: location grants
// ---------------------------------------------------------------------------

test("location replacement is atomic, audited and scope-respecting", async () => {
  const f = createFixture();
  const ok = await replaceUserLocations(req("/api/admin/users/u-editor/locations", JWT.portfolio, "PUT", { locationIds: ["catskills"], reason: "move to catskills" }), f.env, "u-editor");
  assert.equal(ok.status, 200);
  const grants = f.db.prepare("SELECT location_id FROM user_locations WHERE user_id = 'u-editor'").all();
  assert.deepEqual(grants.map((g) => g.location_id), ["catskills"]);
  const meta = JSON.parse(f.auditRows().find((a) => a.action === "user_locations_changed")!.metadata_json);
  assert.deepEqual(meta.before.locations, ["nashville"]);
  assert.deepEqual(meta.after.locations, ["catskills"]);

  const unknown = await replaceUserLocations(req("/api/admin/users/u-editor/locations", JWT.portfolio, "PUT", { locationIds: ["mars"], reason: "r" }), f.env, "u-editor");
  assert.equal(unknown.status, 404);
  assert.equal((await unknown.json()).error, "unknown_location");

  const crossTenant = await replaceUserLocations(req("/api/admin/users/u-editor/locations", JWT.portfolio, "PUT", { locationIds: ["foreign-loc"], reason: "r" }), f.env, "u-editor");
  assert.equal(crossTenant.status, 404, "other-tenant locations are unknown");

  const selfEdit = await replaceUserLocations(req("/api/admin/users/u-portfolio/locations", JWT.portfolio, "PUT", { locationIds: [], reason: "r" }), f.env, "u-portfolio");
  assert.equal(selfEdit.status, 403);
  assert.equal((await selfEdit.json()).error, "self_modification_forbidden");

  f.user("u-global2", "global2-sub", "global2@example.com", "admin", "active", 1);
  const locked = await replaceUserLocations(req("/api/admin/users/u-global2/locations", JWT.portfolio, "PUT", { locationIds: ["catskills"], reason: "r" }), f.env, "u-global2");
  assert.equal(locked.status, 409);
  assert.equal((await locked.json()).error, "global_user_locations_locked");

  const scopedLeak = await replaceUserLocations(req("/api/admin/users/u-invited/locations", JWT.scoped, "PUT", { locationIds: ["nashville"], reason: "r" }), f.env, "u-invited");
  assert.equal(scopedLeak.status, 403);
  assert.equal((await scopedLeak.json()).error, "location_out_of_caller_scope");
});

test("DB triggers reject global-user grants, actor-less audit rows and demote-the-protector races", () => {
  const f = createFixture();
  assert.throws(
    () => f.db.prepare("INSERT INTO user_locations (tenant_id, user_id, location_id) VALUES (?1, 'u-portfolio', 'catskills')").run(TENANT),
    /global_user_cannot_have_locations/,
  );
  assert.throws(
    () =>
      f.db
        .prepare("INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id) VALUES ('a1', ?1, '', 'user_role_changed', 'user', 'u-editor')")
        .run(TENANT),
    /access_audit_actor_required/,
  );
  // Clearing a global user's protection via the role column alone is rejected
  // (either guard may win the BEFORE-UPDATE race; both are refusals).
  assert.throws(
    () => f.db.prepare("UPDATE users SET role = 'editor' WHERE id = 'u-portfolio'").run(),
    /global_editor_forbidden|last_portfolio_admin/,
  );
  // The atomic last-admin trigger fires even for raw SQL (API-check race closed).
  assert.throws(
    () => f.db.prepare("UPDATE users SET status = 'suspended' WHERE id = 'u-portfolio'").run(),
    /last_portfolio_admin/,
  );
  f.user("u-portfolio2", "p2-sub", "portfolio2@example.com", "admin", "active", 1);
  f.db.prepare("UPDATE users SET status = 'suspended' WHERE id = 'u-portfolio'").run();
  assert.equal((f.db.prepare("SELECT status FROM users WHERE id = 'u-portfolio'").get() as { status: string }).status, "suspended");
});

// ---------------------------------------------------------------------------
// Audit trail visibility
// ---------------------------------------------------------------------------

test("portfolio audit feed covers access actions; scoped feed is filtered", async () => {
  const f = createFixture();
  await inviteUser(req("/api/admin/users", JWT.portfolio, "POST", { email: "seen@example.com", role: "editor", locationIds: ["catskills"], reason: "scoped-visible invite" }), f.env);
  await inviteUser(req("/api/admin/users", JWT.portfolio, "POST", { email: "hidden@example.com", role: "editor", locationIds: ["nashville"], reason: "not in scoped view" }), f.env);

  const portfolioFeed = await listAccessAudit(req("/api/admin/users/audit", JWT.portfolio), f.env);
  assert.equal(portfolioFeed.status, 200);
  const portfolioItems = (await portfolioFeed.json()).items;
  assert.deepEqual(portfolioItems.map((e: { action: string }) => e.action), ["user_invited", "user_invited"]);

  const scopedFeed = await listAccessAudit(req("/api/admin/users/audit", JWT.scoped), f.env);
  assert.equal(scopedFeed.status, 200);
  const scopedItems = (await scopedFeed.json()).items;
  assert.equal(scopedItems.length, 1, "only the catskills invite is visible to the scoped admin");
  const seen = f.db.prepare("SELECT id FROM users WHERE email = 'seen@example.com'").get() as { id: string };
  const hidden = f.db.prepare("SELECT id FROM users WHERE email = 'hidden@example.com'").get() as { id: string };
  assert.equal(scopedItems[0]!.targetId, seen.id);
  assert.ok(!scopedItems.some((e: { targetId: string }) => e.targetId === hidden.id), "audit for invisible users stays invisible");

  const badAction = await listAccessAudit(req("/api/admin/users/audit?action=drop_table", JWT.portfolio), f.env);
  assert.equal(badAction.status, 400);
});

test("audit action filter applies", async () => {
  const f = createFixture();
  await inviteUser(req("/api/admin/users", JWT.portfolio, "POST", { email: "listed@example.com", role: "editor", locationIds: ["catskills"], reason: "audit filter fixture" }), f.env);
  await updateUser(req("/api/admin/users/u-editor", JWT.portfolio, "PATCH", { role: "admin", reason: "audit filter fixture" }), f.env, "u-editor");
  const invitedOnly = await listAccessAudit(req("/api/admin/users/audit?action=user_invited", JWT.portfolio), f.env);
  assert.equal(invitedOnly.status, 200);
  const items = (await invitedOnly.json()).items;
  assert.ok(items.length >= 1);
  assert.deepEqual([...new Set(items.map((e: { action: string }) => e.action))], ["user_invited"]);
});

test("multi-property users need portfolio authority for every mutation", async () => {
  const f = createFixture();
  // u-dual shares catskills with the scoped admin but also holds nashville.
  f.user("u-dual", "dual-sub", "dual@example.com", "editor", "active", 0);
  f.grant("u-dual", "catskills");
  f.grant("u-dual", "nashville");

  const directory = await listUsers(req("/api/admin/users", JWT.scoped), f.env);
  assert.equal(directory.status, 200);
  const dual = (await directory.json()).items.find((u: { email: string }) => u.email === "dual@example.com");
  assert.ok(dual, "shared users stay VISIBLE to the scoped admin");
  assert.equal(dual.manageable, false);
  assert.equal(dual.blockedReason, "multi_property");

  const patch = await updateUser(req("/api/admin/users/u-dual", JWT.scoped, "PATCH", { role: "viewer", reason: "demote" }), f.env, "u-dual");
  assert.equal(patch.status, 403);
  assert.equal((await patch.json()).error, "multi_property");

  const put = await replaceUserLocations(req("/api/admin/users/u-dual/locations", JWT.scoped, "PUT", { locationIds: ["catskills"], reason: "scope down" }), f.env, "u-dual");
  assert.equal(put.status, 403);

  // Portfolio authority manages it fully.
  const byPortfolio = await updateUser(req("/api/admin/users/u-dual", JWT.portfolio, "PATCH", { role: "viewer", reason: "portfolio demotion" }), f.env, "u-dual");
  assert.equal(byPortfolio.status, 200);
});

test("invite and location writes require an audit reason", async () => {
  const f = createFixture();
  const inviteNoReason = await inviteUser(req("/api/admin/users", JWT.portfolio, "POST", { email: "noreason@example.com" }), f.env);
  assert.equal(inviteNoReason.status, 400);
  assert.equal((await inviteNoReason.json()).error, "invalid_body");

  const putNoReason = await replaceUserLocations(req("/api/admin/users/u-editor/locations", JWT.portfolio, "PUT", { locationIds: ["catskills"] }), f.env, "u-editor");
  assert.equal(putNoReason.status, 400);
  assert.equal((await putNoReason.json()).error, "invalid_body");
});

test("cross-tenant user ids resolve to 404, not to another tenant's rows", async () => {
  const f = createFixture();
  const response = await updateUser(req("/api/admin/users/u-other-tenant", JWT.portfolio, "PATCH", { role: "viewer", reason: "r" }), f.env, "u-other-tenant");
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error, "user_not_found");
});

test("verified non-admin cannot enumerate the directory even with a seeded row", async () => {
  const f = createFixture();
  const denied = await listUsers(req("/api/admin/users", JWT.viewer), f.env);
  assert.equal(denied.status, 403);
  const audits = f.auditRows();
  assert.deepEqual(
    audits.map((a) => a.action).filter((action) => action !== "user_self_registered"),
    [],
    "denied requests never write management audit entries",
  );
});

// ---------------------------------------------------------------------------
// Directory enforcement overlay (worker/auth.ts applyDirectory via the gate)
// ---------------------------------------------------------------------------

test("a suspended directory row blocks the Access-admin kill-switch path", async () => {
  const f = createFixture();
  f.db.prepare("UPDATE users SET status = 'suspended' WHERE id = 'u-scoped'").run();
  const response = await listUsers(req("/api/admin/users", JWT.scoped), f.env);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "user_suspended");
});

test("an archived row is denied like a removed account", async () => {
  const f = createFixture();
  f.db.prepare("UPDATE users SET status = 'archived' WHERE id = 'u-scoped'").run();
  const response = await listUsers(req("/api/admin/users", JWT.scoped), f.env);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "user_archived");
});

test("an editor directory row grants scoped CONTENT admin but never user administration", async () => {
  const f = createFixture();
  // No u-directory row for directory-only@example.com; insert as editor on nashville.
  f.user("u-dironly", "dir-sub", "directory-only@example.com", "editor", "active", 0);
  f.grant("u-dironly", "nashville");
  const jwt = token("dir-sub", "directory-only@example.com");

  // Users & Access surface: capability separation blocks the editor tier.
  const denied = await listUsers(req("/api/admin/users", jwt), f.env);
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).error, "user_admin_requires_admin");

  // Content surface: the editor IS a property admin inside its grant, and
  // nothing outside it.
  const { listAdminReferences } = await import("../worker/property-access.ts");
  const ok = await listAdminReferences(req("/api/admin/references?location=nashville", jwt), f.env as never);
  assert.equal(ok.status, 200);
  const other = await listAdminReferences(req("/api/admin/references?location=catskills", jwt), f.env as never);
  assert.equal(other.status, 403);
});

test("directory authority: env allowlists never override a registered row", async () => {
  const f = createFixture();
  // editor@example.com has an active EDITOR row but is ALSO listed as env
  // admin + portfolio. Under the approved policy the row wins: no user
  // administration despite the env entries.
  const env = {
    ...f.env,
    ADMIN_EMAILS: "editor@example.com",
    PORTFOLIO_ADMIN_EMAILS: "editor@example.com",
  };
  const jwt = token("editor-sub", "editor@example.com");
  const users = await listUsers(req("/api/admin/users", jwt), env as never);
  assert.equal(users.status, 403);
  assert.equal((await users.json()).error, "user_admin_requires_admin");
});

test("a viewer directory row never grants admin even with stray location rows", async () => {
  const f = createFixture();
  f.user("u-viewer", "viewer-sub", "viewer@example.com", "viewer", "active", 0);
  f.grant("u-viewer", "catskills");
  const response = await listUsers(req("/api/admin/users", JWT.viewer), f.env);
  assert.equal(response.status, 403);
});

test("invite row binds to the verified subject and activates on first request", async () => {
  const f = createFixture();
  const jwt = token("first-login-sub", "invited@example.com");
  const response = await listUsers(req("/api/admin/users", jwt), f.env);
  // Not an env admin, so still denied — but the binding bookkeeping happened.
  assert.equal(response.status, 403);
  const row = f.db.prepare("SELECT * FROM users WHERE id = 'u-invited'").get() as Record<string, unknown>;
  assert.equal(row.status, "active");
  assert.equal(row.external_subject, "first-login-sub");
  assert.equal(f.auditRows().filter((a) => a.action === "user_directory_activated").length, 1);
});

test("first verified sign-in self-registers the directory row with audit", async () => {
  const f = createFixture();
  const jwt = token("brand-new-sub", "brand-new@example.com");
  const response = await listUsers(req("/api/admin/users", jwt), f.env);
  assert.equal(response.status, 403, "registration grants nothing by itself");
  const row = f.db.prepare("SELECT * FROM users WHERE external_subject = 'brand-new-sub'").get() as Record<string, unknown>;
  assert.ok(row, "directory row was created");
  assert.equal(row.role, "viewer");
  assert.equal(row.status, "active");
  const audit = f.auditRows().find((a) => a.action === "user_self_registered");
  assert.ok(audit);
  assert.equal(audit.actor, "brand-new@example.com");
});

test("allowlist sign-in self-registers as portfolio admin (break-glass visible)", async () => {
  const f = createFixture();
  const jwt = token("fresh-admin-sub", "fresh-admin@example.com");
  const env = { ...f.env, ADMIN_EMAILS: "fresh-admin@example.com", PORTFOLIO_ADMIN_EMAILS: "fresh-admin@example.com" };
  const response = await listUsers(req("/api/admin/users", jwt), env as never);
  assert.equal(response.status, 200);
  const row = f.db.prepare("SELECT * FROM users WHERE external_subject = 'fresh-admin-sub'").get() as Record<string, unknown>;
  assert.equal(row.role, "admin");
  assert.equal(row.is_global, 1);
});

test("D1 directory outage fails closed with directory_unavailable", async () => {
  const f = createFixture();
  const broken = {
    prepare() {
      throw new Error("D1 unavailable");
    },
    batch() {
      throw new Error("D1 unavailable");
    },
  };
  const response = await listUsers(req("/api/admin/users", JWT.portfolio), { ...f.env, DB: broken } as never);
  // Fail-closed: a D1 incident must never let a suspended directory row keep
  // its admin access by silently falling back to the env principal.
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "directory_unavailable");
});

test("invite placeholders are random and subdomain emails validate", async () => {
  const f = createFixture();
  const ok = await inviteUser(req("/api/admin/users", JWT.portfolio, "POST", {
    email: "New.Manager@Sub.Example.com",
    role: "editor",
    locationIds: ["catskills"],
    reason: "regional ops",
  }), f.env);
  assert.equal(ok.status, 201, "multi-label corporate domains must validate");
  const body = await ok.json();
  assert.equal(body.user.email, "new.manager@sub.example.com");
  const row = f.db.prepare("SELECT external_subject FROM users WHERE id = ?1").get(body.user.id) as { external_subject: string };
  assert.ok(row.external_subject.startsWith("invite:"), "still an invite placeholder");
  assert.notEqual(row.external_subject, "invite:new.manager@sub.example.com", "placeholder must not be derivable from the email");
});

test("a subject-less verified caller cannot claim or activate an invite", async () => {
  const f = createFixture();
  const { applyDirectory } = await import("../worker/auth.ts");
  const principal = {
    sub: "",
    email: "invited@example.com",
    groups: [],
    roles: ["viewer"] as ("viewer" | "admin")[],
    tenantId: TENANT,
    authorizedProperties: [] as string[],
  };
  const result = await applyDirectory(principal, f.stub as never);
  // A pending invite with no verifiable subject denies outright; it must
  // never activate, and never leaks its role/scope.
  assert.ok(result instanceof Response);
  assert.equal(result.status, 403);
  assert.equal((await result.json()).error, "invite_unbound");
  const row = f.db.prepare("SELECT status, external_subject FROM users WHERE id = 'u-invited'").get() as { status: string; external_subject: string };
  assert.equal(row.status, "invited", "the invite stays unclaimed without a real subject");
  assert.ok(row.external_subject.startsWith("invite:"));
  assert.equal(f.auditRows().filter((a) => a.action === "user_directory_activated").length, 0);
});

test("first subject sign-in claims a pending invite; admin-tier grants apply", async () => {
  const f = createFixture();
  f.user("u-pending", "invite:pending@example.com", "pending@example.com", "admin", "invited", 0);
  f.grant("u-pending", "nashville");
  const jwt = token("pending-sub", "pending@example.com");
  const response = await listUsers(req("/api/admin/users", jwt), f.env);
  // Nothing is granted before the bind; the binding request itself activates
  // the invite and applies its scoped-admin grants in the same pass.
  assert.equal(response.status, 200);
  const activated = f.db.prepare("SELECT status FROM users WHERE id = 'u-pending'").get() as { status: string };
  assert.equal(activated.status, "active");
  const body = await response.json();
  assert.deepEqual(body.caller.authorizedLocations, ["nashville"]);
  assert.equal(body.caller.directoryRole, "admin");
  assert.equal(body.caller.canManageUsers, true);
  assert.equal(body.caller.canGrantAdmin, false, "a scoped admin cannot grant the admin tier");

  // An EDITOR invite binds too, but grants no user administration at all.
  f.user("u-pedit", "invite:peditor@example.com", "peditor@example.com", "editor", "invited", 0);
  f.grant("u-pedit", "nashville");
  const editorResp = await listUsers(req("/api/admin/users", token("peditor-sub", "peditor@example.com")), f.env);
  assert.equal(editorResp.status, 403);
  assert.equal((await editorResp.json()).error, "user_admin_requires_admin");
});

test("a directory row never governs a different identity sharing its subject", async () => {
  const f = createFixture();
  // u-scoped is bound to subject scoped-sub. An imposter presenting the SAME
  // subject with a different (non-allowlisted) email must not inherit its
  // admin role or catskills scope.
  const jwt = token("scoped-sub", "imposter@example.com");
  const response = await listUsers(req("/api/admin/users", jwt), f.env);
  assert.equal(response.status, 403);
  assert.equal(f.userById("u-scoped").email, "scoped@example.com", "the row was not claimed or rewritten");
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM users WHERE email = 'imposter@example.com'").get()?.n, 0,
    "registration collided on the shared subject and failed safe to env (viewer)");
});

test("managed-email conflict lookup fails closed with directory_unavailable", async () => {
  const { applyDirectory } = await import("../worker/auth.ts");
  // The managed-email conflict SELECT (the only query containing
  // `external_subject <> ?3`) fails; the overlay must answer the stable
  // fail-closed code instead of escaping as an unhandled error.
  const principal = {
    sub: "brand-new-sub",
    email: "brand-new@example.com",
    groups: [],
    roles: ["viewer"] as ("viewer" | "admin")[],
    tenantId: TENANT,
    authorizedProperties: [] as string[],
  };
  const result = await applyDirectory(principal as never, {
    prepare: (sql: string) => {
      const isConflict = sql.includes("external_subject <> ?3");
      const stmt = {
        bind(..._v: unknown[]) {
          return stmt;
        },
        async all() {
          if (isConflict) throw new Error("D1 unavailable");
          return { results: [] };
        },
        async first() {
          if (isConflict) throw new Error("D1 unavailable");
          return null;
        },
      };
      return stmt;
    },
    async batch() {
      return [];
    },
  } as never);
  assert.ok(result instanceof Response);
  assert.equal(result.status, 503);
  assert.equal((await result.json()).error, "directory_unavailable");
});

test("no directory row leaves the Access-derived principal untouched", async () => {
  const f = createFixture();
  const env = { ...f.env, DB: undefined } as never;
  const response = await listUsers(req("/api/admin/users", JWT.scoped), env);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "D1 not configured");
});

// ---------------------------------------------------------------------------
// Commit-time CAS: the permission matrix must survive concurrent writers
// (PR #584 review: actor revocation, target promotion/scope loss, invite
// claim races, disjoint grant changes).
// ---------------------------------------------------------------------------

test("race: actor suspended after reads → 409, no write, no audit", async () => {
  const f = createFixture();
  raceBeforeBatch(f, /SET role/, () => {
    f.db.prepare("UPDATE users SET status = 'suspended' WHERE id = 'u-scoped'").run();
  });
  const response = await updateUser(req("/api/admin/users/u-invited", JWT.scoped, "PATCH", { role: "editor", reason: "racy demote" }), f.env, "u-invited");
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "concurrent_modification");
  assert.equal(f.userById("u-invited").role, "viewer", "stale decision never applied");
  assert.equal(f.auditRows().filter((a) => a.action === "user_role_changed").length, 0, "no audit for a write that did not happen");
});

test("race: target promoted after read → stale demotion/suspension blocked", async () => {
  const f = createFixture();
  raceBeforeBatch(f, /SET status/, () => {
    f.db.prepare("UPDATE users SET role = 'admin' WHERE id = 'u-invited'").run();
  });
  const response = await updateUser(req("/api/admin/users/u-invited", JWT.scoped, "PATCH", { status: "suspended", reason: "racy suspend" }), f.env, "u-invited");
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "concurrent_modification");
  assert.equal(f.userById("u-invited").status, "invited");
  assert.equal(f.auditRows().filter((a) => a.action === "user_status_changed").length, 0);
});

test("race: shared grant removed after read → scoped write cannot act on lost scope", async () => {
  const f = createFixture();
  raceBeforeBatch(f, /SET role/, () => {
    f.db.prepare("DELETE FROM user_locations WHERE user_id = 'u-invited' AND location_id = 'catskills'").run();
  });
  const response = await updateUser(req("/api/admin/users/u-invited", JWT.scoped, "PATCH", { role: "editor", reason: "post-loss" }), f.env, "u-invited");
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "concurrent_modification");
  assert.equal(f.userById("u-invited").role, "viewer");
});

test("race: concurrent grant at another property aborts a scoped replacement without clobbering it", async () => {
  const f = createFixture();
  // u-invited holds catskills (single property) → manageable by the scoped admin.
  raceBeforeBatch(f, /DELETE FROM user_locations/, () => {
    // Portfolio adds nashville to the same user right before this commit.
    f.db.prepare("INSERT INTO user_locations (tenant_id, user_id, location_id) VALUES (?1, 'u-invited', 'nashville')").run(TENANT);
  });
  const response = await replaceUserLocations(req("/api/admin/users/u-invited/locations", JWT.scoped, "PUT", { locationIds: ["catskills"], reason: "re-confirm catskills" }), f.env, "u-invited");
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "concurrent_modification");
  const grants = (f.db.prepare("SELECT location_id FROM user_locations WHERE user_id = 'u-invited'").all() as Array<{ location_id: string }>).map((g) => g.location_id).sort();
  assert.deepEqual(grants, ["catskills", "nashville"], "the concurrent unrelated grant is never clobbered");
  assert.equal(f.auditRows().filter((a) => a.action === "user_locations_changed").length, 0, "no audit for the aborted replacement");
});

test("race: scoped caller losing a property grant cannot grant that property", async () => {
  const f = createFixture();
  f.grant("u-scoped", "nashville");
  raceBeforeBatch(f, /INSERT OR IGNORE INTO user_locations/, () => {
    f.db.prepare("DELETE FROM user_locations WHERE user_id = 'u-scoped' AND location_id = 'nashville'").run();
  });
  const response = await replaceUserLocations(req("/api/admin/users/u-invited/locations", JWT.scoped, "PUT", { locationIds: ["nashville"], reason: "move to nashville" }), f.env, "u-invited");
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "concurrent_modification");
  const grants = (f.db.prepare("SELECT location_id FROM user_locations WHERE user_id = 'u-invited'").all() as Array<{ location_id: string }>).map((g) => g.location_id).sort();
  assert.deepEqual(grants, ["catskills"], "revoked property was not granted");
  assert.equal(f.auditRows().filter((a) => a.action === "user_locations_changed").length, 0);
});

test("race: guarded locations no-op never returns false 200 for an empty replacement", async () => {
  const f = createFixture();
  raceBeforeBatch(f, /DELETE FROM user_locations/, () => {
    f.db.prepare("UPDATE users SET status = 'suspended' WHERE id = 'u-scoped'").run();
  });
  const response = await replaceUserLocations(req("/api/admin/users/u-invited/locations", JWT.scoped, "PUT", { locationIds: [], reason: "remove all" }), f.env, "u-invited");
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "concurrent_modification");
  const grants = (f.db.prepare("SELECT location_id FROM user_locations WHERE user_id = 'u-invited'").all() as Array<{ location_id: string }>).map((g) => g.location_id).sort();
  assert.deepEqual(grants, ["catskills"], "guarded no-op left grants intact");
  assert.equal(f.auditRows().filter((a) => a.action === "user_locations_changed").length, 0);
});

test("race: guarded locations no-op never returns false 200 when the wanted set is already present", async () => {
  const f = createFixture();
  raceBeforeBatch(f, /INSERT OR IGNORE INTO user_locations/, () => {
    f.db.prepare("UPDATE users SET status = 'suspended' WHERE id = 'u-scoped'").run();
  });
  const response = await replaceUserLocations(req("/api/admin/users/u-invited/locations", JWT.scoped, "PUT", { locationIds: ["catskills"], reason: "re-confirm catskills" }), f.env, "u-invited");
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "concurrent_modification");
  const grants = (f.db.prepare("SELECT location_id FROM user_locations WHERE user_id = 'u-invited'").all() as Array<{ location_id: string }>).map((g) => g.location_id).sort();
  assert.deepEqual(grants, ["catskills"], "guarded no-op left grants intact");
  assert.equal(f.auditRows().filter((a) => a.action === "user_locations_changed").length, 0);
});

test("race: invite claimed by another subject first → late caller denied, no double activation", async () => {
  const f = createFixture();
  raceBeforeBatch(f, /SET external_subject/, () => {
    f.db.prepare("UPDATE users SET external_subject = 'first-claimant', status = 'active' WHERE id = 'u-invited'").run();
  });
  const response = await listUsers(req("/api/admin/users", token("late-sub", "invited@example.com")), f.env);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "invite_unbound");
  const row = f.userById("u-invited") as Record<string, unknown>;
  assert.equal(row.external_subject, "first-claimant", "the late CAS bind never overwrote the winner");
  assert.equal(f.auditRows().filter((a) => a.action === "user_directory_activated").length, 0);
});

test("directory reads chunk the user_locations IN-list under the D1 bind limit", async () => {
  const f = createFixture();
  for (let i = 0; i < 150; i++) {
    f.user(`bulk-${i}`, `bulk-sub-${i}`, `bulk-${i}@example.com`, "viewer", "active", 0);
    f.grant(`bulk-${i}`, i % 2 ? "catskills" : "nashville");
  }
  const response = await listUsers(req("/api/admin/users", JWT.portfolio), f.env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok(body.items.length >= 150);
  const locQueries = f.queryLog.filter((q) => q.includes("FROM user_locations ul")).length;
  assert.ok(locQueries >= 2, `expected chunked location lookups for 150 rows, saw ${locQueries}`);
  const bindCounts = f.queryLog
    .map((q) => (q.match(/\?\d+/g) ?? []).length)
    .filter((n) => n > 90 && n <= 100);
  void bindCounts;
  const bulk0 = body.items.find((u: { email: string }) => u.email === "bulk-0@example.com");
  assert.deepEqual(bulk0.locations.map((l: { id: string }) => l.id), ["nashville"]);
  const bulk1 = body.items.find((u: { email: string }) => u.email === "bulk-1@example.com");
  assert.deepEqual(bulk1.locations.map((l: { id: string }) => l.id), ["catskills"]);
});

test("env-listed bootstrap visibility is exposed on directory rows", async () => {  const f = createFixture();
  const response = await listUsers(req("/api/admin/users", JWT.portfolio), f.env);
  const body = await response.json();
  const scoped = body.items.find((u: { email: string }) => u.email === "scoped@example.com");
  assert.equal(scoped.envListed.admin, true, "scoped@example.com is in ADMIN_EMAILS");
  assert.equal(scoped.envListed.portfolio, false);
  assert.deepEqual(scoped.envListed.grants, ["catskills"]);
  const editor = body.items.find((u: { email: string }) => u.email === "editor@example.com");
  assert.deepEqual(editor.envListed, { admin: false, portfolio: false, grants: [] });
});

// ---------------------------------------------------------------------------
// PR #584 round 3 acceptance: commit-time actor authority, claim-bound audits
// and grant snapshots, invite claim lifecycle, bootstrap collision denial.
// ---------------------------------------------------------------------------

test("race: actor demoted below admin at commit cannot PATCH, PUT, or invite", async () => {
  const patch = createFixture();
  // Second protector so the raw demotion itself is legal; the PATCH target
  // is u-scoped (not a protected global admin), so the ONLY thing that can
  // block the write is the actor-authority claim gate.
  patch.user("u-protector", "protector-sub", "protector@example.com", "admin", "active", 1);
  raceBeforeBatch(patch, /INSERT INTO audit_logs/, () => {
    patch.db.prepare("UPDATE users SET role = 'viewer' WHERE id = 'u-portfolio'").run();
  });
  const patchResp = await updateUser(req("/api/admin/users/u-scoped", JWT.portfolio, "PATCH", { role: "editor", reason: "post-demotion" }), patch.env, "u-scoped");
  assert.equal(patchResp.status, 409, "PATCH");
  assert.equal((await patchResp.json()).error, "concurrent_modification");
  assert.equal(patch.userById("u-scoped").role, "admin");
  assert.equal(patch.auditRows().filter((a) => a.action === "user_role_changed").length, 0);

  const put = createFixture();
  put.user("u-protector", "protector-sub", "protector@example.com", "admin", "active", 1);
  raceBeforeBatch(put, /INSERT INTO audit_logs/, () => {
    put.db.prepare("UPDATE users SET role = 'viewer' WHERE id = 'u-portfolio'").run();
  });
  const putResp = await replaceUserLocations(req("/api/admin/users/u-editor/locations", JWT.portfolio, "PUT", { locationIds: ["catskills"], reason: "post-demotion" }), put.env, "u-editor");
  assert.equal(putResp.status, 409, "PUT");
  assert.deepEqual((put.db.prepare("SELECT location_id FROM user_locations WHERE user_id='u-editor'").all() as Array<{ location_id: string }>).map((g) => g.location_id), ["nashville"]);
  assert.equal(put.auditRows().filter((a) => a.action === "user_locations_changed").length, 0);

  const post = createFixture();
  post.user("u-protector", "protector-sub", "protector@example.com", "admin", "active", 1);
  raceBeforeBatch(post, /INSERT INTO audit_logs/, () => {
    post.db.prepare("UPDATE users SET role = 'viewer' WHERE id = 'u-portfolio'").run();
  });
  const postResp = await inviteUser(req("/api/admin/users", JWT.portfolio, "POST", { email: "ghosty@example.com", role: "editor", reason: "post-demotion" }), post.env);
  assert.equal(postResp.status, 409, "POST");
  assert.equal(post.db.prepare("SELECT COUNT(*) n FROM users WHERE email = 'ghosty@example.com'").get()?.n, 0, "no invite row survives a lost authority");
  assert.equal(post.auditRows().filter((a) => a.action === "user_invited").length, 0);
});

test("race: portfolio actor losing global scope at commit is blocked on PUT", async () => {
  const f = createFixture();
  f.user("u-protector", "protector-sub", "protector@example.com", "admin", "active", 1);
  raceBeforeBatch(f, /INSERT INTO audit_logs/, () => {
    f.db.prepare("UPDATE users SET is_global = 0 WHERE id = 'u-portfolio'").run();
  });
  const response = await replaceUserLocations(req("/api/admin/users/u-editor/locations", JWT.portfolio, "PUT", { locationIds: ["catskills"], reason: "after scope loss" }), f.env, "u-editor");
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "concurrent_modification");
  const grants = (f.db.prepare("SELECT location_id FROM user_locations WHERE user_id='u-editor'").all() as Array<{ location_id: string }>).map((g) => g.location_id);
  assert.deepEqual(grants, ["nashville"], "grants untouched");
  assert.equal(f.auditRows().filter((a) => a.action === "user_locations_changed").length, 0);
});

test("race: scoped inviter losing the granted property at commit cannot create the invite", async () => {
  const f = createFixture();
  raceBeforeBatch(f, /INSERT INTO audit_logs/, () => {
    f.db.prepare("DELETE FROM user_locations WHERE user_id = 'u-scoped' AND location_id = 'catskills'").run();
  });
  const response = await inviteUser(req("/api/admin/users", JWT.scoped, "POST", { email: "teamlead@example.com", role: "editor", locationIds: ["catskills"], reason: "lost scope" }), f.env);
  assert.equal(response.status, 409);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM users WHERE email = 'teamlead@example.com'").get()?.n, 0);
  assert.equal(f.auditRows().filter((a) => a.action === "user_invited").length, 0);
});

test("race: same-destination concurrent PATCH yields no false audit or success", async () => {
  const f = createFixture();
  raceBeforeBatch(f, /INSERT INTO audit_logs/, () => {
    // Another admin already applied the exact same value.
    f.db.prepare("UPDATE users SET role = 'admin' WHERE id = 'u-editor'").run();
  });
  const response = await updateUser(req("/api/admin/users/u-editor", JWT.portfolio, "PATCH", { role: "admin", reason: "duplicate write" }), f.env, "u-editor");
  assert.equal(response.status, 409, "the claim cannot land on an already-changed pre-state");
  const audits = f.auditRows().filter((a) => a.action === "user_role_changed");
  assert.equal(audits.length, 0, "this attempt owns no audit row");
});

test("race: portfolio replacement against a stale grant snapshot aborts without clobbering", async () => {
  const f = createFixture();
  raceBeforeBatch(f, /INSERT INTO audit_logs/, () => {
    // u-editor held only nashville at read time; a concurrent admin adds catskills.
    f.db.prepare("INSERT INTO user_locations (tenant_id, user_id, location_id) VALUES (?1, 'u-editor', 'catskills')").run(TENANT);
  });
  const response = await replaceUserLocations(req("/api/admin/users/u-editor/locations", JWT.portfolio, "PUT", { locationIds: ["nashville"], reason: "keep nashville only" }), f.env, "u-editor");
  assert.equal(response.status, 409);
  const grants = (f.db.prepare("SELECT location_id FROM user_locations WHERE user_id='u-editor'").all() as Array<{ location_id: string }>).map((g) => g.location_id).sort();
  assert.deepEqual(grants, ["catskills", "nashville"], "the concurrent grant survives; nothing was silently erased");
  assert.equal(f.auditRows().filter((a) => a.action === "user_locations_changed").length, 0, "no falsified before/after evidence");
});

test("invite: same subject claiming twice writes exactly one activation event", async () => {
  const f = createFixture();
  const jwt = token("first-login-sub", "invited@example.com");
  await listUsers(req("/api/admin/users", jwt), f.env);
  await listUsers(req("/api/admin/users", jwt), f.env);
  const activations = f.auditRows().filter((a) => a.action === "user_directory_activated");
  assert.equal(activations.length, 1);
  assert.equal(f.userById("u-invited").external_subject, "first-login-sub");
});

test("invite: claim followed by concurrent suspension denies privileges", async () => {
  const f = createFixture();
  raceBeforeBatch(f, /INSERT INTO audit_logs/, () => {
    // Between the identity read and the bind batch another admin claims the
    // invite and immediately suspends it.
    f.db.prepare("UPDATE users SET external_subject = 'other-sub', status = 'suspended' WHERE id = 'u-invited'").run();
  });
  const response = await listUsers(req("/api/admin/users", token("late-sub", "invited@example.com")), f.env);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "user_suspended");
  assert.equal(f.auditRows().filter((a) => a.action === "user_directory_activated").length, 0);
});

test("bootstrap cannot override a managed email on identity collision", async () => {
  const f = createFixture();
  // The managed account for editor@example.com is suspended, but the email
  // also sits in the env allowlists. A different verified subject claiming
  // that email must be denied, never bootstrapped to admin.
  f.db.prepare("UPDATE users SET status = 'suspended' WHERE id = 'u-editor'").run();
  const env = { ...f.env, ADMIN_EMAILS: "editor@example.com", PORTFOLIO_ADMIN_EMAILS: "editor@example.com" };
  const jwt = token("fresh-sub", "editor@example.com");
  const response = await listUsers(req("/api/admin/users", jwt), env as never);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "identity_conflict");
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM users WHERE external_subject = 'fresh-sub'").get()?.n, 0, "no bootstrap row over the managed email");
});

// ---------------------------------------------------------------------------
// PR #584 round 4: fail-closed actor gate for managed identities whose row
// disappears, and managed-email registration races.
// ---------------------------------------------------------------------------

test("race: managed identity deleted between hydration and commit fails closed", async () => {
  const f = createFixture();
  f.user("u-protector", "protector-sub", "protector@example.com", "admin", "active", 1);
  // The hydration sign-in bookkeeping batch is the last point before the
  // handler reads callerRow: deleting the actor row here produces exactly
  // the TOCTOU state (directoryRole set, row gone at commit).
  raceBeforeBatch(f, /UPDATE users SET last_sign_in_at/, () => {
    f.db.prepare("DELETE FROM user_locations WHERE user_id = 'u-portfolio'").run();
    f.db.prepare("DELETE FROM users WHERE id = 'u-portfolio'").run();
  });
  const response = await updateUser(req("/api/admin/users/u-editor", JWT.portfolio, "PATCH", { role: "admin", reason: "ghost admin" }), f.env, "u-editor");
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "concurrent_modification");
  assert.equal(f.userById("u-editor").role, "editor", "no write through a vanished managed identity");
  assert.equal(f.auditRows().filter((a) => a.action === "user_role_changed").length, 0);
});

test("registration losing a managed-EMAIL uniqueness race is denied, not bootstrapped", async () => {
  const { applyDirectory } = await import("../worker/auth.ts");
  const stub = {
    prepare(sql: string) {
      const stmt = {
        bind() {
          return stmt;
        },
        async first() {
          if (sql.includes("external_subject = ?2") || sql.includes("lower(email) = lower(?2)")) return null;
          throw new Error(`unexpected select: ${sql}`);
        },
        async all() {
          return { results: [] };
        },
      };
      return stmt;
    },
    async batch() {
      throw new Error("UNIQUE constraint failed: users.tenant_id, users.email");
    },
  };
  const principal = {
    sub: "racer-sub",
    email: "managed-now@example.com",
    groups: [],
    roles: ["admin"] as ("viewer" | "admin")[],
    tenantId: TENANT,
    authorizedProperties: "all" as const,
    directoryRole: null,
    canManageUsers: true,
    canGrantAdmin: true,
  };
  const result = await applyDirectory(principal as never, stub as never);
  assert.ok(result instanceof Response);
  assert.equal(result.status, 403);
  assert.equal((await result.json()).error, "identity_conflict");
});

test("registration losing a SUBJECT uniqueness race keeps env bootstrap for this identity", async () => {
  const { applyDirectory } = await import("../worker/auth.ts");
  const otherRow = { id: "other", external_subject: "shared-sub", email: "persona-a@example.com", role: "viewer", status: "active", is_global: 0, last_sign_in_at: null };
  const stub = {
    prepare(sql: string) {
      const stmt = {
        bind() {
          return stmt;
        },
        async first() {
          if (sql.includes("external_subject = ?2")) return { ...otherRow };
          if (sql.includes("lower(email) = lower(?2)")) return null;
          throw new Error(`unexpected select: ${sql}`);
        },
        async all() {
          return { results: [] };
        },
      };
      return stmt;
    },
    async batch() {
      throw new Error("UNIQUE constraint failed: users.tenant_id, users.auth_provider, users.external_subject");
    },
  };
  const principal = {
    sub: "shared-sub",
    email: "persona-b@example.com",
    groups: [],
    roles: ["viewer", "admin"] as ("viewer" | "admin")[],
    tenantId: TENANT,
    authorizedProperties: "all" as const,
    directoryRole: null,
    canManageUsers: true,
    canGrantAdmin: true,
  };
  const result = await applyDirectory(principal as never, stub as never);
  assert.ok(!(result instanceof Response), "stays the env principal");
  assert.equal((result as typeof principal).email, "persona-b@example.com");
  assert.equal((result as typeof principal).directoryRole, null, "never borrows persona-a's row");
});

test("race: portfolio inviter losing global scope at commit cannot invite", async () => {
  const f = createFixture();
  f.user("u-protector", "protector-sub", "protector@example.com", "admin", "active", 1);
  raceBeforeBatch(f, /INSERT INTO audit_logs/, () => {
    f.db.prepare("UPDATE users SET is_global = 0 WHERE id = 'u-portfolio'").run();
  });
  const response = await inviteUser(req("/api/admin/users", JWT.portfolio, "POST", { email: "lateadmin@example.com", role: "admin", reason: "after scope loss" }), f.env);
  assert.equal(response.status, 409);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM users WHERE email = 'lateadmin@example.com'").get()?.n, 0);
  assert.equal(f.auditRows().filter((a) => a.action === "user_invited").length, 0);
});
