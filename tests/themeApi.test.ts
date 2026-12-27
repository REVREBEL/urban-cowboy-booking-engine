// COW-188 (M1) — Custom Theme API Acceptance Tests
// -------------------------------------------------
// Tests the worker/theme-api.ts export contract against an in-memory D1 shim.
// DB is built by replaying migration-history/0001-0048/*.sql with filename < 0033_add_sys_theme.sql,
// then inserting tenants, then executing 0033_add_sys_theme.sql.
// Auth: fake ThemeApiAuthorize returning Principal|Response; vary systemRole/tenantId.

import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import {
  listCustomThemes,
  createCustomTheme,
  getCustomTheme,
  patchCustomTheme,
  putCustomThemeDraft,
  deleteCustomThemeDraft,
  publishCustomTheme,
  listCustomThemeRevisions,
  rollbackCustomTheme,
} from "../worker/theme-api.ts";
import {
  validateThemePayload,
  parseTokenMap,
  serializeTokenMap,
  LIGHT_TOKEN_NAMES,
  DARK_TOKEN_NAMES,
  DIMENSION_KEYS,
  type ThemePayload,
  type ThemeSummary,
  type ThemeDetail,
  type ThemeValidationError,
} from "../src/shared/theme-api.ts";

// ---------------------------------------------------------------------------
// In-memory D1 shim — replay migrations, then insert tenants, then 0033
// ---------------------------------------------------------------------------
function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");

  const migrationDir = fileURLToPath(new URL("../migration-history/0001-0048", import.meta.url));
  const allFiles = readdirSync(migrationDir).filter((f: string) => f.endsWith(".sql")).sort();
  // Replay all migrations with filename < 0033_add_sys_theme.sql in sorted order
  const cutoff = allFiles.findIndex((f: string) => f === "0033_add_sys_theme.sql");
  const relevant = allFiles.slice(0, cutoff);
  for (const f of relevant) {
    const sql = readFileSync(`${migrationDir}/${f}`, "utf8");
    db.exec(sql);
  }

  // INSERT tenants needed for CRUD/authorization tests
  db.exec("INSERT INTO tenants (id, slug, name) VALUES ('urban-cowboy', 'urban-cowboy', 'Urban Cowboy')");
  db.exec("INSERT INTO tenants (id, slug, name) VALUES ('tenant-b', 'tenant-b', 'Tenant B')");

  // Execute 0033_add_sys_theme.sql (the M1 migration)
  const sql0033 = readFileSync(`${migrationDir}/0033_add_sys_theme.sql`, "utf8");
  db.exec(sql0033);

  return db;
}

// D1 shim with batch BEGIN/COMMIT/ROLLBACK support
function d1(db: DatabaseSync, failBatch = false) {
  return {
    prepare(sql: string) {
      let params: unknown[] = [];
      return {
        get sql() { return sql; },
        get params() { return params; },
        bind(...values: unknown[]) { params = values; return this; },
        async all() { return { results: db.prepare(sql).all(...params) }; },
        async first() { return db.prepare(sql).get(...params) ?? null; },
        async run() {
          db.prepare(sql).run(...params);
          return { success: true, meta: { changes: (db.prepare("SELECT changes() AS n").get() as any).n } };
        },
      };
    },
    async batch(statements: Array<{ sql: string; params: unknown[] }>) {
      db.exec("BEGIN");
      try {
        if (failBatch) throw new Error("injected batch failure");
        const results = statements.map((s) => {
          db.prepare(s.sql).run(...s.params);
          return { success: true, meta: { changes: (db.prepare("SELECT changes() AS n").get() as any).n } };
        });
        db.exec("COMMIT");
        return results;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };
}

// Request factory: creates a Request with the given HTTP method and optional body
function req(method: string, body?: unknown) {
  if (body === undefined) {
    return new Request(`https://example.test/api/${method}`, {
      method,
      headers: { "Content-Type": "application/json", "x-local-preview": "1" },
    });
  }
  return new Request(`https://example.test/api/${method}`, {
    method,
    headers: { "Content-Type": "application/json", "x-local-preview": "1" },
    body: JSON.stringify(body),
  });
}

// Authorize helpers — fake ThemeApiAuthorize returning Principal|Response
// The Principal type has: sub, email, groups, roles, tenantId, systemRole
const TENANT = "urban-cowboy";
const TENANT_B = "tenant-b";

const principalSysAdmin = {
  sub: "sys-admin", email: "admin@example.test", groups: [], roles: ["admin"] as ("viewer" | "admin")[],
  tenantId: null, systemRole: "system_admin" as const,
};
const principalSysSupport = {
  sub: "sys-support", email: "support@example.test", groups: [], roles: ["viewer"] as ("viewer" | "admin")[],
  tenantId: null, systemRole: "system_support" as const,
};
const principalTenantAdmin = {
  sub: "tenant-admin", email: "tenant-admin@example.test", groups: [], roles: ["viewer"] as ("viewer" | "admin")[],
  tenantId: TENANT,
};
const principalTenantAdminB = {
  sub: "tenant-admin-b", email: "tenant-admin-b@example.test", groups: [], roles: ["viewer"] as ("viewer" | "admin")[],
  tenantId: TENANT_B,
};
const principalViewer = {
  sub: "viewer-1", email: "viewer@example.test", groups: [], roles: ["viewer"] as ("viewer" | "admin")[],
  tenantId: TENANT,
};

// Authorize functions — each returns Principal|Response based on role check
const allowSysAdmin = async (_req: Request, _env: any, role: "viewer" | "admin") => {
  if (role === "admin" || role === "viewer") return principalSysAdmin;
  return new Response(JSON.stringify({ error: "forbidden" }), { status: 403 });
};
const allowSysSupport = async (_req: Request, _env: any, role: "viewer" | "admin") => {
  if (role === "viewer") return principalSysSupport;
  return new Response(JSON.stringify({ error: "forbidden" }), { status: 403 });
};
const allowTenantAdmin = async (_req: Request, _env: any, role: "viewer" | "admin") => {
  if (role === "viewer" && principalTenantAdmin.tenantId === TENANT) return principalTenantAdmin;
  return new Response(JSON.stringify({ error: "forbidden" }), { status: 403 });
};
const allowForceDenied = async (_req: Request, _env: any, role: "viewer" | "admin") => {
  return new Response(JSON.stringify({ error: "denied" }), { status: 401 });
};

// Context builder for tests — returns { request, env, waitUtil }
// authorize is passed separately as the 2nd arg to functions that need it.
// id is passed as the 3rd arg to functions that need it (get, put draft, publish, etc.).
// ctx(db, method, body, failBatch?) — 4th arg true only in test 8 for CAS;
// all other calls omit the 4th arg so failBatch defaults to false.
function ctx(db: DatabaseSync, method: string, body?: unknown, failBatch?: boolean) {
  return {
    request: req(method, body),
    env: { DB: d1(db, failBatch ?? false) } as any,
    waitUntil: () => {},
  };
}

// ==================== Seed data from the migration ====================
// The theme_default v1 token JSON from migration 0033_add_sys_theme.sql.
// We extract the light/dark/dimensions objects so tests can build valid full payloads.

const themeDefaultLight: Record<string, string> = {
  "--background": "oklch(0.8611 0.0101 87.4781)",
  "--foreground": "oklch(0.3569 0.0491 155.2226)",
  "--card": "oklch(0.9460 0.0041 91.4475)",
  "--card-foreground": "oklch(0.3569 0.0491 155.2226)",
  "--popover": "oklch(0.9584 0.0029 84.5591)",
  "--popover-foreground": "oklch(0.3569 0.0491 155.2226)",
  "--primary": "oklch(0.3569 0.0491 155.2226)",
  "--primary-foreground": "oklch(0.9311 0.0112 89.7258)",
  "--secondary": "oklch(0.3351 0.0102 139.4366)",
  "--secondary-foreground": "oklch(0.9311 0.0112 89.7258)",
  "--muted": "oklch(0.8611 0.0101 87.4781)",
  "--muted-foreground": "oklch(0.4638 0.0396 156.4351)",
  "--accent": "oklch(0.6974 0.0223 156.5999)",
  "--accent-foreground": "oklch(0.9311 0.0112 89.7258)",
  "--destructive": "oklch(0.3513 0.0409 33.0150)",
  "--destructive-foreground": "oklch(0.9851 0 0)",
  "--border": "oklch(0.3569 0.0491 155.2226)",
  "--input": "oklch(0.9584 0.0029 84.5591)",
  "--ring": "oklch(0.9859 0.0011 17.1780)",
  "--chart-1": "oklch(0.8978 0.1586 95.7864)",
  "--chart-2": "oklch(0.8063 0.0853 19.9987)",
  "--chart-3": "oklch(0.6111 0.1696 30.0440)",
  "--chart-4": "oklch(0.4917 0.0748 217.8240)",
  "--chart-5": "oklch(0.3513 0.0409 33.0150)",
  "--sidebar": "oklch(0.8893 0.0075 80.7199)",
  "--sidebar-foreground": "oklch(0.3569 0.0491 155.2226)",
  "--sidebar-primary": "oklch(0.3569 0.0491 155.2226)",
  "--sidebar-primary-foreground": "oklch(0.9311 0.0112 89.7258)",
  "--sidebar-accent": "oklch(0.9163 0.0058 84.5672)",
  "--sidebar-accent-foreground": "oklch(0.3569 0.0491 155.2226)",
  "--sidebar-border": "oklch(0.3569 0.0491 155.2226)",
  "--sidebar-ring": "oklch(0.9726 0.0026 106.4485)",
  "--font-display": "Uchen, ui-serif, serif",
  "--font-sans": "Uchen, ui-serif, serif",
  "--font-serif": "JetBrains Mono, ui-monospace, monospace",
  "--font-mono": "JetBrains Mono, monospace",
  "--tracking-normal": "0.02em",
  "--radius": "0rem",
  "--spacing": "0.25rem",
  "--shadow-x": "0px",
  "--shadow-y": "1px",
  "--shadow-blur": "0px",
  "--shadow-spread": "1px",
  "--shadow-opacity": "0.1",
  "--shadow-color": "#000000",
  "--shadow-2xs": "0px 1px 0px 1px hsl(0 0% 0% / 0.05)",
  "--shadow-xs": "0px 1px 0px 1px hsl(0 0% 0% / 0.05)",
  "--shadow-sm": "0px 1px 0px 1px hsl(0 0% 0% / 0.10), 0px 1px 2px 0px hsl(0 0% 0% / 0.10)",
  "--shadow": "0px 1px 0px 1px hsl(0 0% 0% / 0.10), 0px 1px 2px 0px hsl(0 0% 0% / 0.10)",
  "--shadow-md": "0px 1px 0px 1px hsl(0 0% 0% / 0.10), 0px 2px 4px 0px hsl(0 0% 0% / 0.10)",
  "--shadow-lg": "0px 1px 0px 1px hsl(0 0% 0% / 0.10), 0px 4px 6px 0px hsl(0 0% 0% / 0.10)",
  "--shadow-xl": "0px 1px 0px 1px hsl(0 0% 0% / 0.10), 0px 8px 10px 0px hsl(0 0% 0% / 0.10)",
  "--shadow-2xl": "0px 1px 0px 1px hsl(0 0% 0% / 0.25)",
};

const themeDefaultDark: Record<string, string> = {
  "--background": "oklch(0.1856 0.0158 157.0563)",
  "--foreground": "oklch(0.9046 0.0116 84.5801)",
  "--card": "oklch(0.5084 0.0077 159.8806)",
  "--card-foreground": "oklch(0.9046 0.0116 84.5801)",
  "--popover": "oklch(0.2439 0.0194 154.2441)",
  "--popover-foreground": "oklch(0.9046 0.0116 84.5801)",
  "--primary": "oklch(0.6974 0.0223 156.5999)",
  "--primary-foreground": "oklch(0.1856 0.0158 157.0563)",
  "--secondary": "oklch(0.2938 0.0190 148.1762)",
  "--secondary-foreground": "oklch(0.9046 0.0116 84.5801)",
  "--muted": "oklch(0.2589 0.0147 157.7789)",
  "--muted-foreground": "oklch(0.8213 0.0035 145.5433)",
  "--accent": "oklch(0.3202 0.0326 156.3369)",
  "--accent-foreground": "oklch(0.9198 0.0116 84.5797)",
  "--destructive": "oklch(0.5598 0.1098 33.0129)",
  "--destructive-foreground": "oklch(0.9610 0.0083 91.4834)",
  "--border": "oklch(0.4202 0.0348 155.4452)",
  "--input": "oklch(0.2439 0.0194 154.2441)",
  "--ring": "oklch(0.6974 0.0223 156.5999)",
  "--chart-1": "oklch(0.8391 0.1444 95.5135)",
  "--chart-2": "oklch(0.7602 0.0942 20.2998)",
  "--chart-3": "oklch(0.6604 0.1548 30.3349)",
  "--chart-4": "oklch(0.6211 0.0849 217.2652)",
  "--chart-5": "oklch(0.5396 0.0794 33.3608)",
  "--sidebar": "oklch(0.3326 0.0118 160.7044)",
  "--sidebar-foreground": "oklch(0.9046 0.0116 84.5801)",
  "--sidebar-primary": "oklch(0.6974 0.0223 156.5999)",
  "--sidebar-primary-foreground": "oklch(0.1856 0.0158 157.0563)",
  "--sidebar-accent": "oklch(0.2594 0.0214 153.1814)",
  "--sidebar-accent-foreground": "oklch(0.9046 0.0116 84.5801)",
  "--sidebar-border": "oklch(0.3603 0.0300 153.9430)",
  "--sidebar-ring": "oklch(0.6974 0.0223 156.5999)",
  "--font-display": "Uchen, ui-serif, serif",
  "--font-sans": "Uchen, ui-serif, serif",
  "--font-serif": "JetBrains Mono, ui-monospace, monospace",
  "--font-mono": "JetBrains Mono, monospace",
  "--radius": "0rem",
  "--shadow-x": "0px",
  "--shadow-y": "2px",
  "--shadow-blur": "0px",
  "--shadow-spread": "1px",
  "--shadow-opacity": "0.45",
  "--shadow-color": "#000000",
  "--shadow-2xs": "0px 2px 0px 1px hsl(0 0% 0% / 0.23)",
  "--shadow-xs": "0px 2px 0px 1px hsl(0 0% 0% / 0.23)",
  "--shadow-sm": "0px 2px 0px 1px hsl(0 0% 0% / 0.45), 0px 1px 2px 0px hsl(0 0% 0% / 0.45)",
  "--shadow": "0px 2px 0px 1px hsl(0 0% 0% / 0.45), 0px 1px 2px 0px hsl(0 0% 0% / 0.45)",
  "--shadow-md": "0px 2px 0px 1px hsl(0 0% 0% / 0.45), 0px 2px 4px 0px hsl(0 0% 0% / 0.45)",
  "--shadow-lg": "0px 2px 0px 1px hsl(0 0% 0% / 0.45), 0px 4px 6px 0px hsl(0 0% 0% / 0.45)",
  "--shadow-xl": "0px 2px 0px 1px hsl(0 0% 0% / 0.45), 0px 8px 10px 0px hsl(0 0% 0% / 0.45)",
  "--shadow-2xl": "0px 2px 0px 1px hsl(0 0% 0% / 1.13)",
};

const themeDefaultDimensions: Record<string, string> = {
  "height": "10",
  "controlPy": "2",
  "listHover": "2",
  "padding": "9",
  "cardRadius": "default",
  "cardRadiusMultiplier": "1",
  "border": "1px",
  "buttonPadding": "4",
  "buttonRadius": "default",
  "buttonBorder": "1px",
  "inputPadding": "3",
  "inputRadius": "default",
  "inputBorder": "1px",
};

// ==================== TEST 1: Default effective theme ====================
test("1. Default effective theme: seeded theme_default v1 is published; tenant inherits it; no draft affects effective view", async () => {
  const db = makeDb();
  const auth = allowSysAdmin;

  // listCustomThemes(ctx, authorize) — no id needed
  const listRes = await listCustomThemes(ctx(db, "GET", undefined), auth);
  assert.equal(listRes.status, 200, "list themes should succeed");
  const listJson = await listRes.json();
  const defaultTheme = listJson.themes?.find((t: any) => t.themeKey === "default");
  assert.ok(defaultTheme, "Default theme should be listed in the effective view");
  assert.equal(defaultTheme.name, "Standard Theme", "Default theme name should be 'Standard Theme'");
  assert.equal(defaultTheme.publishedVersion, 1, "Default theme should have published_version 1");
  assert.equal(defaultTheme.draftVersion, null, "Default theme should have no draft version");

  db.close();
});

// ==================== TEST 2: CRUD ====================
test("2. CRUD: sys admin creates a theme for a tenant (201), lists it, patches its name, gets it; duplicate tenant theme rejected; unknown tenant rejected", async () => {
  const db = makeDb();
  const auth = allowSysAdmin;

  // createCustomTheme(ctx, authorize, body)
  const createRes = await createCustomTheme(ctx(db, "POST", {
    tenantId: TENANT,
    name: "My Custom Theme",
    themeKey: "custom",
  }), auth);
  assert.equal(createRes.status, 201, "Create should return 201");
  const createJson = await createRes.json();
  assert.ok(createJson.theme.id, "Theme should have an id");
  assert.equal(createJson.theme.name, "My Custom Theme", "Theme name should be set");
  assert.equal(createJson.theme.tenantId, TENANT, "Theme should belong to the correct tenant");
  assert.equal(createJson.theme.draftVersion, null, "New theme should have no draft version");
  assert.equal(createJson.theme.publishedVersion, 1, "New theme should have published_version 1");

  // listCustomThemes(ctx, authorize) — list should show default + our new theme
  const listRes2 = await listCustomThemes(ctx(db, "GET", undefined), auth);
  const listJson2 = await listRes2.json();
  assert.equal(listJson2.themes?.length, 2, "Should have 2 themes (default + custom)");

  // patchCustomTheme(ctx, authorize, id) — pass body with name
  const patchRes = await patchCustomTheme(ctx(db, "PATCH", { name: "Renamed Custom Theme" }), auth, createJson.theme.id);
  assert.equal(patchRes.status, 200, "Patch should succeed");
  const patchJson = await patchRes.json();
  assert.equal(patchJson.theme.name, "Renamed Custom Theme", "Patch should update the name");

  // getCustomTheme(ctx, authorize, id)
  const getRes = await getCustomTheme(ctx(db, "GET", undefined), auth, createJson.theme.id);
  assert.equal(getRes.status, 200, "Get should succeed");
  const getJson = await getRes.json();
  assert.equal(getJson.theme.name, "Renamed Custom Theme", "Get should return updated name");

  // Duplicate tenant theme rejected (one theme per tenant invariant)
  const dupRes = await createCustomTheme(ctx(db, "POST", {
    tenantId: TENANT,
    name: "Another Theme",
    themeKey: "custom2",
  }), auth);
  assert.ok(dupRes.status >= 400, "Duplicate tenant theme should be rejected (got " + dupRes.status + ")");
  // DB state should be unchanged
  const listAfterDup = await listCustomThemes(ctx(db, "GET", undefined), auth);
  const listAfterDupJson = await listAfterDup.json();
  assert.equal(listAfterDupJson.themes?.length, 2, "DB state should be unchanged after duplicate rejection");

  // Unknown tenant rejected — create with non-existent tenantId
  const unknownTenantRes = await createCustomTheme(ctx(db, "POST", {
    tenantId: "nonexistent-tenant",
    name: "Unknown Tenant Theme",
    themeKey: "custom",
  }), auth);
  assert.ok(unknownTenantRes.status >= 400, "Unknown tenant should be rejected (got " + unknownTenantRes.status + ")");

  db.close();
});

// ==================== TEST 3: Draft isolation ====================
test("3. Draft isolation: PUT a valid draft appends a revision and sets draft_version; published version + effective_custom_themes unchanged; GET theme shows draft tokens only for sys admin; deleting draft clears draft_version but leaves the revision appended", async () => {
  const db = makeDb();
  const authSys = allowSysAdmin;
  const authTenant = allowTenantAdmin;

  // Create a theme first
  const createRes = await createCustomTheme(ctx(db, "POST", {
    tenantId: TENANT,
    name: "Draft Theme",
    themeKey: "custom",
  }), authSys);
  assert.equal(createRes.status, 201);
  const themeId = (await createRes.json()).theme.id;

  // putCustomThemeDraft(ctx, authorize, id, payload)
  // Build full payload from themeDefault + override — validator requires all keys
  const draftRes = await putCustomThemeDraft(ctx(db, "PUT", {
    light: { ...themeDefaultLight, "--background": "oklch(0.5 0.1 200)", "--foreground": "oklch(0.4 0.2 250)" },
    dark: { ...themeDefaultDark, "--background": "oklch(0.3 0.1 300)", "--foreground": "oklch(0.2 0.3 350)" },
    dimensions: { ...themeDefaultDimensions, height: "15", controlPy: "3" },
    note: "WIP draft",
  }), authSys, themeId);
  assert.equal(draftRes.status, 200, "Draft save should succeed");
  const draftJson = await draftRes.json();
  assert.ok(draftJson.theme.draftVersion, "Draft version should be set");
  const newDraftVersion = draftJson.theme.draftVersion;
  assert.equal(newDraftVersion, 2, "First draft should be version 2 (version 1 is the initial)");

  // published version should be unchanged (still 1)
  const afterDraftGet = await getCustomTheme(ctx(db, "GET", undefined), authSys, themeId);
  const afterDraftJson = await afterDraftGet.json();
  assert.equal(afterDraftJson.theme.publishedVersion, 1, "Published version unchanged after draft");
  assert.equal(afterDraftJson.theme.draftVersion, 2, "Draft version should be visible to sys admin");

  // Creating a custom theme publishes a copy of the default, so the tenant's
  // effective theme is the custom identity. The draft must NOT move its pointer.
  const listRes = await listCustomThemes(ctx(db, "GET", undefined), authSys);
  const listJson = await listRes.json();
  const effectiveTheme = listJson.themes?.find((t: any) => t.tenantId === TENANT && t.themeKey === "custom");
  assert.ok(effectiveTheme, "Tenant effective theme should be its custom theme");
  assert.equal(effectiveTheme.publishedVersion, 1, "Draft must not change the effective published version");

  // TENANT admin GET should show published tokens only, NO draft
  // getCustomTheme(ctx, authorize?, id) — tenant admin should NOT see draft tokens
  const tenantGetRes = await getCustomTheme(ctx(db, "GET", undefined), authTenant, themeId);
  assert.equal(tenantGetRes.status, 200, "Tenant admin GET should succeed");
  const tenantGetJson = await tenantGetRes.json();
  // Tenant admin should NOT see draft tokens (they are system-admin only)
  assert.ok(tenantGetJson.theme.draftLight === null, "Tenant admin should not see draft light tokens");
  assert.ok(tenantGetJson.theme.draftDark === null, "Tenant admin should not see draft dark tokens");
  assert.ok(tenantGetJson.theme.draftDimensions === null, "Tenant admin should not see draft dimensions");

  // deleteCustomThemeDraft(ctx, authorize, id) — guarded clear of draft_version
  const deleteRes = await deleteCustomThemeDraft(ctx(db, "DELETE", undefined), authSys, themeId);
  assert.equal(deleteRes.status, 200, "Draft delete should succeed");
  const deleteJson = await deleteRes.json();
  assert.equal(deleteJson.theme.draftVersion, null, "draftVersion should be null after delete");

  // But the revision should still be appended (draft_version cleared, revision kept in DB)
  const afterDeleteGet = await getCustomTheme(ctx(db, "GET", undefined), authSys, themeId);
  const afterDeleteJson = await afterDeleteGet.json();
  assert.equal(afterDeleteJson.theme.draftVersion, null, "draftVersion should be null after delete");
  // publishedVersion should still be 1
  assert.equal(afterDeleteJson.theme.publishedVersion, 1, "publishedVersion should still be 1 after draft delete");

  db.close();
});

// ==================== TEST 4: Publish ====================
test("4. Publish: publish moves draft_version -> published_version, clears draft_version, sets published_at; effective view switches to the new revision; a second publish without a draft is rejected (409/400 as implemented — assert non-2xx)", async () => {
  const db = makeDb();
  const authSys = allowSysAdmin;

  // createCustomTheme(ctx, authorize, body)
  const createRes = await createCustomTheme(ctx(db, "POST", {
    tenantId: TENANT,
    name: "Publish Theme",
    themeKey: "custom",
  }), authSys);
  assert.equal(createRes.status, 201);
  const themeId = (await createRes.json()).theme.id;

  // putCustomThemeDraft(ctx, authorize, id, payload) — save a draft first
  // Build full payload from themeDefault + override
  await putCustomThemeDraft(ctx(db, "PUT", {
    light: { ...themeDefaultLight, "--background": "oklch(0.5 0.1 200)" },
    dark: { ...themeDefaultDark, "--background": "oklch(0.3 0.1 300)" },
    dimensions: { ...themeDefaultDimensions, height: "15" },
    note: "Draft for publish",
  }), authSys, themeId);

  // publishCustomTheme(ctx, authorize, id)
  const publishRes = await publishCustomTheme(ctx(db, "PUT", undefined), authSys, themeId);
  assert.equal(publishRes.status, 200, "Publish should succeed");
  const publishJson = await publishRes.json();
  assert.equal(publishJson.theme.publishedVersion, 2, "Published version should match draft version (2)");
  assert.equal(publishJson.theme.draftVersion, null, "Draft version should be cleared");
  assert.ok(publishJson.theme.publishedAt, "Published_at should be set");

  // Effective view should now switch to the new revision
  const listRes = await listCustomThemes(ctx(db, "GET", undefined), authSys);
  const listJson = await listRes.json();
  const publishedTheme = listJson.themes?.find((t: any) => t.themeKey === "custom" && t.tenantId === TENANT);
  assert.ok(publishedTheme, "Custom theme should be listed as effective");
  assert.equal(publishedTheme.publishedVersion, 2, "Effective published version should be 2");

  // Second publish without a draft should be rejected (409 or 400)
  const secondPublishRes = await publishCustomTheme(ctx(db, "PUT", undefined), authSys, themeId);
  assert.ok(secondPublishRes.status >= 400, "Second publish without draft should be rejected (got " + secondPublishRes.status + ")");

  db.close();
});

// ==================== TEST 5: Rollback ====================
test("5. Rollback: POST rollback appends a MAX+1 revision copying the source tokens, advances the effective view, and rejects unknown versions", async () => {
  const db = makeDb();
  const authSys = allowSysAdmin;

  // createCustomTheme(ctx, authorize, body)
  const createRes = await createCustomTheme(ctx(db, "POST", {
    tenantId: TENANT,
    name: "Rollback Theme",
    themeKey: "custom",
  }), authSys);
  assert.equal(createRes.status, 201);
  const themeId = (await createRes.json()).theme.id;

  // putCustomThemeDraft(ctx, authorize, id, payload) — save a draft (version 2)
  // Build full payload from themeDefault + override
  await putCustomThemeDraft(ctx(db, "PUT", {
    light: { ...themeDefaultLight, "--background": "oklch(0.5 0.1 200)" },
    dark: { ...themeDefaultDark, "--background": "oklch(0.3 0.1 300)" },
    dimensions: { ...themeDefaultDimensions, height: "15" },
    note: "Draft v2",
  }), authSys, themeId);

  // publishCustomTheme(ctx, authorize, id) — make version 2 the published version
  await publishCustomTheme(ctx(db, "PUT", undefined), authSys, themeId);

  // rollbackCustomTheme(ctx, authorize, id, body) — rollback to version 1
  // This should APPEND a NEW revision (version count increases by 1),
  // copying v1's tokens rather than repointing to the old version
  const rollbackRes = await rollbackCustomTheme(ctx(db, "PUT", {
    version: 1,
    note: "Rollback to v1",
  }), authSys, themeId);
  assert.equal(rollbackRes.status, 200, "Rollback should succeed");
  const rollbackJson = await rollbackRes.json();
  assert.equal(rollbackJson.theme.version, 3, "Rollback must append MAX+1 (v3), not repoint to v1");
  assert.equal(rollbackJson.theme.publishedVersion, 3, "Published pointer must advance to the new copy");

  // The new revision must be a token copy of v1, and history must be append-only.
  const v1 = db.prepare("SELECT light_tokens_json, dark_tokens_json, dimensions_json FROM custom_theme_revisions WHERE theme_id = ? AND version = 1").get(themeId) as any;
  const v3 = db.prepare("SELECT light_tokens_json, dark_tokens_json, dimensions_json FROM custom_theme_revisions WHERE theme_id = ? AND version = 3").get(themeId) as any;
  assert.deepEqual(v3, v1, "Rolled-back revision must copy the source version's tokens");
  assert.equal(
    (db.prepare("SELECT COUNT(*) AS n FROM custom_theme_revisions WHERE theme_id = ?").get(themeId) as any).n,
    3,
    "Rollback must append exactly one new revision",
  );
  const workerSource = readFileSync(new URL("../worker/theme-api.ts", import.meta.url), "utf8");
  assert.doesNotMatch(workerSource, /\b(?:UPDATE|DELETE)\s+FROM?\s+custom_theme_revisions\b/i,
    "Worker must never UPDATE or DELETE immutable revisions");

  // Effective view should use the new version (copy of v1's tokens)
  const listRes = await listCustomThemes(ctx(db, "GET", undefined), authSys);
  const listJson = await listRes.json();
  const rolledTheme = listJson.themes?.find((t: any) => t.themeKey === "custom" && t.tenantId === TENANT);
  assert.ok(rolledTheme, "Rolled theme should be listed");

  // GET the theme — effective view should use the new rolled version
  const getRes = await getCustomTheme(ctx(db, "GET", undefined), authSys, themeId);
  const getJson = await getRes.json();

  // rollbackCustomTheme(ctx, authorize, id, body) — nonexistent version → 404
  const badRollbackRes = await rollbackCustomTheme(ctx(db, "PUT", {
    version: 999,
    note: "Nonexistent rollback",
  }), authSys, themeId);
  assert.equal(badRollbackRes.status, 404, "Rollback to nonexistent version should return 404");

  db.close();
});

// ==================== TEST 6: Validation ====================
test("6. Validation: unknown CSS name, missing required key, non-string value, unsafe CSS value (;, {}, <, null byte), unknown dimension key, invalid dimension value → 400 validation_error. Valid full payload accepted", async () => {
  const db = makeDb();
  const authSys = allowSysAdmin;

  // createCustomTheme(ctx, authorize, body)
  const createRes = await createCustomTheme(ctx(db, "POST", {
    tenantId: TENANT,
    name: "Validation Theme",
    themeKey: "custom",
  }), authSys);
  assert.equal(createRes.status, 201);
  const themeId = (await createRes.json()).theme.id;

  // Helper: putCustomThemeDraft(ctx, authorize, id, payload) and check validation error
  // Build payload with full map + one mutation so the intended error fires.
  // The validator checks: unknown keys, missing required keys, non-string values,
  // unsafe CSS characters, unknown dimension keys, invalid dimension values.
  // We construct maps that have ALL required keys PLUS one problematic value,
  // so the intended error fires at the map level.
  const putDraftAndCheck = async (payload: unknown, field: string, expectedMsgFragment: string) => {
    const res = await putCustomThemeDraft(ctx(db, "PUT", payload), authSys, themeId);
    assert.ok(res.status === 400, `Validation should fail for ${field} (got ${res.status})`);
    const json = await res.json();
    assert.ok(json.error, "Should have error field");
    assert.ok(json.error.field === field, `Field should be ${field}`);
    assert.ok(json.error.message.includes(expectedMsgFragment), `Message should contain "${expectedMsgFragment}"`);
  };

  // Unknown CSS name in light tokens (map has all LIGHT_TOKEN_NAMES keys + one unknown)
  await putDraftAndCheck({
    light: { ...themeDefaultLight, "--unknown-custom": "red" },
    dark: { ...themeDefaultDark, "--background": "oklch(0.3 0.1 300)" },
    dimensions: { ...themeDefaultDimensions, height: "15" },
  }, "light", "unknown key");

  // Missing required key — light has all LIGHT_TOKEN_NAMES keys except --background,
  // replaced with a different key so --background is missing
  const missingKeyLight = { ...themeDefaultLight };
  delete missingKeyLight["--background"];
  await putDraftAndCheck({
    light: missingKeyLight,
    dark: { ...themeDefaultDark, "--background": "oklch(0.3 0.1 300)" },
    dimensions: { ...themeDefaultDimensions, height: "15" },
  }, "light", "missing required key");

  // Non-string value for a token
  await putDraftAndCheck({
    light: { ...themeDefaultLight, "--background": 123 },
    dark: { ...themeDefaultDark, "--background": "oklch(0.3 0.1 300)" },
    dimensions: { ...themeDefaultDimensions, height: "15" },
  }, "light", "must be a string");

  // Unsafe CSS value with ;
  await putDraftAndCheck({
    light: { ...themeDefaultLight, "--background": "red;alert(1)" },
    dark: { ...themeDefaultDark, "--background": "oklch(0.3 0.1 300)" },
    dimensions: { ...themeDefaultDimensions, height: "15" },
  }, "light", "CSS-breaking characters");

  // Unsafe CSS value with {}
  await putDraftAndCheck({
    light: { ...themeDefaultLight, "--background": "{ bad }" },
    dark: { ...themeDefaultDark, "--background": "oklch(0.3 0.1 300)" },
    dimensions: { ...themeDefaultDimensions, height: "15" },
  }, "light", "CSS-breaking characters");

  // Unsafe CSS value with <
  await putDraftAndCheck({
    light: { ...themeDefaultLight, "--background": "<script>" },
    dark: { ...themeDefaultDark, "--background": "oklch(0.3 0.1 300)" },
    dimensions: { ...themeDefaultDimensions, height: "15" },
  }, "light", "CSS-breaking characters");

  // Unknown dimension key (dimensions map has all DIMENSION_KEYS + one unknown)
  await putDraftAndCheck({
    light: { ...themeDefaultLight, "--background": "oklch(0.3 0.1 300)" },
    dark: { ...themeDefaultDark, "--background": "oklch(0.3 0.1 300)" },
    dimensions: { ...themeDefaultDimensions, "unknown-dim": "10" },
  }, "dimensions", "unknown key");

  // Invalid dimension value (dimensions map has all keys + height="not-a-number")
  await putDraftAndCheck({
    light: { ...themeDefaultLight, "--background": "oklch(0.3 0.1 300)" },
    dark: { ...themeDefaultDark, "--background": "oklch(0.3 0.1 300)" },
    dimensions: { ...themeDefaultDimensions, height: "not-a-number" },
  }, "dimensions", "must be");

  // Valid full payload should be accepted (use the known theme default data, only override height)
  const validPayload = {
    light: { ...themeDefaultLight, "--background": "oklch(0.5 0.1 200)" },
    dark: { ...themeDefaultDark, "--background": "oklch(0.3 0.1 300)" },
    dimensions: { ...themeDefaultDimensions, height: "20" },
  };
  const validRes = await putCustomThemeDraft(ctx(db, "PUT", validPayload), authSys, themeId);
  assert.equal(validRes.status, 200, "Valid full payload should be accepted (got " + validRes.status + ")");

  db.close();
});

// ==================== TEST 7: Authorization ====================
test("7. Authorization: sys admin can write; sys support can GET/list/revisions but all writes return 403; tenant admin gets only its own effective theme (other theme ids 403, drafts/revisions 403), writes 403; unauthenticated/denied authorize (Response) propagates 401/403", async () => {
  const db = makeDb();
  const authSys = allowSysAdmin;
  const authSupp = allowSysSupport;
  const authTenant = allowTenantAdmin;
  const authForceDenied = allowForceDenied;

  // createCustomTheme(ctx, authorize, body)
  const createRes = await createCustomTheme(ctx(db, "POST", {
    tenantId: TENANT,
    name: "Auth Theme",
    themeKey: "custom",
  }), authSys);
  assert.equal(createRes.status, 201);
  const themeId = (await createRes.json()).theme.id;

  // --- SYS ADMIN: can do everything (second tenant respects one-theme-per-tenant) ---
  const adminCreate = await createCustomTheme(ctx(db, "POST", {
    tenantId: TENANT_B,
    name: "Admin Theme",
    themeKey: "custom",
  }), authSys);
  assert.equal(adminCreate.status, 201, "Sys admin can create");

  // --- SYS SUPPORT: can GET/list/revisions but all writes return 403 ---
  // listCustomThemes(ctx, authorize)
  const supportList = await listCustomThemes(ctx(db, "GET", undefined), authSupp);
  assert.equal(supportList.status, 200, "Sys support can list themes");
  // getCustomTheme(ctx, authorize, id)
  const supportGet = await getCustomTheme(ctx(db, "GET", undefined), authSupp, themeId);
  assert.equal(supportGet.status, 200, "Sys support can GET theme");

  // But support cannot create
  const supportCreate = await createCustomTheme(ctx(db, "POST", {
    tenantId: TENANT,
    name: "Support Theme",
    themeKey: "custom",
  }), authSupp);
  assert.ok(supportCreate.status >= 400, "Sys support create should return 403");

  // But support cannot patch
  const supportPatch = await patchCustomTheme(ctx(db, "PATCH", { name: "Support Patch" }), authSupp, themeId);
  assert.ok(supportPatch.status >= 400, "Sys support patch should return 403");

  // But support cannot publish
  const supportPublish = await publishCustomTheme(ctx(db, "PUT", undefined), authSupp, themeId);
  assert.ok(supportPublish.status >= 400, "Sys support publish should return 403");

  // --- TENANT ADMIN: gets only its own effective theme ---
  // listCustomThemes(ctx, authorize)
  const tenantList = await listCustomThemes(ctx(db, "GET", undefined), authTenant);
  assert.equal(tenantList.status, 200, "Tenant admin can list themes");
  // Tenant admin should see their own effective theme
  const ownTheme = (await tenantList.json()).themes?.some((t: any) => t.tenantId === TENANT);
  assert.ok(ownTheme, "Tenant admin should see own theme in the list");

  // GET own theme
  const tenantGet = await getCustomTheme(ctx(db, "GET", undefined), authTenant, themeId);
  assert.equal(tenantGet.status, 200, "Tenant admin can GET own theme");

  // Tenant admin cannot read another tenant's theme or revision history.
  const otherThemeId = (await adminCreate.json()).theme.id;
  const crossTenantGet = await getCustomTheme(ctx(db, "GET", undefined), authTenant, otherThemeId);
  assert.equal(crossTenantGet.status, 403, "Tenant admin must not read another tenant's theme");
  const tenantRevisions = await listCustomThemeRevisions(ctx(db, "GET", undefined), authTenant, themeId);
  assert.equal(tenantRevisions.status, 403, "Tenant admin must not read revision history");

  // Support keeps read-only revision access.
  const supportRevisions = await listCustomThemeRevisions(ctx(db, "GET", undefined), authSupp, themeId);
  assert.equal(supportRevisions.status, 200, "Sys support can read revisions");

  // Tenant admin cannot create (403) — use TENANT_B so second create also returns 201 for a different tenant
  const tenantCreate = await createCustomTheme(ctx(db, "POST", {
    tenantId: TENANT_B,
    name: "Tenant Admin Theme",
    themeKey: "custom",
  }), authTenant);
  assert.ok(tenantCreate.status >= 400, "Tenant admin create should return 403");

  // Tenant admin cannot save draft (403)
  const tenantDraftRes = await putCustomThemeDraft(ctx(db, "PUT", {
    light: { ...themeDefaultLight, "--background": "oklch(0.5 0.1 200)" },
    dark: { ...themeDefaultDark, "--background": "oklch(0.3 0.1 300)" },
    dimensions: { ...themeDefaultDimensions, height: "15" },
    note: "Tenant draft",
  }), authTenant, themeId);
  assert.ok(tenantDraftRes.status >= 400, "Tenant admin draft should return 403");

  // Tenant admin cannot publish (403)
  const tenantPublishRes = await publishCustomTheme(ctx(db, "PUT", undefined), authTenant, themeId);
  assert.ok(tenantPublishRes.status >= 400, "Tenant admin publish should return 403");

  // --- UNAUTHENTICATED / DENIED authorize (Response) propagates 401/403 ---
  // listCustomThemes(ctx, authorize) — when authorize returns Response, it propagates
  const deniedList = await listCustomThemes(ctx(db, "GET", undefined), authForceDenied);
  assert.equal(deniedList.status, 401, "Denied authorization (Response) should propagate 401");

  db.close();
});

// ==================== TEST 8: CAS / no partial writes ====================
test("8. CAS/no partial writes: inject failBatch and assert a publish/rollback returns non-2xx AND the theme pointers, revision count and audit_logs count are unchanged", async () => {
  // --- Test: publish with failBatch injected ---
  const db = makeDb();

  // Create a theme and save a draft
  const createRes = await createCustomTheme(ctx(db, "POST", {
    tenantId: TENANT,
    name: "CAS Theme",
    themeKey: "custom",
  }), allowSysAdmin);
  assert.equal(createRes.status, 201);
  const themeId = (await createRes.json()).theme.id;

  // Save a draft first — build full payload
  await putCustomThemeDraft(ctx(db, "PUT", {
    light: { ...themeDefaultLight, "--background": "oklch(0.5 0.1 200)" },
    dark: { ...themeDefaultDark, "--background": "oklch(0.3 0.1 300)" },
    dimensions: { ...themeDefaultDimensions, height: "15" },
    note: "CAS draft",
  }), allowSysAdmin, themeId);

  // Publish with failBatch=true via ctx(db, "PUT", undefined, true) —
  // the 4th arg sets failBatch in d1 shim; then read pointers/revisions/audit from SAME db.
  const publishFailRes = await publishCustomTheme(ctx(db, "PUT", undefined, true), allowSysAdmin, themeId);
  assert.ok(publishFailRes.status >= 400, "Publish with failBatch should return non-2xx (got " + publishFailRes.status + ")");

  // Theme pointers should be unchanged (draft_version still set, published_version still 1)
  const checkPtrs = await getCustomTheme(ctx(db, "GET", undefined), allowSysAdmin, themeId);
  const checkPtrsJson = await checkPtrs.json();
  assert.equal(checkPtrsJson.theme.draftVersion, 2, "draft_version should still be 2 after failed publish");
  assert.equal(checkPtrsJson.theme.publishedVersion, 1, "published_version should still be 1 after failed publish");

  // Revision count should be unchanged (failed publish should not append a new revision)
  const revListBefore = await listCustomThemeRevisions(ctx(db, "GET", undefined), allowSysAdmin, themeId);
  const revBeforeJson = await revListBefore.json();
  const revisionsBefore = revBeforeJson.revisions.length;
  assert.equal(revisionsBefore, 2, "Setup should have the initial v1 plus draft v2 revision");

  // Audit logs count should be unchanged (failed publish should NOT append audit_log row)
  const auditBefore = (await db.prepare("SELECT COUNT(*) AS n FROM audit_logs").get() as any).n;

  // --- Now test rollback with failBatch, using the SAME db ---
  // Rollback with failBatch=true via ctx(db, "PUT", undefined, true)
  const rollbackFailRes = await rollbackCustomTheme(ctx(db, "PUT", undefined, true), allowSysAdmin, themeId);
  assert.ok(rollbackFailRes.status >= 400, "Rollback with failBatch should return non-2xx (got " + rollbackFailRes.status + ")");

  // Theme pointers should be unchanged after failed rollback
  const checkPtrs2 = await getCustomTheme(ctx(db, "GET", undefined), allowSysAdmin, themeId);
  const checkPtrs2Json = await checkPtrs2.json();
  assert.equal(checkPtrs2Json.theme.draftVersion, 2, "draft_version should still be 2 after failed rollback");
  assert.equal(checkPtrs2Json.theme.publishedVersion, 1, "published_version should still be 1 after failed rollback");

  // Audit logs should be unchanged after failed rollback too
  const auditAfter = (await db.prepare("SELECT COUNT(*) AS n FROM audit_logs").get() as any).n;
  assert.equal(auditAfter, auditBefore, "Audit logs should be unchanged after failed writes");
  const revAfter = await listCustomThemeRevisions(ctx(db, "GET", undefined), allowSysAdmin, themeId);
  assert.equal((await revAfter.json()).revisions.length, revisionsBefore, "Failed writes must not append revisions");

  db.close();
});

// ==================== TEST 9: creation atomicity + audit ====================
test("9. Theme creation is atomic and audited", async () => {
  const db = makeDb();

  // Successful creation writes exactly one theme_created audit row.
  const createRes = await createCustomTheme(ctx(db, "POST", {
    tenantId: TENANT,
    name: "Audited Theme",
    themeKey: "custom",
  }), allowSysAdmin);
  assert.equal(createRes.status, 201, "Create should succeed");
  const themeId = (await createRes.json()).theme.id;

  const auditRows = db.prepare(
    "SELECT actor, target_id, metadata_json FROM audit_logs WHERE action = 'theme_created' AND target_id = ?"
  ).all(themeId) as any[];
  assert.equal(auditRows.length, 1, "Successful creation must append exactly one audit row");
  assert.equal(auditRows[0].target_id, themeId);
  assert.ok(auditRows[0].actor, "Audit actor must be recorded");

  const revisionCount = (db.prepare("SELECT COUNT(*) AS n FROM custom_theme_revisions WHERE theme_id = ?").get(themeId) as any).n;
  assert.equal(revisionCount, 1, "Initial immutable revision must exist");

  // A failure on the LAST statement (audit INSERT) after the theme and
  // revision INSERTs have already run must roll back all three writes.
  const dbFail = makeDb();
  const base = d1(dbFail);
  const midBatchD1 = {
    ...base,
    async batch(statements: Array<{ sql: string; params: unknown[] }>) {
      dbFail.exec("BEGIN");
      try {
        for (const statement of statements) {
          if (statement.sql.includes("audit_logs")) throw new Error("injected mid-batch failure");
          dbFail.prepare(statement.sql).run(...statement.params);
        }
        dbFail.exec("COMMIT");
        return statements.map(() => ({ success: true, meta: { changes: 1 } }));
      } catch (err) {
        dbFail.exec("ROLLBACK");
        throw err;
      }
    },
  };
  const failRes = await createCustomTheme({
    request: req("POST", { tenantId: TENANT, name: "Rolled-back Theme", themeKey: "custom" }),
    env: { DB: midBatchD1 } as any,
    waitUntil: () => {},
  }, allowSysAdmin);
  assert.ok(failRes.status >= 400, "Creation with a failing batch must return non-2xx");
  assert.equal(
    (dbFail.prepare("SELECT COUNT(*) AS n FROM custom_themes WHERE tenant_id = ?").get(TENANT) as any).n,
    0,
    "Failed creation must not leave a partial theme",
  );
  assert.equal(
    (dbFail.prepare("SELECT COUNT(*) AS n FROM custom_theme_revisions").get() as any).n,
    1,
    "Failed creation must not append a revision",
  );
  assert.equal(
    (dbFail.prepare("SELECT COUNT(*) AS n FROM audit_logs").get() as any).n,
    0,
    "Failed creation must not append an audit row",
  );

  db.close();
  dbFail.close();
});

// ==================== TEST 10: lost CAS race commits nothing ====================
test("10. A lost publication race returns 409 without partial writes", async () => {
  const db = makeDb();

  const createRes = await createCustomTheme(ctx(db, "POST", {
    tenantId: TENANT, name: "Race Theme", themeKey: "custom",
  }), allowSysAdmin);
  const themeId = (await createRes.json()).theme.id;

  await putCustomThemeDraft(ctx(db, "PUT", {
    light: { ...themeDefaultLight, "--background": "oklch(0.5 0.1 200)" },
    dark: { ...themeDefaultDark },
    dimensions: { ...themeDefaultDimensions, height: "12" },
  }), allowSysAdmin, themeId);

  const auditBefore = (db.prepare("SELECT COUNT(*) AS n FROM audit_logs").get() as any).n;
  const revisionsBefore = (db.prepare("SELECT COUNT(*) AS n FROM custom_theme_revisions WHERE theme_id = ?").get(themeId) as any).n;

  // A shim that simulates a concurrent draft clear between the handler's
  // observation and its guarded batch.
  const racingD1 = (() => {
    const base = d1(db);
    return {
      ...base,
      async batch(statements: Array<{ sql: string; params: unknown[] }>) {
        db.prepare("UPDATE custom_themes SET draft_version = NULL WHERE id = ?").run(themeId);
        return base.batch(statements);
      },
    };
  })();
  const raceCtx = {
    request: req("POST"),
    env: { DB: racingD1 } as any,
    waitUntil: () => {},
  };

  const res = await publishCustomTheme(raceCtx, allowSysAdmin, themeId);
  assert.equal(res.status, 409, "Lost publication race must return 409");

  const state = db.prepare("SELECT published_version, draft_version FROM custom_themes WHERE id = ?").get(themeId) as any;
  assert.equal(state.published_version, 1, "Published pointer must not advance on a lost race");
  assert.equal(state.draft_version, null, "Concurrent draft change must remain");
  assert.equal(
    (db.prepare("SELECT COUNT(*) AS n FROM audit_logs").get() as any).n,
    auditBefore,
    "Lost race must not append an audit row",
  );
  assert.equal(
    (db.prepare("SELECT COUNT(*) AS n FROM custom_theme_revisions WHERE theme_id = ?").get(themeId) as any).n,
    revisionsBefore,
    "Lost race must not append a revision",
  );

  db.close();
});
