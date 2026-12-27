// COW-218 active Admin Portal route: DashboardPanelHost -> AdminWordsmithPanel
// consumes admin-app/lib/app-copy-mapper.ts and talks to the same API contract
// through the admin dashboard client (same fetch path as the App Router proxy).
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { listAppCopy, saveAppCopyOverride, type AppCopyAuthorize } from "../worker/app-copy.ts";

const TENANT = "urban-cowboy";
const CATS = "catskills";
const DENVER = "denver";
const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const manifest = JSON.parse(read("migrations/manifest.json")) as { migrations: { file: string }[] };
  for (const entry of manifest.migrations) db.exec(read(`migrations/${entry.file}`));
  db.exec(`
    INSERT INTO tenants (id, slug, name) VALUES ('${TENANT}', 'urban-cowboy', 'Urban Cowboy');
    INSERT INTO app_settings(id,tenant_id,setting_key,portal_name,value,enabled,is_global) VALUES ('feature-toggle','${TENANT}','booking.enable_feature_section','Feature Section','true',1,1);
    INSERT INTO locations (id, tenant_id, slug, name, mews_hotel_id) VALUES
      ('${CATS}', '${TENANT}', 'catskills', 'Catskills', 'mews-config-hotel'),
      ('${DENVER}', '${TENANT}', 'denver', 'Denver', 'mews-config-denver');
    INSERT INTO icons
      (id, tenant_id, name, slug, category, category_id, svg_content, svg_hash, normalized_svg_hash, is_global, status)
    VALUES
      ('icon-1', '${TENANT}', 'Hammock', 'hammock', 'other', 'other', '<svg/>', 'hash-1', 'norm-1', 1, 'active');
  `);
  return db;
}

function d1(db: DatabaseSync): any {
  return {
    prepare(sql: string) {
      let params: unknown[] = [];
      return {
        bind(...values: unknown[]) { params = values; return this; },
        async all() { return { results: db.prepare(sql).all(...params) }; },
        async first() { return db.prepare(sql).get(...params) ?? null; },
        async run() { return { success: true, meta: db.prepare(sql).run(...params) }; },
      };
    },
  };
}

const admin = (async () => ({
  tenantId: TENANT,
  authorizedProperties: "all" as const,
  roles: ["admin"],
  sub: "admin",
  email: "admin@example.test",
})) as AppCopyAuthorize;

function installAdminFetchStub(db: DatabaseSync) {
  const previous = globalThis.fetch;
  const requests: Array<{ method: string; url: string; body?: string }> = [];
  const env = { DB: d1(db), TENANT_ID: TENANT } as any;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
  globalThis.fetch = (async (input: any, init?: RequestInit) => {
    const method = (init?.method ?? "GET").toUpperCase();
    const path = new URL(typeof input === "string" ? input : input.url, "https://admin.example");
    const bodyText = typeof init?.body === "string" ? init.body : undefined;
    requests.push({ method, url: path.pathname + path.search, body: bodyText });
    if (path.pathname === "/api/admin/app-copy" && method === "GET") {
      const response = await listAppCopy({
        request: new Request(path.href),
        env,
      }, admin);
      return json(await response.json(), response.status);
    }
    if (path.pathname === "/api/admin/icons" && method === "GET") {
      const rows = db.prepare("SELECT id, name, slug, category, status, is_global FROM icons WHERE tenant_id = ?").all(TENANT) as any[];
      return json({
        items: rows.map((row) => ({ ...row, locationIds: [] })),
      });
    }
    const prefix = "/api/admin/app-copy/";
    if (path.pathname.startsWith(prefix) && (method === "PUT" || method === "PATCH")) {
      const copyKey = decodeURIComponent(path.pathname.slice(prefix.length));
      const response = await saveAppCopyOverride({
        request: new Request(path.href, {
          method,
          headers: { "content-type": "application/json" },
          body: bodyText ?? "{}",
        }),
        env,
      }, copyKey, admin);
      return json(await response.json(), response.status);
    }
    return json({ error: "unexpected_admin_fetch", path: path.pathname, method }, 500);
  }) as typeof fetch;
  return {
    requests,
    restore: () => { globalThis.fetch = previous; },
  };
}

let shared: {
  testing: Awaited<ReturnType<typeof import("@testing-library/react")>>;
  React: typeof import("react");
  DashboardPanelHost: (props: any) => any;
  AdminPropertyProvider: (props: any) => any;
} | null = null;

async function sharedAdminEnvironment() {
  if (shared) return shared;
  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost" });
  globalThis.window = dom.window as any;
  globalThis.document = dom.window.document as any;
  globalThis.Node = dom.window.Node as any;
  globalThis.Element = dom.window.Element as any;
  globalThis.HTMLElement = dom.window.HTMLElement as any;
  globalThis.Event = dom.window.Event as any;
  globalThis.MouseEvent = dom.window.MouseEvent as any;
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window) as any;
  globalThis.MutationObserver = dom.window.MutationObserver as any;

  const path = (await import("node:path")).default;
  const esbuild = (await import("esbuild")).default;
  const tmpDir = `./tests/.tmp_test_admin_wordsmith_${process.pid}`;
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });
  writeFileSync(`${tmpDir}/entry.ts`, [
    `export { DashboardPanelHost } from "../../admin-app/components/DashboardPanelHost.tsx";`,
    `export { AdminPropertyProvider } from "../../admin-app/lib/property-context.tsx";`,
  ].join("\n"));
  esbuild.buildSync({
    entryPoints: [`${tmpDir}/entry.ts`],
    outfile: `${tmpDir}/bundle.js`,
    bundle: true,
    format: "esm",
    packages: "external",
    jsx: "automatic",
  });
  process.once("exit", () => rmSync(tmpDir, { recursive: true, force: true }));

  const React = await import("react");
  const testing = await import("@testing-library/react");
  const { pathToFileURL } = await import("node:url");
  const { DashboardPanelHost, AdminPropertyProvider } = await import(pathToFileURL(path.resolve(tmpDir, "bundle.js")).href);
  shared = { testing, React, DashboardPanelHost, AdminPropertyProvider };
  return shared;
}

test("active Admin Portal route renders AdminWordsmithPanel and persists through the shared copy API", async () => {
  const { testing, React, DashboardPanelHost, AdminPropertyProvider } = await sharedAdminEnvironment();
  const db = makeDb();
  const stub = installAdminFetchStub(db);
  const properties = [
    { id: CATS, name: "Catskills", shortName: "Catskills", location: "Catskills" },
    { id: DENVER, name: "Denver", shortName: "Denver", location: "Denver" },
  ];
  try {
    testing.render(
      React.createElement(AdminPropertyProvider, {
        properties,
        initialPropertyId: CATS,
        authorizedPropertyId: null,
        tenantId: TENANT,
        canEdit: true,
      }, React.createElement(DashboardPanelHost, { route: "wordsmith" })),
    );
    await testing.screen.findByText("Feature Headline 1", {}, { timeout: 15_000 });
    assert.ok(testing.screen.getByText(/Scoped to:/));
    assert.ok(stub.requests.some((request) => request.url === `/api/admin/app-copy?location=${CATS}`));

    const cards = [...document.querySelectorAll<HTMLElement>('article[data-subgroup]')];
    assert.equal(cards.length, 3);
    const headlineField = [...document.querySelectorAll<HTMLElement>("[data-content-field-id]")]
      .find((node) => node.dataset.contentFieldId === "feature_section.headline_1")!;
    assert.ok(headlineField);
    assert.equal(headlineField.closest("[data-slot-placement]")?.getAttribute("data-slot-placement"), "headline");

    await testing.waitFor(() => {
      assert.equal(
        (testing.within(headlineField).getByRole("button", { name: "Save tenant" }) as HTMLButtonElement).disabled,
        false,
      );
    }, { timeout: 15_000 });
    const input = testing.within(headlineField).getByLabelText("Feature Headline 1 tenant override") as HTMLTextAreaElement;
    testing.fireEvent.change(input, { target: { value: "Admin route override" } });
    assert.equal(
      (testing.within(headlineField).getByLabelText("Feature Headline 1 tenant override") as HTMLTextAreaElement).value,
      "Admin route override",
    );
    await testing.act(async () => {
      testing.fireEvent.click(testing.within(headlineField).getByRole("button", { name: "Save tenant" }));
    });
    await testing.waitFor(() => {
      const stored = db.prepare("SELECT custom_text FROM app_copy WHERE tenant_id=? AND copy_key=?")
        .get(TENANT, "feature_section.headline_1") as any;
      assert.equal(stored?.custom_text, "Admin route override");
      const field = [...document.querySelectorAll<HTMLElement>("[data-content-field-id]")]
        .find((node) => node.dataset.contentFieldId === "feature_section.headline_1")!;
      assert.ok(field.textContent?.includes("Admin route override"));
    }, { timeout: 15_000 });
    assert.ok(stub.requests.some((request) => request.method === "PUT" && request.url.startsWith("/api/admin/app-copy/feature_section.headline_1")));
  } finally {
    stub.restore();
    testing.cleanup();
    db.close();
  }
});
