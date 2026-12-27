// COW-189 (M2) — GET /api/theme.css acceptance tests.
// ----------------------------------------------------
// Exercises worker/theme-css.ts against an in-memory D1 shim built by replaying
// migrations < 0033, inserting tenants, then applying 0033. Publish/rollback
// invalidation is exercised through the real worker/theme-api.ts handlers.

import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import {
  getThemeCss,
  clearThemeCssCache,
  invalidateThemeCssForTheme,
} from "../worker/theme-css.ts";
import {
  createCustomTheme,
  putCustomThemeDraft,
  publishCustomTheme,
  revalidateThemeCss,
  rollbackCustomTheme,
} from "../worker/theme-api.ts";
import {
  parseTokenMap,
  type ThemePayload,
} from "../src/shared/theme-api.ts";
import { serializeThemeCss } from "../src/shared/theme-css.ts";

const TENANT_A = "urban-cowboy";
const TENANT_B = "tenant-b";
const TENANT_C = "tenant-c";
const HOST_A = "a.theme.test";
const HOST_B = "b.theme.test";
const HOST_C = "c.theme.test";

// ---------------------------------------------------------------------------
// In-memory D1 shim with an observable prepare() counter
// ---------------------------------------------------------------------------

function makeDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");

  const migrationDir = fileURLToPath(new URL("../migration-history/0001-0048", import.meta.url));
  const allFiles = readdirSync(migrationDir).filter((f: string) => f.endsWith(".sql")).sort();
  const cutoff = allFiles.indexOf("0033_add_sys_theme.sql");
  assert.ok(cutoff > 0, "0033 migration must be present after earlier migrations");
  for (const file of allFiles.slice(0, cutoff)) {
    db.exec(readFileSync(`${migrationDir}/${file}`, "utf8"));
  }

  db.exec("INSERT INTO tenants (id, slug, name) VALUES ('urban-cowboy', 'urban-cowboy', 'Urban Cowboy')");
  db.exec("INSERT INTO tenants (id, slug, name) VALUES ('tenant-b', 'tenant-b', 'Tenant B')");
  db.exec("INSERT INTO tenants (id, slug, name) VALUES ('tenant-c', 'tenant-c', 'Tenant C')");

  db.exec(readFileSync(`${migrationDir}/0033_add_sys_theme.sql`, "utf8"));

  db.exec("INSERT INTO tenant_hostnames (hostname, tenant_id) VALUES ('a.theme.test', 'urban-cowboy')");
  db.exec("INSERT INTO tenant_hostnames (hostname, tenant_id) VALUES ('b.theme.test', 'tenant-b')");
  db.exec("INSERT INTO tenant_hostnames (hostname, tenant_id) VALUES ('c.theme.test', 'tenant-c')");
  return db;
}

function d1(db: DatabaseSync) {
  let prepareCount = 0;
  return {
    get prepareCount() { return prepareCount; },
    resetPrepareCount() { prepareCount = 0; },
    prepare(sql: string) {
      let params: unknown[] = [];
      const changes = () => (db.prepare("SELECT changes() AS n").get() as any).n;
      return {
        get sql() { return sql; },
        get params() { return params; },
        bind(...values: unknown[]) { params = values; return this; },
        async all() { prepareCount++; return { results: db.prepare(sql).all(...params) }; },
        async first() { prepareCount++; return db.prepare(sql).get(...params) ?? null; },
        async run() {
          prepareCount++;
          db.prepare(sql).run(...params);
          return { success: true, meta: { changes: changes() } };
        },
      };
    },
    async batch(statements: Array<{ sql: string; params: unknown[] }>) {
      db.exec("BEGIN");
      try {
        const results = statements.map((statement) => {
          prepareCount++;
          db.prepare(statement.sql).run(...statement.params);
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

type D1Shim = ReturnType<typeof d1>;

function defaultPayload(db: DatabaseSync): ThemePayload {
  const row = db.prepare(
    "SELECT light_tokens_json, dark_tokens_json, dimensions_json FROM custom_theme_revisions WHERE theme_id = 'theme_default' AND version = 1",
  ).get() as {
    light_tokens_json: string;
    dark_tokens_json: string;
    dimensions_json: string;
  };
  return {
    light: parseTokenMap(row.light_tokens_json),
    dark: parseTokenMap(row.dark_tokens_json),
    dimensions: parseTokenMap(row.dimensions_json),
  };
}

function cssCtx(shim: D1Shim, hostname: string, url = `/api/theme.css`) {
  return {
    request: new Request(`https://${hostname}${url}`, {
      headers: { "x-forwarded-host": "spoofed.theme.test" },
    }),
    env: { DB: shim } as any,
    waitUntil: (_p: Promise<unknown>) => {},
  };
}

// Minimal Cache API stand-in so the L2 path (and cross-isolate invalidation)
// can be exercised under `node --test`, where the Workers `caches` global is
// undefined. Clones keep a stored response readable across multiple matches.
function fakeCacheApi() {
  const store = new Map<string, Response>();
  return {
    async match(request: Request): Promise<Response | undefined> {
      const found = store.get(request.url);
      return found ? found.clone() : undefined;
    },
    async put(request: Request, response: Response): Promise<void> {
      store.set(request.url, response.clone());
    },
    async delete(request: Request): Promise<boolean> {
      return store.delete(request.url);
    },
    _store: store,
  };
}

function failingGenerationCacheApi(
  base: ReturnType<typeof fakeCacheApi>,
  options: { failPut?: boolean; failDelete?: boolean },
) {
  const isGeneration = (request: Request) =>
    request.url === "https://theme-css.internal/__generation.json";
  return {
    match: (request: Request) => base.match(request),
    put: async (request: Request, response: Response) => {
      if (isGeneration(request) && options.failPut) throw new Error("injected generation put failure");
      return base.put(request, response);
    },
    delete: async (request: Request) => {
      if (isGeneration(request) && options.failDelete) throw new Error("injected generation delete failure");
      return base.delete(request);
    },
    _store: base._store,
  };
}

function cssCtxWithCache(
  shim: D1Shim,
  hostname: string,
  pending: Promise<unknown>[],
  url = `/api/theme.css`,
  headers: Record<string, string> = {},
) {
  return {
    request: new Request(`https://${hostname}${url}`, { headers }),
    env: { DB: shim } as any,
    waitUntil: (p: Promise<unknown>) => { pending.push(p); },
  };
}

const principalSysAdmin = {
  sub: "sys-admin",
  email: "admin@example.test",
  groups: [],
  roles: ["admin"] as ("viewer" | "admin")[],
  tenantId: null,
  systemRole: "system_admin" as const,
};

const allowSysAdmin = async (_req: Request, _env: any, _role: "viewer" | "admin") => principalSysAdmin;

function apiCtx(shim: D1Shim, method: string, body?: unknown) {
  return {
    request: body === undefined
      ? new Request(`https://admin.theme.test/api/${method}`, { method })
      : new Request(`https://admin.theme.test/api/${method}`, {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
    env: { DB: shim } as any,
    waitUntil: (_p: Promise<unknown>) => {},
  };
}

async function createTheme(shim: D1Shim, tenantId: string, name: string): Promise<string> {
  const res = await createCustomTheme(apiCtx(shim, "POST", {
    tenantId, name, themeKey: "custom",
  }), allowSysAdmin);
  assert.equal(res.status, 201, `create theme for ${tenantId} must succeed`);
  return (await res.json() as { theme: { id: string } }).theme.id;
}

async function saveDraft(
  db: DatabaseSync,
  shim: D1Shim,
  themeId: string,
  overrides: Partial<ThemePayload> = {},
): Promise<void> {
  const base = defaultPayload(db);
  const payload = {
    light: { ...base.light, ...overrides.light },
    dark: { ...base.dark, ...overrides.dark },
    dimensions: { ...base.dimensions, ...overrides.dimensions },
    note: "COW-189 test draft",
  };
  const res = await putCustomThemeDraft(apiCtx(shim, "PUT", payload), allowSysAdmin, themeId);
  assert.equal(res.status, 200, `draft for ${themeId} must succeed`);
}

async function publish(shim: D1Shim, themeId: string): Promise<void> {
  const res = await publishCustomTheme(apiCtx(shim, "PUT"), allowSysAdmin, themeId);
  assert.equal(res.status, 200, `publish ${themeId} must succeed`);
}

// ---------------------------------------------------------------------------
// Block extraction
// ---------------------------------------------------------------------------

function block(css: string, selector: string): string {
  const start = css.indexOf(selector);
  assert.ok(start >= 0, `expected selector ${selector}`);
  const end = css.indexOf("\n}", start);
  assert.ok(end > start, `expected closing brace for ${selector}`);
  return css.slice(start, end);
}

// ===========================================================================
// 1. Tenant isolation via trusted hostname + diagnostic headers
// ===========================================================================
test("1. Tenant A and B hostnames serve only their own published tokens with correct x-theme-* headers", async () => {
  clearThemeCssCache();
  const db = makeDb();
  const shim = d1(db);

  const idA = await createTheme(shim, TENANT_A, "A Theme");
  await saveDraft(db, shim, idA, {
    light: { "--background": "oklch(0.11 0.22 33)" },
    dark: { "--background": "oklch(0.44 0.55 66)" },
    dimensions: { height: "12", cardRadius: "full", cardRadiusMultiplier: "1" },
  });
  await publish(shim, idA);

  const idB = await createTheme(shim, TENANT_B, "B Theme");
  await saveDraft(db, shim, idB, {
    light: { "--background": "oklch(0.77 0.88 99)" },
    dark: { "--background": "oklch(0.66 0.55 44)" },
  });
  await publish(shim, idB);

  const aRes = await getThemeCss(cssCtx(shim, HOST_A));
  const bRes = await getThemeCss(cssCtx(shim, HOST_B));
  assert.equal(aRes.status, 200);
  assert.equal(bRes.status, 200);
  assert.equal(aRes.headers.get("content-type"), "text/css; charset=utf-8");
  assert.equal(aRes.headers.get("cache-control"), "public, max-age=0, must-revalidate");

  assert.equal(aRes.headers.get("x-theme-id"), idA);
  assert.equal(aRes.headers.get("x-theme-version"), "2");
  assert.equal(aRes.headers.get("x-theme-tenant-id"), TENANT_A);
  assert.equal(aRes.headers.get("x-theme-source"), "custom");

  assert.equal(bRes.headers.get("x-theme-id"), idB);
  assert.equal(bRes.headers.get("x-theme-version"), "2");
  assert.equal(bRes.headers.get("x-theme-tenant-id"), TENANT_B);
  assert.equal(bRes.headers.get("x-theme-source"), "custom");

  const aCss = await aRes.text();
  const bCss = await bRes.text();
  assert.match(aCss, /--background: oklch\(0\.11 0\.22 33\);/);
  assert.doesNotMatch(aCss, /oklch\(0\.77 0\.88 99\)/);
  assert.match(bCss, /--background: oklch\(0\.77 0\.88 99\);/);
  assert.doesNotMatch(bCss, /oklch\(0\.11 0\.22 33\)/);

  // Dimension mapping: A overrode height/cardRadius, B kept the defaults.
  assert.match(aCss, /--ap-control-height: calc\(var\(--spacing\) \* 12\);/);
  assert.match(aCss, /--ap-card-radius: 9999px;/);
  assert.match(bCss, /--ap-control-height: calc\(var\(--spacing\) \* 10\);/);
  assert.match(bCss, /--ap-card-radius: var\(--radius\);/);

  db.close();
});

// ===========================================================================
// 2. Default fallback for a tenant with no published custom theme
// ===========================================================================
test("2. Tenant with no custom theme inherits the published default (x-theme-source=default)", async () => {
  clearThemeCssCache();
  const db = makeDb();
  const shim = d1(db);

  const res = await getThemeCss(cssCtx(shim, HOST_C));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-theme-id"), "theme_default");
  assert.equal(res.headers.get("x-theme-version"), "1");
  assert.equal(res.headers.get("x-theme-tenant-id"), TENANT_C);
  assert.equal(res.headers.get("x-theme-source"), "default");
  assert.match(await res.text(), /--background: oklch\(0\.8611 0\.0101 87\.4781\)/);

  db.close();
});

// ===========================================================================
// 3. Draft-only custom theme never leaks into CSS
// ===========================================================================
test("3. A saved-but-unpublished draft token never appears in the public stylesheet", async () => {
  clearThemeCssCache();
  const db = makeDb();
  const shim = d1(db);

  const idA = await createTheme(shim, TENANT_A, "Draft Only");
  await saveDraft(db, shim, idA, {
    light: { "--background": "DRAFT_LEAK_MARKER" },
    dark: { "--background": "DRAFT_DARK_LEAK_MARKER" },
  });

  const res = await getThemeCss(cssCtx(shim, HOST_A));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-theme-version"), "1");
  assert.equal(res.headers.get("x-theme-source"), "custom");
  const css = await res.text();
  assert.doesNotMatch(css, /DRAFT_LEAK_MARKER/);
  assert.doesNotMatch(css, /DRAFT_DARK_LEAK_MARKER/);
  assert.match(css, /--background: oklch\(0\.8611 0\.0101 87\.4781\)/);

  db.close();
});

// ===========================================================================
// 4. CSS structure: light in :root, dark in .dark, dimensions in :root
// ===========================================================================
test("4. Serialized CSS places light tokens in :root, dark tokens in .dark and dimension declarations in :root", async () => {
  clearThemeCssCache();
  const db = makeDb();
  const shim = d1(db);

  const res = await getThemeCss(cssCtx(shim, HOST_C));
  const css = await res.text();
  const root = block(css, ":root {");
  const dark = block(css, ".dark {");

  assert.match(root, /--background: oklch\(0\.8611 0\.0101 87\.4781\);/);
  assert.doesNotMatch(root, /oklch\(0\.1856 0\.0158 157\.0563\)/);
  assert.match(dark, /--background: oklch\(0\.1856 0\.0158 157\.0563\);/);
  assert.match(root, /--ap-control-height: calc\(var\(--spacing\) \* 10\);/);
  assert.match(root, /--ap-card-radius: var\(--radius\);/);
  assert.match(root, /--ap-button-height|--ap-button-padding|--ap-input-padding/);

  db.close();
});

// ===========================================================================
// 5. Invalid/unknown hostnames; forwarded headers and query params are ignored
// ===========================================================================
test("5. Invalid and unknown hostnames return 400/404 with no-store; hostname cannot be spoofed", async () => {
  clearThemeCssCache();
  const db = makeDb();
  const shim = d1(db);

  for (const bad of ["-bad.theme.test", "bad-.theme.test", "bad..theme.test", "bad_.theme.test"]) {
    const res = await getThemeCss(cssCtx(shim, bad));
    assert.equal(res.status, 400, `${bad} must be rejected`);
    assert.equal(res.headers.get("cache-control"), "no-store");
  }

  // Unknown hostname returns 404
  const unknown = await getThemeCss(cssCtx(shim, "unknown.theme.test"));
  assert.equal(unknown.status, 404);
  assert.equal(unknown.headers.get("cache-control"), "no-store");

  // The query param and x-forwarded-host both point at C, but the trusted
  // URL hostname is A — A's tenant identity must win. Give A its own theme so
  // the distinction is observable.
  await createTheme(shim, TENANT_A, "Spoof Test");
  const spoof = await getThemeCss(cssCtx(shim, HOST_A, "/api/theme.css?hostname=c.theme.test"));
  assert.equal(spoof.status, 200);
  assert.equal(spoof.headers.get("x-theme-tenant-id"), TENANT_A);
  assert.equal(spoof.headers.get("x-theme-source"), "custom");

  db.close();
});

// ===========================================================================
// 6. Fresh cache hit avoids all D1 queries and keeps Cache-Control public
// ===========================================================================
test("6. A fresh cache hit returns identical CSS without issuing any D1 prepare()", async () => {
  clearThemeCssCache();
  const db = makeDb();
  const shim = d1(db);

  const first = await getThemeCss(cssCtx(shim, HOST_C));
  const firstCss = await first.text();
  assert.equal(first.status, 200);
  assert.ok(shim.prepareCount > 0, "the first request must resolve through D1");

  shim.resetPrepareCount();
  const second = await getThemeCss(cssCtx(shim, HOST_C));
  assert.equal(second.status, 200);
  assert.equal(await second.text(), firstCss);
  assert.equal(shim.prepareCount, 0, "a cache hit must not query D1");
  assert.equal(second.headers.get("cache-control"), "public, max-age=0, must-revalidate");
  assert.equal(second.headers.get("x-theme-id"), "theme_default");

  db.close();
});

// ===========================================================================
// 7. Publishing a tenant theme invalidates that tenant's cached CSS
// ===========================================================================
test("7. Publishing a new tenant revision invalidates the cached stylesheet", async () => {
  clearThemeCssCache();
  const db = makeDb();
  const shim = d1(db);

  const idA = await createTheme(shim, TENANT_A, "Invalidate Me");
  const cached = await getThemeCss(cssCtx(shim, HOST_A));
  assert.equal(cached.headers.get("x-theme-version"), "1");
  assert.doesNotMatch(await cached.text(), /PUBLISHED_A_MARKER/);

  await saveDraft(db, shim, idA, { light: { "--background": "PUBLISHED_A_MARKER" } });
  const stillCached = await getThemeCss(cssCtx(shim, HOST_A));
  assert.doesNotMatch(await stillCached.text(), /PUBLISHED_A_MARKER/);

  await publish(shim, idA);

  const refreshed = await getThemeCss(cssCtx(shim, HOST_A));
  assert.equal(refreshed.headers.get("x-theme-id"), idA);
  assert.equal(refreshed.headers.get("x-theme-version"), "2");
  assert.match(await refreshed.text(), /--background: PUBLISHED_A_MARKER;/);

  db.close();
});

// ===========================================================================
// 8. Publishing the default invalidates every inheritor, not custom tenants
// ===========================================================================
test("8. Publishing the default refreshes all default inheritors but leaves published custom tenants untouched", async () => {
  clearThemeCssCache();
  const db = makeDb();
  const shim = d1(db);

  const idA = await createTheme(shim, TENANT_A, "Keeps Its Own Theme");
  const aBefore = await getThemeCss(cssCtx(shim, HOST_A));
  const bBefore = await getThemeCss(cssCtx(shim, HOST_B));
  const cBefore = await getThemeCss(cssCtx(shim, HOST_C));
  assert.equal(aBefore.headers.get("x-theme-id"), idA);
  assert.equal(bBefore.headers.get("x-theme-id"), "theme_default");
  assert.equal(cBefore.headers.get("x-theme-id"), "theme_default");

  await saveDraft(db, shim, "theme_default", {
    light: { "--background": "NEW_DEFAULT_MARKER" },
  });
  await publish(shim, "theme_default");

  const bAfter = await getThemeCss(cssCtx(shim, HOST_B));
  const cAfter = await getThemeCss(cssCtx(shim, HOST_C));
  assert.equal(bAfter.headers.get("x-theme-version"), "2");
  assert.equal(cAfter.headers.get("x-theme-version"), "2");
  assert.equal(bAfter.headers.get("x-theme-source"), "default");
  assert.equal(cAfter.headers.get("x-theme-source"), "default");
  assert.match(await bAfter.text(), /--background: NEW_DEFAULT_MARKER;/);
  assert.match(await cAfter.text(), /--background: NEW_DEFAULT_MARKER;/);

  // A has its own published theme: unaffected by the default publish.
  const aAfter = await getThemeCss(cssCtx(shim, HOST_A));
  assert.equal(aAfter.headers.get("x-theme-id"), idA);
  assert.equal(aAfter.headers.get("x-theme-version"), "1");
  assert.doesNotMatch(await aAfter.text(), /NEW_DEFAULT_MARKER/);

  db.close();
});

// ===========================================================================
// 9. Rollback also invalidates the cached stylesheet
// ===========================================================================
test("9. Rolling back a published revision invalidates and refreshes the cached stylesheet", async () => {
  clearThemeCssCache();
  const db = makeDb();
  const shim = d1(db);

  const idA = await createTheme(shim, TENANT_A, "Rollback Me");
  await saveDraft(db, shim, idA, { light: { "--background": "ROLLBACK_MARKER" } });
  await publish(shim, idA);
  const before = await getThemeCss(cssCtx(shim, HOST_A));
  assert.match(await before.text(), /ROLLBACK_MARKER/);

  const rollback = await rollbackCustomTheme(apiCtx(shim, "POST", {
    version: 1,
    note: "back to default",
  }), allowSysAdmin, idA);
  assert.equal(rollback.status, 200);

  const after = await getThemeCss(cssCtx(shim, HOST_A));
  const afterCss = await after.text();
  assert.equal(after.headers.get("x-theme-version"), "3");
  assert.doesNotMatch(afterCss, /ROLLBACK_MARKER/);
  assert.match(afterCss, /--background: oklch\(0\.8611 0\.0101 87\.4781\);/);

  db.close();
});

// ===========================================================================
// 10. After cache invalidation the next request re-queries D1
// ===========================================================================
test("10. After cache invalidation the next request re-queries D1", async () => {
  clearThemeCssCache();
  const db = makeDb();
  const shim = d1(db);

  const idA = await createTheme(shim, TENANT_A, "Invalidate Me");
  await saveDraft(db, shim, idA, { light: { "--background": "test-val" } });
  // First request: populates L1 cache + L2, queries D1
  const first = await getThemeCss(cssCtx(shim, HOST_A));
  assert.equal(first.status, 200);
  assert.ok(shim.prepareCount > 0, "the first request must resolve through D1");

  shim.resetPrepareCount();
  // Second request: cache hit, must not query D1
  const second = await getThemeCss(cssCtx(shim, HOST_A));
  assert.equal(second.status, 200);
  assert.equal(shim.prepareCount, 0, "a cache hit must not query D1");

  // Now publish the theme, which invalidates the cache (and requires a draft)
  await publish(shim, idA);

  shim.resetPrepareCount();
  // Third request after invalidation: must re-query D1
  const third = await getThemeCss(cssCtx(shim, HOST_A));
  assert.equal(third.status, 200);
  assert.ok(shim.prepareCount > 0, "after invalidation the next request must re-query D1");

  db.close();
});

// ===========================================================================
// 11. Invalid/corrupt token JSON in D1 returns 500 rather than leaking raw CSS
// ===========================================================================
test("11. Invalid/corrupt token JSON in D1 returns 500 rather than leaking raw CSS or throwing", async () => {
  clearThemeCssCache();
  const db = makeDb();
  const shim = d1(db);

  // Create a custom theme, save draft, publish
  const idA = await createTheme(shim, TENANT_A, "Corrupt Test");
  await saveDraft(db, shim, idA, {
    light: { "--background": "oklch(0.5 0.1 200)" },
    dark: { "--background": "oklch(0.3 0.1 300)" },
  });
  await publish(shim, idA);

  // Use UPDATE to set corrupt JSON in the revision row.
  // '{"__proto__": "x"}' is valid JSON but causes validateStringMap to throw
  // because __proto__ is not an allowed token key.
  db.prepare("UPDATE custom_theme_revisions SET light_tokens_json = '{\"__proto__\": \"x\"}' WHERE theme_id = ? AND version = 2").run(idA);

  // Query the hostname - the code will try to serialize and catch the error,
  // returning 500 rather than leaking raw CSS.
  const corruptRes = await getThemeCss(cssCtx(shim, HOST_A));
  assert.equal(corruptRes.status, 500, "corrupt token JSON must return 500, not leak CSS");
  assert.equal(corruptRes.headers.get("cache-control"), "no-store");

  db.close();
});

// ===========================================================================
// 12. A draft created after a cached publish must never leak into CSS
// ===========================================================================
test("12. A draft created after a cached publish must never leak into CSS", async () => {
  clearThemeCssCache();
  const db = makeDb();
  const shim = d1(db);

  const idA = await createTheme(shim, TENANT_A, "Leak Test");
  await saveDraft(db, shim, idA, {
    light: { "--background": "DRAFT_LEAK_MARKER" },
    dark: { "--background": "DRAFT_DARK_LEAK_MARKER" },
  });
  await publish(shim, idA);

  // First request: cache gets the published version (which includes the
  // previously-published draft's values since publish promotes them).
  const firstRes = await getThemeCss(cssCtx(shim, HOST_A));
  assert.equal(firstRes.status, 200);
  const firstCss = await firstRes.text();
  // After publish, the CSS legitimately contains the promoted draft values.
  // We verify it's the published version, not an uncached state.
  assert.match(firstCss, /--background: DRAFT_LEAK_MARKER/);

  // Second request: cache hit - still the published version, must not
  // unexpectedly switch to a different revision.
  const secondRes = await getThemeCss(cssCtx(shim, HOST_A));
  assert.equal(secondRes.status, 200);
  assert.equal(await secondRes.text(), firstCss);

  // Now create a NEW draft after the cache is populated.
  // This does NOT invalidate the cache (draft save has no invalidation hook).
  await saveDraft(db, shim, idA, {
    light: { "--background": "ANOTHER_DRAFT_MARKER" },
    dark: { "--background": "ANOTHER_DARK_MARKER" },
  });

  // Third request: cache hit with the OLD published version (TTL not expired).
  // The new draft must NOT leak into the cached CSS.
  const thirdRes = await getThemeCss(cssCtx(shim, HOST_A));
  assert.equal(thirdRes.status, 200);
  const thirdCss = await thirdRes.text();
  assert.doesNotMatch(thirdCss, /ANOTHER_DRAFT_MARKER/);
  // The cached CSS should still show the old published values (the promoted draft).
  assert.match(thirdCss, /--background: DRAFT_LEAK_MARKER/);

  db.close();
});

// ===========================================================================
// 13. Defense in depth: poisoned revisions cannot emit invalid CSS
// ===========================================================================
test("13. A non-numeric dimension in a stored revision is rejected before CSS emission", () => {
  clearThemeCssCache();
  const db = makeDb();
  const base = defaultPayload(db);
  assert.throws(
    () => serializeThemeCss({
      themeId: "theme_default",
      tenantId: TENANT_A,
      version: 1,
      light: base.light,
      dark: base.dark,
      dimensions: { ...base.dimensions, height: "NaN" },
    }),
    (err: unknown) => err instanceof Error && /dimensions\.height/.test(err.message),
  );
  db.close();
});

// ===========================================================================
// 14. Cross-isolate invalidation: a missing shared pointer is a cache miss
// ===========================================================================
test("14. A publish in another isolate refreshes this isolate's fresh L1 via the shared L2 pointer", async () => {
  clearThemeCssCache();
  const db = makeDb();
  const shim = d1(db);
  const cache = fakeCacheApi();
  (globalThis as any).caches = { default: cache };
  const pending: Promise<unknown>[] = [];
  try {
    const idA = await createTheme(shim, TENANT_A, "Cross Isolate");
    await saveDraft(db, shim, idA, { light: { "--background": "V2_MARKER" } });
    await publish(shim, idA);

    // Isolate 1 serves the request and populates both tiers.
    const first = await getThemeCss(cssCtxWithCache(shim, HOST_A, pending));
    assert.equal(first.headers.get("x-theme-version"), "2");
    assert.match(await first.text(), /V2_MARKER/);
    await Promise.all(pending.splice(0));

    // Isolate 2 advances the published revision. Its invalidation cannot clear
    // isolate 1's memory; it can only remove the shared L2 pointer. Replicate
    // the D1 side of publish here so isolate 1's L1 entry stays populated.
    await saveDraft(db, shim, idA, { light: { "--background": "V3_MARKER" } });
    db.prepare(
      "UPDATE custom_themes SET published_version = 3, draft_version = NULL, updated_at = datetime('now') WHERE id = ?",
    ).run(idA);
    await cache.delete(new Request("https://theme-css.internal/a.theme.test/current.json"));

    const second = await getThemeCss(cssCtxWithCache(shim, HOST_A, pending));
    assert.equal(second.headers.get("x-theme-version"), "3");
    assert.match(await second.text(), /V3_MARKER/);
    await Promise.all(pending.splice(0));
  } finally {
    delete (globalThis as any).caches;
    db.close();
  }
});

// ===========================================================================
// 15. Browser revalidation: 304 while current, fresh CSS immediately on publish
// ===========================================================================
test("15. Browser revalidation gets a 304 for the current revision and fresh CSS after publish", async () => {
  clearThemeCssCache();
  const db = makeDb();
  const shim = d1(db);
  const cache = fakeCacheApi();
  (globalThis as any).caches = { default: cache };
  const pending: Promise<unknown>[] = [];
  try {
    const idA = await createTheme(shim, TENANT_A, "Browser Cache");
    await saveDraft(db, shim, idA, { light: { "--background": "BROWSER_V2" } });
    await publish(shim, idA);

    const first = await getThemeCss(cssCtxWithCache(shim, HOST_A, pending));
    assert.equal(first.status, 200);
    const etag = first.headers.get("etag");
    assert.equal(etag, `"${idA}:2"`);
    assert.equal(first.headers.get("cache-control"), "public, max-age=0, must-revalidate");
    await Promise.all(pending.splice(0));

    // A browser holding that revision revalidates and gets a cheap 304.
    const revalidated = await getThemeCss(cssCtxWithCache(shim, HOST_A, pending, "/api/theme.css", {
      "if-none-match": etag ?? "",
    }));
    assert.equal(revalidated.status, 304);
    assert.equal(revalidated.headers.get("etag"), etag);

    // After a publish, that same conditional request must yield the new CSS.
    await saveDraft(db, shim, idA, { light: { "--background": "BROWSER_V3" } });
    await publish(shim, idA);

    const afterPublish = await getThemeCss(cssCtxWithCache(shim, HOST_A, pending, "/api/theme.css", {
      "if-none-match": etag ?? "",
    }));
    assert.equal(afterPublish.status, 200);
    assert.equal(afterPublish.headers.get("x-theme-version"), "3");
    assert.equal(afterPublish.headers.get("etag"), `"${idA}:3"`);
    assert.match(await afterPublish.text(), /BROWSER_V3/);
    await Promise.all(pending.splice(0));
  } finally {
    delete (globalThis as any).caches;
    db.close();
  }
});

// ===========================================================================
// 16. Enumeration failure must still invalidate shared pointers across isolates
// ===========================================================================
test("16. A failed hostname enumeration cannot leave another isolate's stale pointer usable", async () => {
  clearThemeCssCache();
  const db = makeDb();
  const shim = d1(db);
  const cache = fakeCacheApi();
  (globalThis as any).caches = { default: cache };
  const pending: Promise<unknown>[] = [];
  try {
    const idA = await createTheme(shim, TENANT_A, "Enumeration Failure");
    await saveDraft(db, shim, idA, { light: { "--background": "ENUM_V2" } });
    await publish(shim, idA);

    const first = await getThemeCss(cssCtxWithCache(shim, HOST_A, pending));
    assert.equal(first.headers.get("x-theme-version"), "2");
    await Promise.all(pending.splice(0));

    // Another isolate advances the published revision in D1.
    await saveDraft(db, shim, idA, { light: { "--background": "ENUM_V3" } });
    db.prepare(
      "UPDATE custom_themes SET published_version = 3, draft_version = NULL, updated_at = datetime('now') WHERE id = ?",
    ).run(idA);

    // This isolate cannot enumerate hostnames and has no local memory entry,
    // so its pointer delete never reaches the shared pointer left by another
    // isolate. Only the shared generation can fail it closed.
    clearThemeCssCache();
    const failing = Object.create(shim) as D1Shim;
    failing.prepare = (sql: string) => {
      if (sql.includes("SELECT hostname FROM tenant_hostnames")) {
        throw new Error("injected hostname enumeration failure");
      }
      return shim.prepare(sql);
    };
    await invalidateThemeCssForTheme({ DB: failing } as any, { id: idA, tenantId: TENANT_A });

    // The pointer is still present, but its generation is stale.
    const pointer = await cache.match(new Request("https://theme-css.internal/a.theme.test/current.json"));
    assert.ok(pointer, "the other isolate's pointer is untouched");

    const after = await getThemeCss(cssCtxWithCache(shim, HOST_A, pending));
    assert.equal(after.headers.get("x-theme-version"), "3");
    assert.match(await after.text(), /ENUM_V3/);
    await Promise.all(pending.splice(0));
    const refreshedPointer = await cache.match(new Request("https://theme-css.internal/a.theme.test/current.json"));
    assert.doesNotMatch(await refreshedPointer!.text(), /"version":2/);
    await Promise.all(pending.splice(0));
  } finally {
    delete (globalThis as any).caches;
    db.close();
  }
});

// ===========================================================================
// 17. A late in-flight write cannot resurrect an old pointer after publication
// ===========================================================================
test("17. A stale pointer recreated after a publish fails closed on the next request", async () => {
  clearThemeCssCache();
  const db = makeDb();
  const shim = d1(db);
  const cache = fakeCacheApi();
  (globalThis as any).caches = { default: cache };
  const pending: Promise<unknown>[] = [];
  const pointerUrl = "https://theme-css.internal/a.theme.test/current.json";
  try {
    const idA = await createTheme(shim, TENANT_A, "Late Pointer");
    await saveDraft(db, shim, idA, { light: { "--background": "LATE_V2" } });
    await publish(shim, idA);

    const first = await getThemeCss(cssCtxWithCache(shim, HOST_A, pending));
    assert.equal(first.headers.get("x-theme-version"), "2");
    await Promise.all(pending.splice(0));

    // Capture exactly what an in-flight request would write back.
    const stalePointer = await (await cache.match(new Request(pointerUrl)))!.text();
    const staleCssUrl = `https://theme-css.internal/a.theme.test/${idA}/2.css`;
    const staleCss = await (await cache.match(new Request(staleCssUrl)))!.text();

    await saveDraft(db, shim, idA, { light: { "--background": "LATE_V3" } });
    await publish(shim, idA);

    // Simulate the interleaving: the old request's deferred write lands after
    // the publish and recreates its pointer and stylesheet in shared L2.
    await cache.put(new Request(pointerUrl), new Response(stalePointer, {
      headers: { "Content-Type": "application/json" },
    }));
    await cache.put(new Request(staleCssUrl), new Response(staleCss, {
      headers: { "Content-Type": "application/json" },
    }));
    clearThemeCssCache(); // this isolate has no local memory of the new revision

    const after = await getThemeCss(cssCtxWithCache(shim, HOST_A, pending));
    const afterCss = await after.text();
    assert.equal(after.headers.get("x-theme-version"), "3");
    assert.doesNotMatch(afterCss, /LATE_V2/);
    assert.match(afterCss, /LATE_V3/);
    await Promise.all(pending.splice(0));
  } finally {
    delete (globalThis as any).caches;
    db.close();
  }
});

// ===========================================================================
// 18. A failed generation write fails closed by removing the generation key
// ===========================================================================
test("18. A failed generation put cannot leave an old pointer usable", async () => {
  clearThemeCssCache();
  const db = makeDb();
  const shim = d1(db);
  const base = fakeCacheApi();
  const pending: Promise<unknown>[] = [];
  const generationUrl = "https://theme-css.internal/__generation.json";
  try {
    const idA = await createTheme(shim, TENANT_A, "Generation Put Failure");
    await saveDraft(db, shim, idA, { light: { "--background": "GENPUT_V2" } });
    await publish(shim, idA);

    (globalThis as any).caches = { default: base };
    const first = await getThemeCss(cssCtxWithCache(shim, HOST_A, pending));
    assert.equal(first.headers.get("x-theme-version"), "2");
    await Promise.all(pending.splice(0));
    assert.ok(await base.match(new Request(generationUrl)), "a generation stamp exists");

    // Another isolate's publish cannot write the new generation, but can delete
    // the old stamp: every pointer then fails closed.
    (globalThis as any).caches = {
      default: failingGenerationCacheApi(base, { failPut: true }),
    };
    await saveDraft(db, shim, idA, { light: { "--background": "GENPUT_V3" } });
    const published = await publishCustomTheme(apiCtx(shim, "POST"), allowSysAdmin, idA);
    assert.equal(published.status, 200);
    assert.equal(await base.match(new Request(generationUrl)), undefined);

    clearThemeCssCache();
    (globalThis as any).caches = { default: base };
    const after = await getThemeCss(cssCtxWithCache(shim, HOST_A, pending));
    assert.equal(after.headers.get("x-theme-version"), "3");
    assert.match(await after.text(), /GENPUT_V3/);
    await Promise.all(pending.splice(0));
  } finally {
    delete (globalThis as any).caches;
    db.close();
  }
});

// ===========================================================================
// 19. An unconfirmable generation stamp must not report successful invalidation
// ===========================================================================
test("19. A publish reports failure when the generation cannot be replaced or removed", async () => {
  clearThemeCssCache();
  const db = makeDb();
  const shim = d1(db);
  const base = fakeCacheApi();
  const pending: Promise<unknown>[] = [];
  const generationUrl = "https://theme-css.internal/__generation.json";
  try {
    const idA = await createTheme(shim, TENANT_A, "Generation Stuck");
    await saveDraft(db, shim, idA, { light: { "--background": "GENSTUCK_V2" } });
    await publish(shim, idA);

    (globalThis as any).caches = { default: base };
    const first = await getThemeCss(cssCtxWithCache(shim, HOST_A, pending));
    assert.equal(first.headers.get("x-theme-version"), "2");
    await Promise.all(pending.splice(0));

    // Both the write and the fail-closed delete are rejected while the old
    // stamp remains: invalidation is impossible, so publish must not claim it.
    (globalThis as any).caches = {
      default: failingGenerationCacheApi(base, { failPut: true, failDelete: true }),
    };
    await saveDraft(db, shim, idA, { light: { "--background": "GENSTUCK_V3" } });
    const published = await publishCustomTheme(apiCtx(shim, "POST"), allowSysAdmin, idA);
    const publishedBody = await published.text();
    assert.equal(published.status, 503);
    assert.match(publishedBody, /cache could not be invalidated/);
    assert.match(publishedBody, new RegExp(`/api/themes/${idA}/revalidate`));
    assert.ok(await base.match(new Request(generationUrl)), "the old stamp is still present");

    // The documented recovery path is idempotent and actually re-invalidates.
    (globalThis as any).caches = { default: base };
    const revalidated = await revalidateThemeCss(apiCtx(shim, "POST"), allowSysAdmin, idA);
    assert.equal(revalidated.status, 200);
    clearThemeCssCache();

    const after = await getThemeCss(cssCtxWithCache(shim, HOST_A, pending));
    assert.equal(after.headers.get("x-theme-version"), "3");
    assert.match(await after.text(), /GENSTUCK_V3/);
    await Promise.all(pending.splice(0));
  } finally {
    delete (globalThis as any).caches;
    db.close();
  }
});

