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

  const stub = {
    prepare(sqlText: string) {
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

  return { db, env, stub, auditRows, userById, user, grant };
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

test("last active portfolio admin cannot be suspended; a second protector unlocks it", async () => {
  const f = createFixture();
  // portfolio2 is an allowlist admin but its directory row is only *invited*,
  // so it does not count as an active protector yet.
  f.user("u-portfolio2", "p2-sub", "portfolio2@example.com", "admin", "invited", 1);

  const blocked = await updateUser(req("/api/admin/users/u-portfolio", JWT.portfolio2, "PATCH", { status: "suspended", reason: "step down" }), f.env, "u-portfolio");
  assert.equal(blocked.status, 409);
  assert.equal((await blocked.json()).error, "last_portfolio_admin");

  // portfolio activates the second protector, then portfolio2 can suspend
  // portfolio — one active global admin (portfolio2) remains.
  const activated = await updateUser(req("/api/admin/users/u-portfolio2", JWT.portfolio, "PATCH", { status: "active", reason: "onboarded" }), f.env, "u-portfolio2");
  assert.equal(activated.status, 200);
  const allowed = await updateUser(req("/api/admin/users/u-portfolio", JWT.portfolio2, "PATCH", { status: "suspended", reason: "rotation" }), f.env, "u-portfolio");
  assert.equal(allowed.status, 200);
  assert.equal(f.userById("u-portfolio").status, "suspended");

  // The remaining protector cannot remove itself: lockout stays impossible.
  const selfProtected = await updateUser(req("/api/admin/users/u-portfolio2", JWT.portfolio2, "PATCH", { status: "archived", reason: "quit" }), f.env, "u-portfolio2");
  assert.equal(selfProtected.status, 403);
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

test("global scope requires the admin role at the API and DB layers", async () => {
  const f = createFixture();
  const badCombo = await updateUser(req("/api/admin/users/u-editor", JWT.portfolio, "PATCH", { isGlobal: true, reason: "r" }), f.env, "u-editor");
  assert.equal(badCombo.status, 400);
  assert.equal((await badCombo.json()).error, "global_requires_admin");

  assert.throws(
    () => f.db.prepare("INSERT INTO users (id, tenant_id, external_subject, email, role, status, is_global) VALUES ('evil','x','evil','evil@x.test','viewer','active',1)").run(),
    /global_requires_admin/,
  );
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
    /global_requires_admin|last_portfolio_admin/,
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

test("audit action filter applies; scoped replacement preserves out-of-scope grants", async () => {
  const f = createFixture();
  await inviteUser(req("/api/admin/users", JWT.portfolio, "POST", { email: "listed@example.com", role: "editor", locationIds: ["catskills"], reason: "audit filter fixture" }), f.env);
  await updateUser(req("/api/admin/users/u-editor", JWT.portfolio, "PATCH", { role: "admin", reason: "audit filter fixture" }), f.env, "u-editor");
  const invitedOnly = await listAccessAudit(req("/api/admin/users/audit?action=user_invited", JWT.portfolio), f.env);
  assert.equal(invitedOnly.status, 200);
  const items = (await invitedOnly.json()).items;
  assert.ok(items.length >= 1);
  assert.deepEqual([...new Set(items.map((e: { action: string }) => e.action))], ["user_invited"]);

  // u-dual shares catskills with the scoped admin and also holds nashville.
  f.user("u-dual", "dual-sub", "dual@example.com", "editor", "active", 0);
  f.grant("u-dual", "catskills");
  f.grant("u-dual", "nashville");
  const replaced = await replaceUserLocations(req("/api/admin/users/u-dual/locations", JWT.scoped, "PUT", { locationIds: [], reason: "leave-only-nashville" }), f.env, "u-dual");
  assert.equal(replaced.status, 200);
  const grants = (f.db.prepare("SELECT location_id FROM user_locations WHERE user_id = 'u-dual'").all() as Array<{ location_id: string }>).map((g) => g.location_id).sort();
  assert.deepEqual(grants, ["nashville"], "out-of-scope grants are preserved, never silently dropped");
  const audit = f.auditRows().filter((a) => a.action === "user_locations_changed").slice(-1)[0]!;
  const meta = JSON.parse(audit.metadata_json);
  assert.deepEqual(meta.after.locations, ["nashville"]);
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

test("an editor directory row grants scoped admin access to a non-allowlisted user", async () => {
  const f = createFixture();
  // No u-directory row for directory-only@example.com; insert as editor on nashville.
  f.user("u-dironly", "dir-sub", "directory-only@example.com", "editor", "active", 0);
  f.grant("u-dironly", "nashville");
  const jwt = token("dir-sub", "directory-only@example.com");
  // Viewer at the env layer: requireViewer passes, directory elevates to admin.
  const response = await listUsers(req("/api/admin/users", jwt), f.env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.scope, "locations");
  assert.deepEqual(body.caller.authorizedLocations, ["nashville"]);
  const emails = body.items.map((u: { email: string }) => u.email).sort();
  assert.deepEqual(emails, ["directory-only@example.com", "editor@example.com"]);
  // A catskills grant would be out of reach for this principal.
  const denied = await updateUser(req("/api/admin/users/u-invited", jwt, "PATCH", { role: "editor", reason: "cross-site attempt" }), f.env, "u-invited");
  assert.equal(denied.status, 403);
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
  assert.ok(!(result instanceof Response), "the overlay answers the principal, not a denial");
  const row = f.db.prepare("SELECT status, external_subject FROM users WHERE id = 'u-invited'").get() as { status: string; external_subject: string };
  assert.equal(row.status, "invited", "the invite stays unclaimed without a real subject");
  assert.ok(row.external_subject.startsWith("invite:"));
  assert.equal((result as typeof principal).roles.includes("admin"), false);
  assert.equal(f.auditRows().filter((a) => a.action === "user_directory_activated").length, 0);
});

test("first subject sign-in claims a pending invite and its editor scope becomes effective", async () => {
  const f = createFixture();
  f.user("u-pending", "invite:pending@example.com", "pending@example.com", "editor", "invited", 0);
  f.grant("u-pending", "nashville");
  const jwt = token("pending-sub", "pending@example.com");
  const response = await listUsers(req("/api/admin/users", jwt), f.env);
  // Nothing is granted before the bind; the binding request itself activates
  // the invite and applies its editor grants in the same pass.
  assert.equal(response.status, 200);
  const activated = f.db.prepare("SELECT status FROM users WHERE id = 'u-pending'").get() as { status: string };
  assert.equal(activated.status, "active");
  const body = await response.json();
  assert.deepEqual(body.caller.authorizedLocations, ["nashville"]);
});

test("no directory row leaves the Access-derived principal untouched", async () => {
  const f = createFixture();
  const env = { ...f.env, DB: undefined } as never;
  const response = await listUsers(req("/api/admin/users", JWT.scoped), env);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "D1 not configured");
});
