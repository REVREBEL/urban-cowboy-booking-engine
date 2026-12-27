// COW-218 end-to-end trace:
// migrated SQLite -> actual Worker handlers (GET/PUT app-copy) -> adapter ->
// WordsmithPanel -> user write -> independent SQLite readback -> reload.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { guestAppCopy, listAppCopy, saveAppCopyOverride, type AppCopyAuthorize } from "../worker/app-copy.ts";

const TENANT = "urban-cowboy";
const CATS = "catskills";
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
    INSERT INTO locations (id, tenant_id, slug, name, mews_hotel_id)
      VALUES ('${CATS}', '${TENANT}', 'catskills', 'Catskills', 'mews-config-hotel');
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

function createApi(db: DatabaseSync) {
  const env = { DB: d1(db), TENANT_ID: TENANT } as any;
  async function readJson(response: Response) {
    const body = await response.json() as any;
    if (!response.ok) throw new Error(body?.error ?? `HTTP ${response.status}`);
    return body;
  }
  return {
    async get(path: string, params?: Record<string, string | number | undefined>) {
      const url = new URL(path, "https://admin.test");
      for (const [key, value] of Object.entries(params ?? {})) {
        if (value !== undefined && value !== "") url.searchParams.set(key, String(value));
      }
      if (url.pathname === "/api/admin/app-copy") {
        const response = await listAppCopy({
          request: new Request(url.href),
          env,
        }, admin);
        return readJson(response);
      }
      if (url.pathname === "/api/admin/icons") {
        const rows = db.prepare(
          "SELECT id, name, slug, category, is_global, status FROM icons WHERE tenant_id = ? ORDER BY name",
        ).all(TENANT) as Array<Record<string, unknown>>;
        return {
          items: rows.map((row) => ({
            id: row.id,
            name: row.name,
            slug: row.slug,
            category: row.category,
            status: row.status,
            is_global: row.is_global,
            locationIds: [],
          })),
        };
      }
      throw new Error(`unexpected GET ${url.pathname}`);
    },
    async put(path: string, body: unknown) {
      const url = new URL(path, "https://admin.test");
      const prefix = "/api/admin/app-copy/";
      assert.ok(url.pathname.startsWith(prefix), `unexpected PUT ${url.pathname}`);
      const copyKey = decodeURIComponent(url.pathname.slice(prefix.length));
      const response = await saveAppCopyOverride({
        request: new Request(url.href, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
        env,
      }, copyKey, admin);
      return readJson(response);
    },
  };
}

let shared: {
  testing: Awaited<ReturnType<typeof import("@testing-library/react")>>;
  React: typeof import("react");
  WordsmithPanel: (props: { api: any }) => any;
} | null = null;

async function sharedEnvironment() {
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
  const tmpDir = `./tests/.tmp_test_wordsmith_integration_${process.pid}`;
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });
  writeFileSync(`${tmpDir}/entry.ts`, `export { WordsmithPanel } from "../../src/dashboard/WordsmithPanel.tsx";\n`);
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
  const { WordsmithPanel } = await import(pathToFileURL(path.resolve(tmpDir, "bundle.js")).href);
  shared = { testing, React, WordsmithPanel };
  return shared;
}

function fieldByKey(db: Document, copyKey: string): HTMLElement {
  const node = [...db.querySelectorAll<HTMLElement>("[data-content-field-id]")]
    .find((candidate) => candidate.dataset.contentFieldId === copyKey);
  assert.ok(node, `field ${copyKey} rendered`);
  return node;
}

function groupCard(groupId: string): HTMLButtonElement {
  const node = [...document.querySelectorAll<HTMLButtonElement>("[data-group-card]")]
    .find((candidate) => candidate.dataset.groupCard === groupId);
  assert.ok(node, `group card ${groupId} rendered`);
  return node;
}

test("empty and populated overrides trace database -> API -> adapter -> component -> write -> database -> reload", async () => {
  const env = await sharedEnvironment();
  const { screen, within, fireEvent, waitFor, act, cleanup } = env.testing;
  const db = makeDb();
  const api = createApi(db);
  try {
    env.testing.render(env.React.createElement(env.WordsmithPanel, { api }));
    await screen.findByText("Feature Headline 1", {}, { timeout: 15_000 });

    // Empty overrides still render the three Feature Section subgroup cards.
    const featureCards = [...document.querySelectorAll<HTMLElement>('[data-group-id="feature-section"] article[data-subgroup]')];
    assert.deepEqual(featureCards.map((card) => card.dataset.subgroup), ["Feature 1", "Feature 2", "Feature 3"]);
    for (const card of featureCards) {
      assert.deepEqual(
        [...card.querySelectorAll<HTMLElement>("[data-slot-placement]")].map((node) => node.dataset.slotPlacement),
        ["headline", "body", "icon"],
      );
    }
    const headlineField = fieldByKey(document, "feature_section.headline_1");
    await waitFor(() => {
      assert.equal(
        (within(headlineField).getByRole("button", { name: "Save tenant" }) as HTMLButtonElement).disabled,
        false,
      );
    }, { timeout: 15_000 });
    assert.ok(headlineField.textContent?.includes("Disappear for a While"));
    assert.ok(headlineField.textContent?.includes("System default"));
    assert.equal(within(headlineField).getByLabelText("Feature Headline 1 tenant override").value, "");

    // Tenant write -> database -> reload -> component effective value.
    fireEvent.change(within(headlineField).getByLabelText("Feature Headline 1 tenant override"), {
      target: { value: "Verified headline" },
    });
    assert.equal(
      (within(headlineField).getByLabelText("Feature Headline 1 tenant override") as HTMLTextAreaElement).value,
      "Verified headline",
    );
    await act(async () => {
      fireEvent.click(within(headlineField).getByRole("button", { name: "Save tenant" }));
    });
    await waitFor(() => {
      const stored = db.prepare("SELECT custom_text FROM app_copy WHERE tenant_id=? AND copy_key=?")
        .get(TENANT, "feature_section.headline_1") as any;
      assert.equal(stored?.custom_text, "Verified headline");
      const field = fieldByKey(document, "feature_section.headline_1");
      assert.ok(field.textContent?.includes("Verified headline"));
      assert.ok(field.textContent?.includes("Tenant override"));
    }, { timeout: 15_000 });

    // Select a property so the property override layer becomes editable.
    fireEvent.change(screen.getByLabelText("Property"), { target: { value: CATS } });
    await screen.findAllByText(/Property override · Catskills/, {}, { timeout: 15_000 });

    const bodyField = fieldByKey(document, "feature_section.paragraph_1");
    await waitFor(() => {
      assert.equal((within(bodyField).getByRole("button", { name: "Save property" }) as HTMLButtonElement).disabled, false);
    }, { timeout: 15_000 });
    fireEvent.change(within(bodyField).getByLabelText("Feature Paragraph 1 property override"), {
      target: { value: "Verified property body" },
    });
    await act(async () => {
      fireEvent.click(within(bodyField).getByRole("button", { name: "Save property" }));
    });
    await waitFor(() => {
      const stored = db.prepare(
        `SELECT o.custom_text FROM app_copy_locations o
           JOIN app_copy a ON a.tenant_id = o.tenant_id AND a.id = o.copy_id
          WHERE o.tenant_id = ? AND o.location_id = ? AND a.copy_key = ?`,
      ).get(TENANT, CATS, "feature_section.paragraph_1") as any;
      assert.equal(stored?.custom_text, "Verified property body");
      const field = fieldByKey(document, "feature_section.paragraph_1");
      assert.ok(field.textContent?.includes("Verified property body"));
      assert.ok(field.textContent?.includes("Property override"));
    }, { timeout: 15_000 });

    // Inheritance: clearing tenant falls back to system; clearing property removes the row.
    const currentHeadline = fieldByKey(document, "feature_section.headline_1");
    await waitFor(() => {
      assert.equal((within(currentHeadline).getByRole("button", { name: "Clear tenant" }) as HTMLButtonElement).disabled, false);
    }, { timeout: 15_000 });
    await act(async () => {
      fireEvent.click(within(currentHeadline).getByRole("button", { name: "Clear tenant" }));
    });
    await waitFor(() => {
      const stored = db.prepare("SELECT custom_text FROM app_copy WHERE tenant_id=? AND copy_key=?")
        .get(TENANT, "feature_section.headline_1") as any;
      assert.ok(stored, "parent identity row is preserved");
      assert.equal(stored.custom_text, null);
      const field = fieldByKey(document, "feature_section.headline_1");
      assert.ok(field.textContent?.includes("Disappear for a While"));
      assert.ok(field.textContent?.includes("System default"));
    }, { timeout: 15_000 });

    const currentBody = fieldByKey(document, "feature_section.paragraph_1");
    await waitFor(() => {
      assert.equal((within(currentBody).getByRole("button", { name: "Clear property" }) as HTMLButtonElement).disabled, false);
    }, { timeout: 15_000 });
    await act(async () => {
      fireEvent.click(within(currentBody).getByRole("button", { name: "Clear property" }));
    });
    await waitFor(() => {
      const stored = db.prepare(
        `SELECT o.custom_text FROM app_copy_locations o
           JOIN app_copy a ON a.tenant_id = o.tenant_id AND a.id = o.copy_id
          WHERE o.tenant_id = ? AND o.location_id = ? AND a.copy_key = ?`,
      ).get(TENANT, CATS, "feature_section.paragraph_1");
      assert.equal(stored, undefined);
      const field = fieldByKey(document, "feature_section.paragraph_1");
      assert.ok(field.textContent?.includes("Trade pavement for mountain air"));
      assert.ok(field.textContent?.includes("System default"));
    }, { timeout: 15_000 });

    // Character limits are enforced by the real Worker handler and persisted after reload.
    const policyKey = "policy_language.refundable_language";
    fireEvent.click(groupCard("policy-language"));
    await screen.findByText("Refundable Language", {}, { timeout: 15_000 });
    assert.equal((document.querySelector("[data-group-id]:not([hidden])") as HTMLElement).dataset.groupId, "policy-language");
    const policyField = fieldByKey(document, policyKey);
    const policyTenant = within(policyField).getByLabelText("Refundable Language tenant override") as HTMLInputElement;
    assert.equal(policyTenant.maxLength, 75);
    const accepted = "p".repeat(75);
    await api.put(`/api/admin/app-copy/${policyKey}`, { scope: "tenant", text: accepted });
    await waitFor(() => {
      assert.equal((screen.getByRole("button", { name: "Refresh" }) as HTMLButtonElement).disabled, false);
    }, { timeout: 15_000 });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    });
    await waitFor(() => {
      const field = fieldByKey(document, policyKey);
      const input = within(field).getByLabelText("Refundable Language tenant override") as HTMLInputElement;
      assert.equal(input.value, accepted);
      assert.ok(field.textContent?.includes("75/75"));
      assert.ok(field.textContent?.includes(accepted));
    }, { timeout: 15_000 });
    await assert.rejects(
      api.put(`/api/admin/app-copy/${policyKey}`, { scope: "tenant", text: "p".repeat(76) }),
      /policy_language_too_long/,
    );
    assert.equal(
      (db.prepare("SELECT custom_text FROM app_copy WHERE tenant_id=? AND copy_key=?").get(TENANT, policyKey) as any).custom_text,
      accepted,
    );
    await assert.rejects(
      api.put(`/api/admin/app-copy/${policyKey}`, { scope: "tenant", text: "line\nbreak" }),
      /policy_language_single_line/,
    );

    // Icon persistence: tenant and property icon overrides stored as icon ids.
    fireEvent.click(groupCard("feature-section"));
    await screen.findByText("Feature Icon 1", {}, { timeout: 15_000 });
    const iconField = fieldByKey(document, "feature_section.icon_1");
    await waitFor(() => {
      assert.equal((within(iconField).getByRole("button", { name: "Save tenant" }) as HTMLButtonElement).disabled, false);
    }, { timeout: 15_000 });
    const iconSelect = within(iconField).getByLabelText("Feature Icon 1 tenant icon") as HTMLSelectElement;
    fireEvent.change(iconSelect, { target: { value: "icon-1" } });
    await act(async () => {
      fireEvent.click(within(iconField).getByRole("button", { name: "Save tenant" }));
    });
    await waitFor(() => {
      const stored = db.prepare("SELECT icon_id FROM app_copy WHERE tenant_id=? AND copy_key=?")
        .get(TENANT, "feature_section.icon_1") as any;
      assert.equal(stored?.icon_id, "icon-1");
      const field = fieldByKey(document, "feature_section.icon_1");
      assert.ok(field.textContent?.includes("/api/icons/icon-1.svg?location=catskills"));
      assert.ok(field.textContent?.includes("Tenant override"));
    }, { timeout: 15_000 });

    const currentIconField = fieldByKey(document, "feature_section.icon_1");
    await waitFor(() => {
      assert.equal((within(currentIconField).getByRole("button", { name: "Save property" }) as HTMLButtonElement).disabled, false);
    }, { timeout: 15_000 });
    const propertyIconSelect = within(currentIconField).getByLabelText("Feature Icon 1 property icon") as HTMLSelectElement;
    fireEvent.change(propertyIconSelect, { target: { value: "icon-1" } });
    await act(async () => {
      fireEvent.click(within(currentIconField).getByRole("button", { name: "Save property" }));
    });
    await waitFor(() => {
      const stored = db.prepare(
        `SELECT o.icon_id FROM app_copy_locations o
           JOIN app_copy a ON a.tenant_id = o.tenant_id AND a.id = o.copy_id
          WHERE o.tenant_id = ? AND o.location_id = ? AND a.copy_key = ?`,
      ).get(TENANT, CATS, "feature_section.icon_1") as any;
      assert.equal(stored?.icon_id, "icon-1");
      const field = fieldByKey(document, "feature_section.icon_1");
      assert.ok(field.textContent?.includes("Property override"));
    }, { timeout: 15_000 });

    // Guest/published readback reflects the same persisted property icon/text values.
    const guestResponse = await guestAppCopy({
      request: new Request(`https://example.test/api/content/app-copy?location=${CATS}`),
      env: { DB: d1(db), TENANT_ID: TENANT } as any,
    });
    const guestList = await guestResponse.json() as any;
    assert.equal(
      guestList.items.find((entry: any) => entry.copyKey === "feature_section.icon_1").iconPath,
      `/api/icons/icon-1.svg?location=${CATS}`,
    );
    assert.equal(
      guestList.items.find((entry: any) => entry.copyKey === policyKey).text,
      accepted,
    );
    const adminResponse = await listAppCopy({
      request: new Request(`https://example.test/api/admin/app-copy?location=${CATS}`),
      env: { DB: d1(db), TENANT_ID: TENANT } as any,
    }, admin);
    const adminList = await adminResponse.json() as any;
    assert.equal(adminList.selectedLocationId, CATS);
    assert.equal(
      adminList.definitions.find((entry: any) => entry.copyKey === "feature_section.icon_1").effectiveIconId,
      "icon-1",
    );
    assert.equal(
      adminList.definitions.find((entry: any) => entry.copyKey === policyKey).effectiveText,
      accepted,
    );
  } finally {
    cleanup();
    db.close();
  }
});

test("a new subgroup and content slot inserted in D1 flow through API, adapter, component, write and reload", async () => {
  const env = await sharedEnvironment();
  const { screen, within, fireEvent, waitFor, act, cleanup } = env.testing;
  const db = makeDb();
  try {
    db.exec(`
      INSERT INTO sys_app_copy
        (copy_key, group_name, portal_name, description, default_text, value_type, default_icon_path,
         is_global, sort_order, group_id, subgroup, subgroup_description, max_characters, content_slot)
      VALUES
        ('custom.arrival.eyebrow', 'Feature Section', 'Arrival Eyebrow', 'New eyebrow tooltip.',
         'Welcome', 'text', NULL, 0, 410, 'feature-section', 'Feature 4', 'New feature card.', 60, 'eyebrow'),
        ('custom.arrival.headline', 'Feature Section', 'Arrival Headline', 'New headline tooltip.',
         'Stay a while', 'text', NULL, 0, 420, 'feature-section', 'Feature 4', 'New feature card.', 60, 'headline');
    `);
    // Also prove a changed slot token on an existing card is honored.
    db.prepare("UPDATE sys_app_copy SET content_slot = 'caption' WHERE copy_key = 'feature_section.paragraph_3'").run();

    const api = createApi(db);
    env.testing.render(env.React.createElement(env.WordsmithPanel, { api }));
    await screen.findByText("Feature 4", {}, { timeout: 15_000 });
    const cards = [...document.querySelectorAll<HTMLElement>('[data-group-id="feature-section"] article[data-subgroup]')];
    assert.deepEqual(cards.map((card) => card.dataset.subgroup), ["Feature 1", "Feature 2", "Feature 3", "Feature 4"]);
    const newCard = cards.find((card) => card.dataset.subgroup === "Feature 4")!;
    assert.deepEqual(
      [...newCard.querySelectorAll<HTMLElement>("[data-slot-placement]")].map((node) => node.dataset.slotPlacement),
      ["eyebrow", "headline"],
    );
    const feature3 = cards.find((card) => card.dataset.subgroup === "Feature 3")!;
    assert.deepEqual(
      [...feature3.querySelectorAll<HTMLElement>("[data-slot-placement]")].map((node) => node.dataset.slotPlacement),
      ["headline", "caption", "icon"],
    );
    assert.ok(feature3.querySelector('[data-slot-placement="caption"] [data-content-field-id="feature_section.paragraph_3"]'));

    const eyebrow = fieldByKey(document, "custom.arrival.eyebrow");
    await waitFor(() => {
      assert.equal(
        (within(eyebrow).getByRole("button", { name: "Save tenant" }) as HTMLButtonElement).disabled,
        false,
      );
    }, { timeout: 15_000 });
    assert.equal(within(eyebrow).getByText("Arrival Eyebrow").getAttribute("title"), "New eyebrow tooltip.");
    assert.equal((within(eyebrow).getByLabelText("Arrival Eyebrow tenant override") as HTMLInputElement).placeholder, "Welcome");
    fireEvent.change(within(eyebrow).getByLabelText("Arrival Eyebrow tenant override"), {
      target: { value: "Fresh slot value" },
    });
    assert.equal(
      (within(eyebrow).getByLabelText("Arrival Eyebrow tenant override") as HTMLInputElement).value,
      "Fresh slot value",
    );
    await act(async () => {
      fireEvent.click(within(eyebrow).getByRole("button", { name: "Save tenant" }));
    });
    await waitFor(() => {
      const stored = db.prepare("SELECT custom_text FROM app_copy WHERE tenant_id=? AND copy_key=?")
        .get(TENANT, "custom.arrival.eyebrow") as any;
      assert.equal(stored?.custom_text, "Fresh slot value");
      const field = fieldByKey(document, "custom.arrival.eyebrow");
      assert.ok(field.textContent?.includes("Fresh slot value"));
      assert.ok(field.textContent?.includes("Tenant override"));
    }, { timeout: 15_000 });
  } finally {
    cleanup();
    db.close();
  }
});
