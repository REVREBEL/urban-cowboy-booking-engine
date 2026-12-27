import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { editorialMediaWriteThrough } from "../worker/editorial-media.ts";
import { locationFeatureSectionWriteThrough } from "../worker/location-features.ts";
import { publishLocationBundle } from "../worker/content-editor.ts";
import { createDraftSchema } from "../src/types/editor-contracts.ts";
import { buildingsRead, locationsRead } from "../worker/guest-content.ts";

const locationsOnRequestGet = (env: unknown, request = new Request("https://example.test/api/content/locations")) =>
  locationsRead({ request, env: env as any });
const buildingsOnRequestGet = (env: unknown, request = new Request("https://example.test/api/content/buildings")) =>
  buildingsRead({ request, env: env as any });

const manifest = JSON.parse(readFileSync(new URL("../migrations/manifest.json", import.meta.url), "utf8")) as {
  migrations: Array<{ file: string }>;
};

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const migration of manifest.migrations) {
    const sql = readFileSync(new URL("../migrations/" + migration.file, import.meta.url), "utf8");
    if (/^-- d1-migration: transaction-required$/m.test(sql)) {
      db.exec("BEGIN IMMEDIATE");
      try { db.exec(sql); db.exec("COMMIT"); }
      catch (error) { db.exec("ROLLBACK"); throw error; }
    } else db.exec(sql);
  }
  db.exec([
    "INSERT INTO tenants (id, slug, name) VALUES ('cow150-test', 'cow150-test', 'COW-150 Test')",
    "INSERT INTO locations (id, tenant_id, slug, name) VALUES ('location-a', 'cow150-test', 'location-a', 'Location A'), ('location-b', 'cow150-test', 'location-b', 'Location B')",
    "UPDATE locations SET mews_hotel_id='hotel-a' WHERE id='location-a'",
    "INSERT INTO buildings (id, tenant_id, location_id, name, slug) VALUES ('building-a', 'cow150-test', 'location-a', 'Building A', 'building-a'), ('building-b', 'cow150-test', 'location-b', 'Building B', 'building-b')",
    "INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES ('location-item', 'cow150-test', 'location-a', 'location_profile', 'location-a', 'draft'), ('building-item', 'cow150-test', 'location-a', 'building_content', 'building-a', 'draft'), ('null-scope-item', 'cow150-test', NULL, 'location_profile', 'null-scope', 'draft'), ('other-scope-item', 'cow150-test', 'location-b', 'building_content', 'other-scope', 'draft'), ('mismatch-kind-item', 'cow150-test', 'location-a', 'building_content', 'mismatch-kind', 'draft'), ('unlinked-location-item', 'cow150-test', 'location-a', 'location_profile', 'unlinked-location', 'draft')",
    "INSERT INTO media_assets (id, tenant_id, location_id, kind, original_filename, squarespace_url) VALUES ('asset-global', 'cow150-test', NULL, 'image', 'global.jpg', 'https://cdn.example/global.jpg'), ('asset-a', 'cow150-test', 'location-a', 'image', 'a.jpg', 'https://cdn.example/a.jpg'), ('asset-b', 'cow150-test', 'location-b', 'image', 'b.jpg', 'https://cdn.example/b.jpg'), ('asset-video', 'cow150-test', NULL, 'video', 'video.mp4', 'https://cdn.example/video.mp4')",
    "INSERT INTO media_assets_metadata (media_asset_id, tenant_id, status) VALUES ('asset-global', 'cow150-test', 'active'), ('asset-a', 'cow150-test', 'active'), ('asset-b', 'cow150-test', 'active'), ('asset-video', 'cow150-test', 'active')",
  ].join(";"));
  return db;
}

function insertLink(
  db: DatabaseSync,
  itemId: string,
  kind: string,
  ownerColumn: "location_id" | "building_id",
  ownerId: string,
) {
  db.prepare(
    "INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, " + ownerColumn + ") VALUES ('cow150-test', ?, ?, ?)",
  ).run(itemId, kind, ownerId);
}

function d1(db: DatabaseSync, beforeBatch?: () => void): D1Database {
  return {
    prepare(sql: string) {
      let values: unknown[] = [];
      return {
        get sql() { return sql; },
        get params() { return values; },
        bind(...next: unknown[]) { values = next; return this; },
        async all() { return { results: db.prepare(sql).all(...values), success: true }; },
        async first() { return db.prepare(sql).get(...values) ?? null; },
        async run() { db.prepare(sql).run(...values); return { success: true }; },
      } as unknown as D1PreparedStatement;
    },
    async batch(statements: D1PreparedStatement[]) {
      beforeBatch?.();
      db.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map((statement, index) => {
          const prepared = statement as unknown as { sql: string; params: unknown[] };
          try { db.prepare(prepared.sql).run(...prepared.params); }
          catch (error) { throw new Error(`batch statement ${index}: ${prepared.sql} :: ${JSON.stringify(prepared.params)} :: ${String(error)}`); }
          return { success: true, meta: { changes: Number(db.prepare("SELECT changes() AS n").get()?.n ?? 0) } };
        });
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  } as unknown as D1Database;
}

function setFeatureSectionSetting(db: DatabaseSync, value: boolean) {
  db.prepare(
    "INSERT INTO app_settings (id, tenant_id, setting_key, portal_name, value_type, default_value, value, enabled, is_global) VALUES ('feature-section-setting', 'cow150-test', 'booking.enable_feature_section', 'Enable Feature Section', 'boolean', 'false', ?, 1, 1)",
  ).run(JSON.stringify(value));
}

function clearWordsmithFeatureText(db: DatabaseSync, slots: readonly number[] = [1, 2, 3]) {
  for (const slot of slots) {
    db.prepare("UPDATE sys_app_copy SET default_text = '' WHERE copy_key IN (?1, ?2)")
      .run(`feature_section.headline_${slot}`, `feature_section.paragraph_${slot}`);
  }
}

test("COW-150 editorial kind must use its matching owner column", () => {
  const db = makeDb();
  try {
    insertLink(db, "location-item", "location_profile", "location_id", "location-a");
    insertLink(db, "building-item", "building_content", "building_id", "building-a");
    assert.throws(
      () => insertLink(db, "location-item", "location_profile", "building_id", "building-a"),
      /editorial_kind_owner_mismatch/,
    );
    assert.throws(
      () => insertLink(db, "building-item", "building_content", "location_id", "location-a"),
      /editorial_kind_owner_mismatch/,
    );
    // makeDb applies the complete migration manifest, including 0015's
    // kind-parity trigger; that guard is the observed failure for this row.
    assert.throws(
      () => insertLink(db, "mismatch-kind-item", "location_profile", "location_id", "location-a"),
      /editorial_kind_item_mismatch/,
    );
    assert.throws(
      () => db.prepare("INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES ('ownerless-published', 'cow150-test', 'location-a', 'location_profile', 'ownerless-published', 'published')").run(),
      /editorial_owner_required/,
    );
    db.prepare("UPDATE content_items SET status = 'published' WHERE id = 'location-item'").run();
    assert.throws(
      () => db.prepare("DELETE FROM editorial_entity_links WHERE content_item_id = 'location-item'").run(),
      /editorial_owner_required/,
    );
    db.prepare("INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES ('kind-only-owner', 'cow150-test', 'location-a', 'amenity_content', 'kind-only-owner', 'draft')").run();
    assert.throws(
      () => db.prepare("UPDATE content_items SET kind = 'location_profile', status = 'published' WHERE id = 'kind-only-owner'").run(),
      /editorial_owner_required/,
    );
    assert.throws(
      () => db.prepare("UPDATE editorial_entity_links SET kind = 'amenity_content' WHERE content_item_id = 'location-item'").run(),
      /editorial_kind_item_mismatch/,
    );
    assert.throws(
      () => db.prepare("UPDATE content_items SET status = 'published' WHERE id = 'unlinked-location-item'").run(),
      /editorial_owner_required/,
    );
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM editorial_entity_links").get().n, 2);
  } finally { db.close(); }
});

test("COW-150 editorial links require exact non-null property equality on insert and update", () => {
  const db = makeDb();
  try {
    assert.throws(
      () => insertLink(db, "null-scope-item", "location_profile", "location_id", "location-a"),
      /location_profile_scope_mismatch/,
    );
    assert.throws(
      () => insertLink(db, "other-scope-item", "building_content", "building_id", "building-a"),
      /building_content_scope_mismatch/,
    );
    insertLink(db, "location-item", "location_profile", "location_id", "location-a");
    insertLink(db, "building-item", "building_content", "building_id", "building-a");
    assert.throws(
      () => db.prepare("UPDATE content_items SET kind = 'building_content' WHERE id = 'location-item'").run(),
      /editorial_kind_item_mismatch/,
    );
    assert.throws(
      () => db.prepare("UPDATE content_items SET location_id = NULL WHERE id = 'location-item'").run(),
      /location_profile_scope_mismatch/,
    );
    assert.throws(
      () => db.prepare("UPDATE content_items SET location_id = 'location-b' WHERE id = 'building-item'").run(),
      /building_content_scope_mismatch/,
    );
    assert.throws(
      () => db.prepare("UPDATE buildings SET location_id = 'location-b' WHERE id = 'building-a'").run(),
      /building_content_scope_mismatch/,
    );
    assert.throws(
      () => db.prepare("UPDATE buildings SET tenant_id = 'other-tenant' WHERE id = 'building-a'").run(),
      /building_content_scope_mismatch/,
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { db.close(); }
});

test("location/building media placements enforce tenant, image kind and exact property scope", () => {
  const db = makeDb();
  try {
    const insert = db.prepare(
      "INSERT INTO media_placements (id, tenant_id, media_asset_id, target_table, target_id, placement_type, display_order) VALUES (?, 'cow150-test', ?, ?, ?, ?, 0)",
    );
    insert.run("valid-location-global", "asset-global", "locations", "location-a", "hero");
    insert.run("valid-location-scoped", "asset-a", "locations", "location-a", "icon");
    insert.run("valid-building-scoped", "asset-a", "buildings", "building-a", "gallery");
    assert.throws(
      () => insert.run("cross-location", "asset-b", "locations", "location-a", "hero"),
      /media_placement_scope_mismatch/,
    );
    assert.throws(
      () => insert.run("cross-building", "asset-b", "buildings", "building-a", "hero"),
      /media_placement_scope_mismatch/,
    );
    assert.throws(
      () => insert.run("wrong-kind", "asset-video", "locations", "location-a", "hero"),
      /media_placement_scope_mismatch/,
    );
    db.prepare("UPDATE media_assets_metadata SET status = 'retired' WHERE media_asset_id = 'asset-global'").run();
    assert.throws(
      () => insert.run("retired-asset", "asset-global", "locations", "location-a", "icon"),
      /media_asset_retired/,
    );
    db.prepare("UPDATE media_assets_metadata SET status = 'active' WHERE media_asset_id = 'asset-global'").run();
    assert.throws(
      () => insert.run("missing-target", "asset-global", "locations", "missing-location", "hero"),
      /media_placement_scope_mismatch/,
    );
    assert.throws(
      () => db.prepare("UPDATE media_assets SET location_id = 'location-b' WHERE id = 'asset-a'").run(),
      /media_placement_scope_mismatch/,
    );
    assert.throws(
      () => db.prepare("UPDATE buildings SET location_id = 'location-b' WHERE id = 'building-a'").run(),
      /building_content_scope_mismatch|media_placement_scope_mismatch/,
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { db.close(); }
});

test("editorial media write-through replaces placements and records media revisions atomically", async () => {
  const db = makeDb();
  try {
    const api = d1(db);
    db.prepare(
      "INSERT INTO media_placements (id, tenant_id, media_asset_id, target_table, target_id, placement_type, display_order) VALUES ('old-location-hero', 'cow150-test', 'asset-global', 'locations', 'location-a', 'hero', 0)",
    ).run();
    const result = await editorialMediaWriteThrough(api, "cow150-test", "locations", "location-a", "location-a", [
      { mediaAssetId: "asset-a", placementType: "hero", displayOrder: 0, altTextOverride: "Front of lodge", captionOverride: "The lodge in winter" },
      { mediaAssetId: "asset-global", placementType: "icon", displayOrder: 0 },
    ]);
    assert.ok("statements" in result);
    for (const statement of result.statements) await statement.run();
    const rows = db.prepare(
      "SELECT media_asset_id, placement_type, display_order FROM media_placements WHERE target_table='locations' AND target_id='location-a' ORDER BY placement_type",
    ).all();
    assert.deepEqual(rows.map((row: any) => ({ ...row })), [
      { media_asset_id: "asset-a", placement_type: "hero", display_order: 0 },
      { media_asset_id: "asset-global", placement_type: "icon", display_order: 0 },
    ]);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM media_revisions WHERE action='set_placement'").get().n, 2);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM media_revisions WHERE action='remove_placement'").get().n, 1);
    const removal = db.prepare("SELECT metadata_json FROM media_revisions WHERE action='remove_placement'").get() as { metadata_json: string };
    assert.equal(JSON.parse(removal.metadata_json).placementId, "old-location-hero");
    const rejected = await editorialMediaWriteThrough(api, "cow150-test", "locations", "location-a", "location-a", [
      { mediaAssetId: "asset-b", placementType: "hero", displayOrder: 0 },
    ]);
    assert.deepEqual(rejected, { error: "media_asset_property_mismatch", status: 403 });
    const invalidIconOrder = await editorialMediaWriteThrough(api, "cow150-test", "locations", "location-a", "location-a", [
      { mediaAssetId: "asset-global", placementType: "icon", displayOrder: 5 },
    ]);
    assert.deepEqual(invalidIconOrder, { error: "invalid_media_display_order", status: 400 });
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM media_placements WHERE target_table='locations' AND target_id='location-a'").get().n, 2);
  } finally { db.close(); }
});

test("COW-150 location feature drafts require property scope and no entity owner", () => {
  const valid = createDraftSchema.safeParse({
    kind: "location_feature",
    slug: "feature-1",
    locationId: "location-a",
    groupName: "Locations",
    portalName: "Feature 1",
    payload: { headline: "Creekside", paragraph: "A property-specific story.", displayOrder: 1 },
  });
  assert.equal(valid.success, true);
  assert.equal(createDraftSchema.safeParse({
    kind: "location_feature",
    slug: "feature-1",
    payload: { headline: "Creekside", paragraph: "A property-specific story.", displayOrder: 1 },
  }).success, false);
  assert.equal(createDraftSchema.safeParse({
    kind: "location_feature",
    slug: "feature-1",
    locationId: "location-a",
    entityLink: { locationId: "location-a" },
    payload: { headline: "Creekside", paragraph: "A property-specific story.", displayOrder: 1 },
  }).success, false);
});

test("COW-150 feature content is guest-visible only through its property site-settings section", async () => {
  const db = makeDb();
  try {
    setFeatureSectionSetting(db, true);
    clearWordsmithFeatureText(db);
    db.exec([
      "INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES ('settings-a', 'cow150-test', 'location-a', 'site_settings', 'site-settings', 'published')",
      "INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES ('feature-linked', 'cow150-test', 'location-a', 'location_feature', 'feature-1', 'published'), ('feature-linked-2', 'cow150-test', 'location-a', 'location_feature', 'feature-2', 'published'), ('feature-linked-3', 'cow150-test', 'location-a', 'location_feature', 'feature-3', 'published'), ('feature-unlinked', 'cow150-test', 'location-a', 'location_feature', 'feature-4', 'published')",
      "INSERT INTO content_sections (tenant_id, location_id, id, slug, name, settings_content_id, setting_key, settings_kind) VALUES ('cow150-test', 'location-a', 'location-feature', 'location-feature', 'Location Features', 'settings-a', 'enableFeatureSection', 'site_settings')",
      "INSERT INTO content_section_items (tenant_id, location_id, section_id, content_item_id, content_kind) VALUES ('cow150-test', 'location-a', 'location-feature', 'feature-linked', 'location_feature'), ('cow150-test', 'location-a', 'location-feature', 'feature-linked-2', 'location_feature'), ('cow150-test', 'location-a', 'location-feature', 'feature-linked-3', 'location_feature')",
    ].join(";"));
    const visible = db.prepare(
      "SELECT csi.content_item_id FROM content_sections cs JOIN content_section_items csi ON csi.tenant_id=cs.tenant_id AND csi.location_id=cs.location_id AND csi.section_id=cs.id WHERE cs.tenant_id='cow150-test' AND cs.location_id='location-a' AND cs.settings_content_id='settings-a' AND cs.settings_kind='site_settings'",
    ).all() as Array<{ content_item_id: string }>;
    assert.deepEqual(visible.map((row) => row.content_item_id), ["feature-linked", "feature-linked-2", "feature-linked-3"]);

    // Exercise the actual guest endpoint as well as the membership query. This
    // catches regressions where the handler stops applying COPY-03 filtering.
    db.exec("INSERT INTO location_publications (tenant_id, location_id, status, state_source) VALUES ('cow150-test', 'location-a', 'published', 'editor')");
    db.exec("INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at) VALUES ('settings-a-r1', 'settings-a', 1, '{\"enableFeatureSection\":false,\"productionLayout\":\"card\",\"demoLayout\":\"card\",\"enableDemoEngine\":false,\"enableEventDatesQuickSelection\":false,\"multiRoomLayout\":\"list\"}', datetime('now')), ('feature-linked-r1', 'feature-linked', 1, '{\"headline\":\"Linked feature 1\",\"paragraph\":\"Visible\",\"displayOrder\":1}', datetime('now')), ('feature-linked-2-r1', 'feature-linked-2', 1, '{\"headline\":\"Linked feature 2\",\"paragraph\":\"Visible\",\"displayOrder\":2}', datetime('now')), ('feature-linked-3-r1', 'feature-linked-3', 1, '{\"headline\":\"Linked feature 3\",\"paragraph\":\"Visible\",\"displayOrder\":3}', datetime('now')), ('feature-unlinked-r1', 'feature-unlinked', 1, '{\"headline\":\"Unlinked feature\",\"paragraph\":\"Hidden\",\"displayOrder\":4}', datetime('now'))");
    db.exec("UPDATE content_items SET current_revision_id = 'settings-a-r1' WHERE id = 'settings-a'; UPDATE content_items SET current_revision_id = 'feature-linked-r1' WHERE id = 'feature-linked'; UPDATE content_items SET current_revision_id = 'feature-linked-2-r1' WHERE id = 'feature-linked-2'; UPDATE content_items SET current_revision_id = 'feature-linked-3-r1' WHERE id = 'feature-linked-3'; UPDATE content_items SET current_revision_id = 'feature-unlinked-r1' WHERE id = 'feature-unlinked'");
    const guestResponse = await locationsOnRequestGet({
      DB: d1(db), TENANT_ID: "cow150-test", MEWS_HOTEL_ID: "hotel-a", MEWS_CONFIG_ID: "config-a",
    });
    assert.equal(guestResponse.status, 200);
    const guestBody = await guestResponse.json() as { locations?: Record<string, { features?: Array<{ headline: string }> }> };
    const guestFeatures = guestBody.locations?.hotel?.features ?? [];
    assert.deepEqual(guestFeatures.map((feature) => feature.headline), ["Linked feature 1", "Linked feature 2", "Linked feature 3"]);
  } finally { db.close(); }
});

test("location guest projection keeps each icon attached to its declared feature slot", async () => {
  const db = makeDb();
  try {
    setFeatureSectionSetting(db, true);
    // Slots 1 and 3 come from legacy editorial items, while the Wordsmith
    // system default supplies slot 2. The orphan icon placement at slot 2 must
    // neither fabricate a feature nor replace the resolved Wordsmith icon.
    clearWordsmithFeatureText(db, [1, 3]);
    db.exec([
      "INSERT INTO location_publications (tenant_id, location_id, status, state_source) VALUES ('cow150-test', 'location-a', 'published', 'editor')",
      "INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status, current_revision_id) VALUES ('settings-a', 'cow150-test', 'location-a', 'site_settings', 'site-settings', 'published', 'settings-rev-1')",
      "INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at) VALUES ('settings-rev-1', 'settings-a', 1, '{\"productionLayout\":\"card\",\"demoLayout\":\"card\",\"enableDemoEngine\":false,\"enableEventDatesQuickSelection\":false,\"enableFeatureSection\":false,\"multiRoomLayout\":\"list\"}', datetime('now'))",
      "INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status, current_revision_id) VALUES ('feature-a1', 'cow150-test', 'location-a', 'location_feature', 'feature-1', 'published', 'feature-rev-1'), ('feature-a2', 'cow150-test', 'location-a', 'location_feature', 'feature-2', 'published', 'feature-rev-2'), ('feature-a3', 'cow150-test', 'location-a', 'location_feature', 'feature-3', 'published', 'feature-rev-3')",
      "INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at) VALUES ('feature-rev-1', 'feature-a1', 1, '{\"headline\":\"First story\",\"paragraph\":\"First copy\",\"displayOrder\":1}', datetime('now')), ('feature-rev-2', 'feature-a2', 1, '{\"headline\":\"Unlinked story must stay hidden\",\"paragraph\":\"Not a section member\",\"displayOrder\":2}', datetime('now')), ('feature-rev-3', 'feature-a3', 1, '{\"headline\":\"Third story\",\"paragraph\":\"Third copy\",\"displayOrder\":3}', datetime('now'))",
      "INSERT INTO content_sections (tenant_id, location_id, id, slug, name, settings_content_id, setting_key, settings_kind) VALUES ('cow150-test', 'location-a', 'location-feature', 'location-feature', 'Location Features', 'settings-a', 'enableFeatureSection', 'site_settings')",
      "INSERT INTO content_section_items (tenant_id, location_id, section_id, content_item_id, content_kind) VALUES ('cow150-test', 'location-a', 'location-feature', 'feature-a1', 'location_feature'), ('cow150-test', 'location-a', 'location-feature', 'feature-a3', 'location_feature')",
      "INSERT INTO media_assets (id, tenant_id, location_id, kind, original_filename, squarespace_url) VALUES ('asset-icon-orphan', 'cow150-test', 'location-a', 'image', 'orphan-icon.jpg', 'https://cdn.example/orphan.jpg')",
      "INSERT INTO media_assets_metadata (media_asset_id, tenant_id, status) VALUES ('asset-icon-orphan', 'cow150-test', 'active')",
      "INSERT INTO media_placements (id, tenant_id, media_asset_id, target_table, target_id, placement_type, display_order) VALUES ('icon-slot-1', 'cow150-test', 'asset-global', 'locations', 'location-a', 'icon', 0), ('icon-slot-orphan', 'cow150-test', 'asset-icon-orphan', 'locations', 'location-a', 'icon', 1), ('icon-slot-3', 'cow150-test', 'asset-a', 'locations', 'location-a', 'icon', 2), ('hero-location', 'cow150-test', 'asset-global', 'locations', 'location-a', 'hero', 0)",
    ].join(";"));
    const response = await locationsOnRequestGet({
        DB: d1(db),
        TENANT_ID: "cow150-test",
        MEWS_HOTEL_ID: "hotel-a",
        MEWS_CONFIG_ID: "config-a",
    });
    assert.equal(response.status, 200);
    const body = await response.json() as {
      locations: Record<string, {
        heroImageUrl: string | null;
        featureSectionEnabled: boolean;
        features: Array<{ headline: string; paragraph: string; iconUrl: string | null }>;
      }>;
    };
    const location = body.locations.hotel;
    assert.equal(location.heroImageUrl, "https://cdn.example/global.jpg");
    assert.equal(location.featureSectionEnabled, true);
    assert.deepEqual(location.features, [
      { iconUrl: "https://cdn.example/global.jpg", headline: "First story", paragraph: "First copy" },
      { iconUrl: "/assets/icons/icons-simple/estonian_sauna.svg", headline: "Soak It All In", paragraph: "Sauna, outdoor hangs, long baths and plenty of ways to slow the whole operation down." },
      { iconUrl: "https://cdn.example/a.jpg", headline: "Third story", paragraph: "Third copy" },
    ]);
  } finally {
    db.close();
  }
});

test("enabled location feature section fails closed when linked copy is incomplete", async () => {
  const db = makeDb();
  try {
    setFeatureSectionSetting(db, true);
    clearWordsmithFeatureText(db);
    db.exec([
      "INSERT INTO location_publications (tenant_id, location_id, status, state_source) VALUES ('cow150-test', 'location-a', 'published', 'editor')",
      "INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status, current_revision_id) VALUES ('settings-a', 'cow150-test', 'location-a', 'site_settings', 'site-settings', 'published', 'settings-rev-1'), ('feature-incomplete', 'cow150-test', 'location-a', 'location_feature', 'feature-1', 'published', 'feature-incomplete-rev')",
      "INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at) VALUES ('settings-rev-1', 'settings-a', 1, '{\"productionLayout\":\"card\",\"demoLayout\":\"card\",\"enableDemoEngine\":false,\"enableEventDatesQuickSelection\":false,\"enableFeatureSection\":false,\"multiRoomLayout\":\"list\"}', datetime('now')), ('feature-incomplete-rev', 'feature-incomplete', 1, '{\"headline\":\"Headline is present\",\"paragraph\":\"\",\"displayOrder\":1}', datetime('now'))",
      "INSERT INTO content_sections (tenant_id, location_id, id, slug, name, settings_content_id, setting_key, settings_kind) VALUES ('cow150-test', 'location-a', 'location-feature', 'location-feature', 'Location Features', 'settings-a', 'enableFeatureSection', 'site_settings')",
      "INSERT INTO content_section_items (tenant_id, location_id, section_id, content_item_id, content_kind) VALUES ('cow150-test', 'location-a', 'location-feature', 'feature-incomplete', 'location_feature')",
    ].join(";"));
    const response = await locationsOnRequestGet({
      DB: d1(db),
      TENANT_ID: "cow150-test",
      MEWS_HOTEL_ID: "hotel-a",
      MEWS_CONFIG_ID: "config-a",
    });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "d1_content_incomplete" });
  } finally {
    db.close();
  }
});

test("canonical feature section setting gates required slots and ignores legacy content when disabled", async () => {
  const db = makeDb();
  try {
    clearWordsmithFeatureText(db);
    db.exec([
      "INSERT INTO location_publications (tenant_id, location_id, status, state_source) VALUES ('cow150-test', 'location-a', 'published', 'editor')",
      "INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status, current_revision_id) VALUES ('settings-a', 'cow150-test', 'location-a', 'site_settings', 'site-settings', 'published', 'settings-rev-1')",
      "INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at) VALUES ('settings-rev-1', 'settings-a', 1, '{\"productionLayout\":\"card\",\"demoLayout\":\"card\",\"enableDemoEngine\":false,\"enableEventDatesQuickSelection\":false,\"enableFeatureSection\":true,\"multiRoomLayout\":\"list\"}', datetime('now'))",
    ].join(";"));

    // The canonical setting defaults to false; the legacy payload true and
    // missing feature content neither enable the section nor fail the read.
    const disabledResponse = await locationsOnRequestGet({
      DB: d1(db), TENANT_ID: "cow150-test", MEWS_HOTEL_ID: "hotel-a", MEWS_CONFIG_ID: "config-a",
    });
    assert.equal(disabledResponse.status, 200);
    const disabledBody = await disabledResponse.json() as { locations: Record<string, { featureSectionEnabled: boolean; features: unknown[] }> };
    assert.equal(disabledBody.locations.hotel.featureSectionEnabled, false);
    assert.deepEqual(disabledBody.locations.hotel.features, []);

    // Even an incomplete legacy feature is ignored while the canonical setting is off.
    db.exec([
      "INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status, current_revision_id) VALUES ('feature-1', 'cow150-test', 'location-a', 'location_feature', 'feature-1', 'published', 'feature-1-rev')",
      "INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at) VALUES ('feature-1-rev', 'feature-1', 1, '{\"headline\":\"Only headline\",\"paragraph\":\"\",\"displayOrder\":1}', datetime('now'))",
      "INSERT INTO content_sections (tenant_id, location_id, id, slug, name, settings_content_id, setting_key, settings_kind) VALUES ('cow150-test', 'location-a', 'location-feature', 'location-feature', 'Location Features', 'settings-a', 'enableFeatureSection', 'site_settings')",
      "INSERT INTO content_section_items (tenant_id, location_id, section_id, content_item_id, content_kind) VALUES ('cow150-test', 'location-a', 'location-feature', 'feature-1', 'location_feature')",
    ].join(";"));
    const stillDisabledResponse = await locationsOnRequestGet({
      DB: d1(db), TENANT_ID: "cow150-test", MEWS_HOTEL_ID: "hotel-a", MEWS_CONFIG_ID: "config-a",
    });
    assert.equal(stillDisabledResponse.status, 200);
    assert.equal((await stillDisabledResponse.json() as any).locations.hotel.featureSectionEnabled, false);

    setFeatureSectionSetting(db, true);
    const enabledResponse = await locationsOnRequestGet({
      DB: d1(db), TENANT_ID: "cow150-test", MEWS_HOTEL_ID: "hotel-a", MEWS_CONFIG_ID: "config-a",
    });
    assert.equal(enabledResponse.status, 503);
    assert.deepEqual(await enabledResponse.json(), { error: "d1_content_incomplete" });
  } finally {
    db.close();
  }
});

test("enabled feature section requires all three effective slots", async () => {
  const db = makeDb();
  try {
    setFeatureSectionSetting(db, true);
    clearWordsmithFeatureText(db);
    db.exec([
      "INSERT INTO location_publications (tenant_id, location_id, status, state_source) VALUES ('cow150-test', 'location-a', 'published', 'editor')",
      "INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status, current_revision_id) VALUES ('settings-a', 'cow150-test', 'location-a', 'site_settings', 'site-settings', 'published', 'settings-rev-1'), ('feature-1', 'cow150-test', 'location-a', 'location_feature', 'feature-1', 'published', 'feature-rev-1'), ('feature-2', 'cow150-test', 'location-a', 'location_feature', 'feature-2', 'published', 'feature-rev-2'), ('feature-3', 'cow150-test', 'location-a', 'location_feature', 'feature-3', 'published', 'feature-rev-3')",
      "INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at) VALUES ('settings-rev-1', 'settings-a', 1, '{\"productionLayout\":\"card\",\"demoLayout\":\"card\",\"enableDemoEngine\":false,\"enableEventDatesQuickSelection\":false,\"enableFeatureSection\":false,\"multiRoomLayout\":\"list\"}', datetime('now')), ('feature-rev-1', 'feature-1', 1, '{\"headline\":\"One\",\"paragraph\":\"First\",\"displayOrder\":1}', datetime('now')), ('feature-rev-2', 'feature-2', 1, '{\"headline\":\"Two\",\"paragraph\":\"Second\",\"displayOrder\":2}', datetime('now')), ('feature-rev-3', 'feature-3', 1, '{\"headline\":\"Three\",\"paragraph\":\"Third\",\"displayOrder\":3}', datetime('now'))",
      "INSERT INTO content_sections (tenant_id, location_id, id, slug, name, settings_content_id, setting_key, settings_kind) VALUES ('cow150-test', 'location-a', 'location-feature', 'location-feature', 'Location Features', 'settings-a', 'enableFeatureSection', 'site_settings')",
      "INSERT INTO content_section_items (tenant_id, location_id, section_id, content_item_id, content_kind) VALUES ('cow150-test', 'location-a', 'location-feature', 'feature-1', 'location_feature')",
    ].join(";"));
    const env = { DB: d1(db), TENANT_ID: "cow150-test", MEWS_HOTEL_ID: "hotel-a", MEWS_CONFIG_ID: "config-a" };

    const one = await locationsOnRequestGet(env);
    assert.equal(one.status, 503);
    assert.deepEqual(await one.json(), { error: "d1_content_incomplete" });

    db.exec("INSERT INTO content_section_items (tenant_id, location_id, section_id, content_item_id, content_kind) VALUES ('cow150-test', 'location-a', 'location-feature', 'feature-2', 'location_feature')");
    const two = await locationsOnRequestGet(env);
    assert.equal(two.status, 503);
    assert.deepEqual(await two.json(), { error: "d1_content_incomplete" });

    db.exec("INSERT INTO content_section_items (tenant_id, location_id, section_id, content_item_id, content_kind) VALUES ('cow150-test', 'location-a', 'location-feature', 'feature-3', 'location_feature')");
    const three = await locationsOnRequestGet(env);
    assert.equal(three.status, 200);
    const threeBody = await three.json() as { locations: Record<string, { featureSectionEnabled: boolean; features: Array<{ headline: string }> }> };
    assert.equal(threeBody.locations.hotel.featureSectionEnabled, true);
    assert.deepEqual(threeBody.locations.hotel.features.map((feature) => feature.headline), ["One", "Two", "Three"]);
  } finally {
    db.close();
  }
});

test("valid Wordsmith overrides supply enabled feature slots ahead of legacy content", async () => {
  const db = makeDb();
  try {
    setFeatureSectionSetting(db, true);
    clearWordsmithFeatureText(db);
    db.exec([
      "INSERT INTO location_publications (tenant_id, location_id, status, state_source) VALUES ('cow150-test', 'location-a', 'published', 'editor')",
      "INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status, current_revision_id) VALUES ('settings-a', 'cow150-test', 'location-a', 'site_settings', 'site-settings', 'published', 'settings-rev-1'), ('legacy-feature-1', 'cow150-test', 'location-a', 'location_feature', 'feature-1', 'published', 'legacy-feature-rev-1')",
      "INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at) VALUES ('settings-rev-1', 'settings-a', 1, '{\"productionLayout\":\"card\",\"demoLayout\":\"card\",\"enableDemoEngine\":false,\"enableEventDatesQuickSelection\":false,\"enableFeatureSection\":false,\"multiRoomLayout\":\"list\"}', datetime('now')), ('legacy-feature-rev-1', 'legacy-feature-1', 1, '{\"headline\":\"Legacy headline\",\"paragraph\":\"Legacy copy\",\"displayOrder\":1}', datetime('now'))",
      "INSERT INTO content_sections (tenant_id, location_id, id, slug, name, settings_content_id, setting_key, settings_kind) VALUES ('cow150-test', 'location-a', 'location-feature', 'location-feature', 'Location Features', 'settings-a', 'enableFeatureSection', 'site_settings')",
      "INSERT INTO content_section_items (tenant_id, location_id, section_id, content_item_id, content_kind) VALUES ('cow150-test', 'location-a', 'location-feature', 'legacy-feature-1', 'location_feature')",
      "INSERT INTO app_copy (id, tenant_id, copy_key, is_global, value_type, custom_text) VALUES ('copy-h1', 'cow150-test', 'feature_section.headline_1', 0, 'text', 'Tenant Headline 1'), ('copy-p1', 'cow150-test', 'feature_section.paragraph_1', 0, 'text', 'Tenant Paragraph 1'), ('copy-h2', 'cow150-test', 'feature_section.headline_2', 0, 'text', NULL), ('copy-p2', 'cow150-test', 'feature_section.paragraph_2', 0, 'text', NULL), ('copy-h3', 'cow150-test', 'feature_section.headline_3', 0, 'text', NULL), ('copy-p3', 'cow150-test', 'feature_section.paragraph_3', 0, 'text', NULL)",
      "INSERT INTO app_copy_locations (tenant_id, copy_id, location_id, global_flag, value_type, custom_text) VALUES ('cow150-test', 'copy-h2', 'location-a', 0, 'text', 'Property Headline 2'), ('cow150-test', 'copy-p2', 'location-a', 0, 'text', 'Property Paragraph 2'), ('cow150-test', 'copy-h3', 'location-a', 0, 'text', 'Property Headline 3'), ('cow150-test', 'copy-p3', 'location-a', 0, 'text', 'Property Paragraph 3')",
    ].join(";"));
    const response = await locationsOnRequestGet({
      DB: d1(db), TENANT_ID: "cow150-test", MEWS_HOTEL_ID: "hotel-a", MEWS_CONFIG_ID: "config-a",
    });
    assert.equal(response.status, 200);
    const body = await response.json() as { locations: Record<string, { features: Array<{ headline: string; paragraph: string }> }> };
    assert.deepEqual(body.locations.hotel.features, [
      { iconUrl: "/assets/icons/icons-simple/hammock.svg", headline: "Tenant Headline 1", paragraph: "Tenant Paragraph 1" },
      { iconUrl: "/assets/icons/icons-simple/estonian_sauna.svg", headline: "Property Headline 2", paragraph: "Property Paragraph 2" },
      { iconUrl: "/assets/icons/icons-simple/campfire.svg", headline: "Property Headline 3", paragraph: "Property Paragraph 3" },
    ]);
  } finally {
    db.close();
  }
});

test("building guest projection exposes the canonical hero, ordered gallery and icon placements", async () => {
  const db = makeDb();
  try {
    db.exec([
      "UPDATE buildings SET slug='the-lodge', status='published' WHERE id='building-a'",
      "UPDATE buildings SET slug='walden-haus', status='published' WHERE id='building-b'",
      "INSERT INTO media_assets (id, tenant_id, location_id, kind, original_filename, squarespace_url) VALUES ('asset-global-copy', 'cow150-test', NULL, 'image', 'global-copy.jpg', 'https://cdn.example/global.jpg'), ('asset-http', 'cow150-test', NULL, 'image', 'http.jpg', 'http://cdn.example/http.jpg')",
      "INSERT INTO media_assets_metadata (media_asset_id, tenant_id, status) VALUES ('asset-global-copy', 'cow150-test', 'active'), ('asset-http', 'cow150-test', 'active')",
      "INSERT INTO media_placements (id, tenant_id, media_asset_id, target_table, target_id, placement_type, display_order) VALUES ('building-hero', 'cow150-test', 'asset-global', 'buildings', 'building-a', 'hero', 0), ('building-gallery-1', 'cow150-test', 'asset-a', 'buildings', 'building-a', 'gallery', 0), ('building-gallery-2', 'cow150-test', 'asset-global', 'buildings', 'building-a', 'gallery', 1), ('building-gallery-duplicate-url', 'cow150-test', 'asset-global-copy', 'buildings', 'building-a', 'gallery', 2), ('building-icon', 'cow150-test', 'asset-global', 'buildings', 'building-a', 'icon', 0), ('building-http-hero', 'cow150-test', 'asset-http', 'buildings', 'building-b', 'hero', 0)",
    ].join(";"));
    const response = await buildingsOnRequestGet({
        DB: d1(db),
        TENANT_ID: "cow150-test",
        MEWS_HOTEL_ID: "hotel-a",
        MEWS_CONFIG_ID: "config-a",
    });
    assert.equal(response.status, 200);
    const body = await response.json() as {
      buildings: Record<string, {
        heroImageUrl: string | null;
        galleryImages: string[];
        iconUrl: string | null;
      }>;
      buildingGroups: Record<string, Array<{
        heroImageUrl: string | null;
        galleryImages: string[];
        iconUrl: string | null;
      }>>;
    };
    assert.deepEqual(body.buildings.lodge, {
      id: "building-a",
      groupKey: "lodge",
      name: "Building A",
      slug: "the-lodge",
      subheading: null,
      shortDescription: null,
      featureBenefits: null,
      heroImageUrl: "https://cdn.example/global.jpg",
      galleryImages: ["https://cdn.example/a.jpg", "https://cdn.example/global.jpg"],
      iconUrl: "https://cdn.example/global.jpg",
      policy: [],
    });
    assert.deepEqual(body.buildingGroups.lodge, [body.buildings.lodge]);
    assert.deepEqual(body.buildings.walden, {
      id: "building-b",
      groupKey: "walden",
      name: "Building B",
      slug: "walden-haus",
      subheading: null,
      shortDescription: null,
      featureBenefits: null,
      heroImageUrl: null,
      galleryImages: [],
      iconUrl: null,
      policy: [],
    });
  } finally {
    db.close();
  }
});


test("COW-150 empty feature membership does not require a Site Settings item", async () => {
  const db = makeDb();
  try {
    const result = await locationFeatureSectionWriteThrough(
      d1(db), "cow150-test", "location-a", [],
      { all: [["cow150-test", "location-item", null, "location-item-r1", "draft"]] },
    );
    assert.deepEqual(result, { statements: [] });
  } finally { db.close(); }
});


test("COW-150 location bundle publishes parent, feature revisions and membership atomically", async () => {
  const db = makeDb();
  try {
    db.exec([
      "INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES ('settings-bundle', 'cow150-test', 'location-a', 'site_settings', 'site-settings', 'published')",
      "INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at) VALUES ('settings-bundle-r1', 'settings-bundle', 1, '{}', datetime('now'))",
      "UPDATE content_items SET current_revision_id = 'settings-bundle-r1' WHERE id = 'settings-bundle'",
      "INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES ('profile-bundle', 'cow150-test', 'location-a', 'location_profile', 'profile-bundle', 'draft')",
      "INSERT INTO content_revisions (id, content_item_id, revision, payload_json) VALUES ('profile-bundle-r1', 'profile-bundle', 1, '{\"fullName\":\"Updated Location A\",\"website\":null,\"mediaPlacements\":[]}')",
      "INSERT INTO content_item_pointers (tenant_id, content_item_id, working_revision_id) VALUES ('cow150-test', 'profile-bundle', 'profile-bundle-r1')",
      "INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, location_id) VALUES ('cow150-test', 'profile-bundle', 'location_profile', 'location-a')",
      "INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES ('feature-bundle', 'cow150-test', 'location-a', 'location_feature', 'feature-1', 'published')",
      "INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at) VALUES ('feature-bundle-r1', 'feature-bundle', 1, '{\"headline\":\"Old headline\",\"paragraph\":\"Old copy\",\"displayOrder\":1}', datetime('now')), ('feature-bundle-r2', 'feature-bundle', 2, '{\"headline\":\"New headline\",\"paragraph\":\"New copy\",\"displayOrder\":1}', NULL)",
      "UPDATE content_items SET current_revision_id = 'feature-bundle-r1' WHERE id = 'feature-bundle'",
      "INSERT INTO content_item_pointers (tenant_id, content_item_id, working_revision_id) VALUES ('cow150-test', 'feature-bundle', 'feature-bundle-r2')",
      "INSERT INTO content_sections (tenant_id, location_id, id, slug, name, settings_content_id, setting_key, settings_kind) VALUES ('cow150-test', 'location-a', 'location-feature', 'location-feature', 'Location Features', 'settings-bundle', 'enableFeatureSection', 'site_settings')",
      "INSERT INTO content_section_items (tenant_id, location_id, section_id, content_item_id, content_kind) VALUES ('cow150-test', 'location-a', 'location-feature', 'feature-bundle', 'location_feature')",
      "INSERT INTO location_publications (tenant_id, location_id, status, state_source) VALUES ('cow150-test', 'location-a', 'published', 'editor')",
    ].join(";"));

    const request = new Request("https://example.test/api/admin/property-editor/locations/location-a/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ parentItemId: "profile-bundle", featureItemIds: ["feature-bundle"] }),
    });
    const response = await publishLocationBundle({
      request,
      env: { DB: d1(db), TENANT_ID: "cow150-test" } as never,
      waitUntil: () => {},
    }, "location-a", async () => ({
      sub: "editor", email: "editor@example.test", groups: [], roles: ["viewer", "admin"],
      tenantId: "cow150-test", authorizedProperties: "all",
    }));
    assert.equal(response.status, 200, await response.text());
    assert.equal(db.prepare("SELECT status FROM content_items WHERE id='profile-bundle'").get()?.status, "published");
    assert.equal(db.prepare("SELECT current_revision_id FROM content_items WHERE id='feature-bundle'").get()?.current_revision_id, "feature-bundle-r2");
    assert.equal(db.prepare("SELECT full_name FROM locations WHERE id='location-a'").get()?.full_name, "Updated Location A");
    assert.deepEqual(db.prepare("SELECT content_item_id FROM content_section_items WHERE section_id='location-feature'").all().map((row: any) => row.content_item_id), ["feature-bundle"]);
  } finally { db.close(); }
});

test("COW-150 stale feature pointer prevents every location bundle write", async () => {
  const db = makeDb();
  try {
    db.exec([
      "INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES ('settings-stale', 'cow150-test', 'location-a', 'site_settings', 'site-settings', 'published')",
      "INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at) VALUES ('settings-stale-r1', 'settings-stale', 1, '{}', datetime('now'))",
      "UPDATE content_items SET current_revision_id = 'settings-stale-r1' WHERE id = 'settings-stale'",
      "INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES ('profile-stale', 'cow150-test', 'location-a', 'location_profile', 'profile-stale', 'draft')",
      "INSERT INTO content_revisions (id, content_item_id, revision, payload_json) VALUES ('profile-stale-r1', 'profile-stale', 1, '{\"fullName\":\"Should Not Publish\",\"mediaPlacements\":[]}')",
      "INSERT INTO content_item_pointers (tenant_id, content_item_id, working_revision_id) VALUES ('cow150-test', 'profile-stale', 'profile-stale-r1')",
      "INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, location_id) VALUES ('cow150-test', 'profile-stale', 'location_profile', 'location-a')",
      "INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES ('feature-stale', 'cow150-test', 'location-a', 'location_feature', 'feature-1', 'published')",
      "INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at) VALUES ('feature-stale-r1', 'feature-stale', 1, '{\"headline\":\"Published\",\"paragraph\":\"Existing\",\"displayOrder\":1}', datetime('now')), ('feature-stale-r2', 'feature-stale', 2, '{\"headline\":\"Draft\",\"paragraph\":\"New\",\"displayOrder\":1}', NULL)",
      "UPDATE content_items SET current_revision_id = 'feature-stale-r1' WHERE id = 'feature-stale'",
      "INSERT INTO content_item_pointers (tenant_id, content_item_id, working_revision_id) VALUES ('cow150-test', 'feature-stale', 'feature-stale-r2')",
      "INSERT INTO content_sections (tenant_id, location_id, id, slug, name, settings_content_id, setting_key, settings_kind) VALUES ('cow150-test', 'location-a', 'location-feature', 'location-feature', 'Location Features', 'settings-stale', 'enableFeatureSection', 'site_settings')",
      "INSERT INTO content_section_items (tenant_id, location_id, section_id, content_item_id, content_kind) VALUES ('cow150-test', 'location-a', 'location-feature', 'feature-stale', 'location_feature')",
      "INSERT INTO location_publications (tenant_id, location_id, status, state_source) VALUES ('cow150-test', 'location-a', 'published', 'editor')",
    ].join(";"));

    const baselineFullName = db.prepare("SELECT full_name FROM locations WHERE id='location-a'").get()?.full_name ?? null;
    const request = new Request("https://example.test/api/admin/property-editor/locations/location-a/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ parentItemId: "profile-stale", featureItemIds: ["feature-stale"] }),
    });
    const response = await publishLocationBundle({
      request,
      env: { DB: d1(db, () => {
        db.prepare("UPDATE content_item_pointers SET working_revision_id='feature-stale-r3' WHERE content_item_id='feature-stale'").run();
      }), TENANT_ID: "cow150-test" } as never,
      waitUntil: () => {},
    }, "location-a", async () => ({
      sub: "editor", email: "editor@example.test", groups: [], roles: ["viewer", "admin"],
      tenantId: "cow150-test", authorizedProperties: "all",
    }));
    assert.equal(response.status, 409);
    assert.equal(db.prepare("SELECT status FROM content_items WHERE id='profile-stale'").get()?.status, "draft");
    assert.equal(db.prepare("SELECT full_name FROM locations WHERE id='location-a'").get()?.full_name ?? null, baselineFullName);
    assert.equal(db.prepare("SELECT content_item_id FROM content_section_items WHERE section_id='location-feature'").get()?.content_item_id, "feature-stale");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE target_id IN ('profile-stale','feature-stale') AND action='content_published'").get()?.n, 0);
  } finally { db.close(); }
});


test("COW-150 migration 0014 rollback restores the predecessor owner and scope triggers", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys = ON");
    for (const file of [
      "0001_baseline.sql", "0002_rate_card_theme_fields.sql", "0003_rate_geo_targets.sql",
      "0004_policy_and_mews_collections.sql", "0005_boolean_constraints.sql",
      "0006_schema_field_coverage.sql", "0007_accommodation_domain.sql",
      "0008_source_metadata_reconciliation.sql", "0009_editorial_entity_links.sql",
      "0010_themes_and_typography.sql", "0011_cow150_editorial_kinds.sql",
      "0012_cow150_instagram_handle_fix.sql", "0013_room_match_configuration.sql",
      "0014_cow150_integrity_and_media_scope.sql",
    ]) db.exec(readFileSync(new URL("../migration-history/0001-0048/" + file, import.meta.url), "utf8"));
    db.exec(readFileSync(new URL("../scripts/d1-rollback/0014_cow150_integrity_and_media_scope_down.sql", import.meta.url), "utf8"));
    const names = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type='trigger'").all() as Array<{ name: string }>).map((row) => row.name));
    for (const name of [
      "trg_cow150_eel_kind_owner_insert", "trg_cow150_eel_kind_owner_update",
      "trg_cow150_eel_scope_insert", "trg_cow150_eel_scope_update",
      "trg_eel_profile_scope_insert", "trg_eel_profile_scope_update",
      "trg_eel_building_scope_insert", "trg_eel_building_scope_update",
      "trg_content_item_location_scope_update", "trg_building_location_scope_update",
    ]) assert.ok(names.has(name), `rollback must restore ${name}`);
  } finally { db.close(); }
});

test("COW-150 migration 0017 rollback removes new guards and preserves audit history", () => {
  const db = makeDb();
  try {
    db.prepare(
      "INSERT INTO media_revisions (id, tenant_id, media_asset_id, action, target_table, target_id, actor) VALUES ('removed-placement-revision', 'cow150-test', 'asset-global', 'remove_placement', 'locations', 'location-a', 'test')",
    ).run();
    db.exec(readFileSync(new URL("../scripts/d1-rollback/0017_cow150_publication_and_media_audit_guards_down.sql", import.meta.url), "utf8"));
    const action = db.prepare("SELECT action FROM media_revisions WHERE id='removed-placement-revision'").get() as { action: string };
    assert.equal(action.action, "set_placement");
    const names = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type='trigger'").all() as Array<{ name: string }>).map((row) => row.name));
    assert.equal(names.has("trg_cow150_published_owner_link_delete"), false);
    assert.equal(names.has("trg_cow150_active_media_placement_insert"), false);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { db.close(); }
});
