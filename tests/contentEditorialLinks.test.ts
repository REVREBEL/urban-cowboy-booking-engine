// COW-149: shared editorial drafts - entity links, discard, archive.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  archiveEditorItem,
  createEditorDraft,
  discardEditorItem,
  getEditorItem,
  listEditorItems,
  publishEditorItem,
  saveEditorDraft,
  type Authorize,
  type EditorCtx,
} from "../worker/content-editor.ts";
import {
  getEntityLink,
  linkContentItemToEntity,
  listEntityLinks,
  unlinkContentItemEntity,
} from "../worker/d1.ts";
import {
  discardSchema,
  archiveSchema,
  editorialEntityLinkSchema,
} from "../src/types/editor-contracts.ts";
import { buildSnapshot, loadPublishedCollection } from "../worker/content-provider.ts";
import { getSnapshot, getSnapshotPointer, saveSnapshot } from "../worker/published-snapshots.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const TENANT = "urban-cowboy";

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  // Minimal, controlled schema: editorial tables plus the owner tables the
  // editorial_entity_links foreign keys target. Mirrors the active baseline
  // column shapes content-editor depends on.
  db.exec(`
    CREATE TABLE tenants (id TEXT PRIMARY KEY, slug TEXT, name TEXT);
    CREATE TABLE locations (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, slug TEXT, name TEXT,
      UNIQUE (tenant_id, id),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id));
    CREATE TABLE room_type_groups (
      tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL,
      PRIMARY KEY(tenant_id,location_id,id),
      FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
    );
    CREATE TABLE content_items (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, location_id TEXT, kind TEXT NOT NULL,
      slug TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', current_revision_id TEXT,
      created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')),
      group_name TEXT, portal_name TEXT,
      UNIQUE (tenant_id, location_id, kind, slug),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (location_id) REFERENCES locations(id));
    CREATE TABLE content_revisions (
      id TEXT PRIMARY KEY, content_item_id TEXT NOT NULL, revision INTEGER NOT NULL,
      payload_json TEXT NOT NULL, published_at TEXT, created_by TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE (content_item_id, revision),
      FOREIGN KEY (content_item_id) REFERENCES content_items(id));
    CREATE TABLE audit_logs (
      id TEXT PRIMARY KEY, tenant_id TEXT, actor TEXT, action TEXT NOT NULL,
      target_type TEXT, target_id TEXT, metadata_json TEXT,
      created_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE content_item_pointers (
      tenant_id TEXT NOT NULL, content_item_id TEXT NOT NULL, working_revision_id TEXT,
      updated_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (tenant_id, content_item_id),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (content_item_id) REFERENCES content_items(id));
    CREATE TABLE amenities_features (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id));
    CREATE TABLE room_types (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id));
    CREATE TABLE buildings (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id));
    CREATE TABLE events (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, title TEXT,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id));
    CREATE TABLE rates (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id));
    CREATE TABLE extras (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id));
    CREATE TABLE policies (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id));
    CREATE TABLE rate_card_themes (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id));
    CREATE TABLE app_settings (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id));
    CREATE TABLE app_copy (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id));
    CREATE TABLE outlets (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id));
    CREATE TABLE icons (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id));
    CREATE TABLE upgrades (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id));
    CREATE TABLE activities (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id));
  `);
  db.exec(read("migration-history/0001-0048/0009_editorial_entity_links.sql"));
  db.exec("INSERT INTO tenants (id, slug, name) VALUES ('urban-cowboy','urban-cowboy','Urban Cowboy')");
  db.exec("INSERT INTO locations (id, tenant_id, slug, name) VALUES ('catskills','urban-cowboy','catskills','Catskills')");
  db.exec("INSERT INTO amenities_features (id, tenant_id, name) VALUES ('amenity-a','urban-cowboy','Amenity A')");
  db.exec("INSERT INTO room_types (id, tenant_id, name) VALUES ('room-a','urban-cowboy','Room A')");
  db.exec("INSERT INTO buildings (id, tenant_id, name) VALUES ('building-a','urban-cowboy','Building A')");
  db.exec("INSERT INTO events (id, tenant_id, title) VALUES ('event-a','urban-cowboy','Event A')");
  db.exec("INSERT INTO rates (id, tenant_id, name) VALUES ('rate-a','urban-cowboy','Rate A')");
  db.exec("INSERT INTO extras (id, tenant_id, name) VALUES ('extra-a','urban-cowboy','Extra A')");
  db.exec("INSERT INTO policies (id, tenant_id, name) VALUES ('policy-a','urban-cowboy','Policy A')");
  db.exec("INSERT INTO rate_card_themes (id, tenant_id, name) VALUES ('theme-a','urban-cowboy','Theme A')");
  db.exec("INSERT INTO app_settings (id, tenant_id, name) VALUES ('setting-a','urban-cowboy','Setting A')");
  db.exec("INSERT INTO app_copy (id, tenant_id, name) VALUES ('copy-a','urban-cowboy','Copy A')");
  db.exec("INSERT INTO outlets (id, tenant_id, name) VALUES ('outlet-a','urban-cowboy','Outlet A')");
  db.exec("INSERT INTO icons (id, tenant_id, name) VALUES ('icon-a','urban-cowboy','Icon A')");
  db.exec(`
    CREATE TABLE IF NOT EXISTS published_snapshots (
      tenant_id TEXT NOT NULL, location_id TEXT NOT NULL DEFAULT '', collection TEXT NOT NULL,
      version TEXT NOT NULL, payload_json TEXT NOT NULL, item_count INTEGER NOT NULL,
      checksum TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (tenant_id, location_id, collection, version),
      FOREIGN KEY (tenant_id) REFERENCES tenants (id)
    );
    CREATE TABLE IF NOT EXISTS snapshot_pointers (
      tenant_id TEXT NOT NULL, location_id TEXT NOT NULL DEFAULT '', collection TEXT NOT NULL,
      current_version TEXT NOT NULL, previous_version TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (tenant_id, location_id, collection),
      FOREIGN KEY (tenant_id) REFERENCES tenants (id)
    );
  `);
  return db;
}

function d1(db: DatabaseSync, failBatch = false): any {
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

const principal = {
  sub: "editor-1", email: "editor@example.test", groups: [], roles: ["viewer", "admin"] as ("viewer" | "admin")[], authorizedProperties: "all" as const,
  tenantId: TENANT,
};
const allowAdmin: Authorize = async (_request, _env, role) =>
  role === "admin" ? principal : new Response(JSON.stringify({ error: "forbidden" }), { status: 403 });

function ctx(db: DatabaseSync, body?: unknown, failBatch = false): EditorCtx {
  return {
    request: new Request("https://example.test/api/content/editor/items", body === undefined ? {} : {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    env: { DB: d1(db, failBatch) } as any,
    waitUntil: () => {},
  };
}

function defaultEntityLink(kind: string): Record<string, unknown> {
  switch (kind) {
    case "policy": return { policyDefinitionId: "policy-a" };
    case "amenity_content": return { amenityId: "amenity-a" };
    case "room_amenities":
    case "room_gallery": return { roomTypeId: "room-a" };
    default: return { settingId: "setting-a" };
  }
}

async function create(db: DatabaseSync, body: Record<string, unknown>) {
  const payload = { entityLink: defaultEntityLink(body.kind as string), ...body };
  const res = await createEditorDraft(ctx(db, payload), allowAdmin);
  assert.equal(res.status, 201);
  return res.json() as Promise<{ id: string; revisionId: string }>;
}

test("editorial_entity_links applies idempotently and enforces exactly one owner", () => {
  const db = makeDb();
  // Apply the real migration file twice: it must be idempotent (IF NOT EXISTS).
  db.exec(read("migration-history/0001-0048/0009_editorial_entity_links.sql"));
  db.exec(read("migration-history/0001-0048/0009_editorial_entity_links.sql"));
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
  db.exec("INSERT INTO content_items (id, tenant_id, kind, slug, status) VALUES ('item-1', 'urban-cowboy', 'amenity_content', 'item-1', 'draft')");
  // Zero owners is rejected.
  assert.throws(() => db.prepare("INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind) VALUES (?, ?, ?)")
    .run(TENANT, "item-1", "amenity_content"));
  // Two owners is rejected.
  assert.throws(() => db.prepare(
    "INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, amenity_id, room_type_id) VALUES (?, ?, ?, ?, ?)"
  ).run(TENANT, "item-1", "amenity_content", "amenity-a", "room-a"));
  // Exactly one owner is accepted.
  db.prepare("INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, amenity_id) VALUES (?, ?, ?, ?)")
    .run(TENANT, "item-1", "amenity_content", "amenity-a");
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();
});

test("link, get, unlink and list entity links", async () => {
  const db = makeDb();
  const d = d1(db);
  const { id } = await create(db, { kind: "amenity_content", slug: "amenity-a", payload: { shortName: "A" } });

  const linked = await linkContentItemToEntity(d, TENANT, id, "amenity_content", { amenityId: "amenity-a" });
  assert.equal(linked.contentItemId, id);
  assert.equal(linked.kind, "amenity_content");
  assert.equal(linked.amenityId, "amenity-a");
  assert.equal(linked.roomTypeId, null);

  const got = await getEntityLink(d, TENANT, id);
  assert.ok(got);
  assert.equal(got.amenityId, "amenity-a");

  const byKind = await listEntityLinks(d, TENANT, "amenity_content");
  assert.equal(byKind.length, 1);
  assert.equal(byKind[0].contentItemId, id);

  await unlinkContentItemEntity(d, TENANT, id);
  assert.equal(await getEntityLink(d, TENANT, id), null);
  assert.equal((await listEntityLinks(d, TENANT)).length, 0);
  db.close();
});

test("create draft binds the entity link atomically with the item", async () => {
  const db = makeDb();
  const d = d1(db);
  const { id } = await create(db, {
    kind: "amenity_content", slug: "amenity-a",
    payload: { shortName: "A" },
    entityLink: { amenityId: "amenity-a" },
  });

  const link = await getEntityLink(d, TENANT, id);
  assert.ok(link);
  assert.equal(link.amenityId, "amenity-a");
  assert.equal(link.kind, "amenity_content");
  assert.equal(link.contentItemId, id);

  // The working pointer points at r1 and the published pointer is null.
  const item = db.prepare("SELECT status, current_revision_id FROM content_items WHERE id=?").get(id) as any;
  assert.equal(item.status, "draft");
  assert.equal(item.current_revision_id, null);
  db.close();
});

test("create draft rejects an entity link with zero or multiple owners", async () => {
  const db = makeDb();
  const zero = await createEditorDraft(ctx(db, {
    kind: "amenity_content", slug: "zero", payload: { shortName: "Z" },
    entityLink: {},
  }), allowAdmin);
  assert.equal(zero.status, 400);

  const multi = await createEditorDraft(ctx(db, {
    kind: "amenity_content", slug: "multi", payload: { shortName: "M" },
    entityLink: { amenityId: "amenity-a", roomTypeId: "room-a" },
  }), allowAdmin);
  assert.equal(multi.status, 400);

  // No rows were created for the rejected links.
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_items").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM editorial_entity_links").get().n, 0);
  db.close();
});

test("an injected batch failure leaves no draft revision or audit writes", async () => {
  const db = makeDb();
  const { id, revisionId } = await create(db, { kind: "amenity_content", slug: "a", payload: { shortName: "A" } });
  await assert.rejects(() => saveEditorDraft(ctx(db, {
    payload: { shortName: "B" }, expectedRevisionId: revisionId,
  }, true), id, allowAdmin));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_revisions WHERE content_item_id=?").get(id).n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action='draft_saved'").get().n, 0);
  assert.equal(db.prepare("SELECT working_revision_id FROM content_item_pointers WHERE content_item_id=?").get(id).working_revision_id, revisionId);
  db.close();
});

test("discard removes a draft and every revision, pointer, link and audit row", async () => {
  const db = makeDb();
  const { id, revisionId } = await create(db, {
    kind: "amenity_content", slug: "amenity-a",
    payload: { shortName: "A" },
    entityLink: { amenityId: "amenity-a" },
  });
  await saveEditorDraft(ctx(db, { payload: { shortName: "B" }, expectedRevisionId: revisionId }), id, allowAdmin);

  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_items WHERE id=?").get(id).n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_revisions WHERE content_item_id=?").get(id).n, 2);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM editorial_entity_links WHERE content_item_id=?").get(id).n, 1);

  const discarded = await discardEditorItem(ctx(db, {}), id, allowAdmin);
  assert.equal(discarded.status, 200);
  assert.equal((await discarded.json() as any).status, "discarded");

  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_items WHERE id=?").get(id).n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_revisions WHERE content_item_id=?").get(id).n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_item_pointers WHERE content_item_id=?").get(id).n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM editorial_entity_links WHERE content_item_id=?").get(id).n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE target_id=? AND action='draft_discarded'").get(id).n, 1);
  db.close();
});

test("discard rejects a published item and a missing item", async () => {
  const db = makeDb();
  const { id, revisionId } = await create(db, { kind: "policy", slug: "policy-a", payload: { title: "P" } });
  await publishEditorItem(ctx(db, { revisionId }), id, allowAdmin);

  const discarded = await discardEditorItem(ctx(db, {}), id, allowAdmin);
  assert.equal(discarded.status, 409);
  assert.equal((await discarded.json() as any).error, "discard_conflict");
  // Item still published and intact: the guarded batch made no changes.
  assert.equal(db.prepare("SELECT status FROM content_items WHERE id=?").get(id).status, "published");

  const missing = await discardEditorItem(ctx(db, {}), "does-not-exist", allowAdmin);
  assert.equal(missing.status, 404);
  db.close();
});

test("archive marks an item archived and is idempotent", async () => {
  const db = makeDb();
  const { id } = await create(db, { kind: "policy", slug: "policy-a", payload: { title: "P" } });

  const first = await archiveEditorItem(ctx(db, {}), id, allowAdmin);
  assert.equal(first.status, 200);
  assert.equal((await first.json() as any).status, "archived");
  assert.equal(db.prepare("SELECT status FROM content_items WHERE id=?").get(id).status, "archived");

  const again = await archiveEditorItem(ctx(db, {}), id, allowAdmin);
  assert.equal(again.status, 200);

  // Archived items retain their row but carry archived status in admin reads.
  const listed = await listEditorItems(ctx(db), allowAdmin);
  const items = (await listed.json() as any).items;
  const archived = items.find((i: any) => i.id === id);
  assert.ok(archived);
  assert.equal(archived.status, "archived");
  db.close();
});

test("archive rejects a missing item", async () => {
  const db = makeDb();
  const missing = await archiveEditorItem(ctx(db, {}), "does-not-exist", allowAdmin);
  assert.equal(missing.status, 404);
  db.close();
});

test("discard and archive schemas accept empty objects", () => {
  assert.ok(discardSchema.safeParse({}).success);
  assert.ok(archiveSchema.safeParse({}).success);
});

test("editorial entity link input requires exactly one owner", () => {
  assert.ok(!editorialEntityLinkSchema.safeParse({}).success);
  assert.ok(!editorialEntityLinkSchema.safeParse({ amenityId: "a", roomTypeId: "b" }).success);
  assert.ok(editorialEntityLinkSchema.safeParse({ amenityId: "a" }).success);
  assert.ok(editorialEntityLinkSchema.safeParse({ groupLocationId: "loc-1", roomTypeGroupId: "g-1" }).success);
  // Composite owner requires both halves together.
  assert.ok(!editorialEntityLinkSchema.safeParse({ groupLocationId: "loc-1" }).success);
  assert.ok(!editorialEntityLinkSchema.safeParse({ roomTypeGroupId: "g-1" }).success);
  // Composite owner plus a single owner is rejected.
  assert.ok(!editorialEntityLinkSchema.safeParse({ groupLocationId: "loc-1", roomTypeGroupId: "g-1", amenityId: "a" }).success);
});

function makeMigrationDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  // Apply the full, real migration chain 0001-0031 in order (not a cherry-picked
  // subset) so cross-tenant ownership is validated against the actual schema.
  const files = read("migration-history/0001-0031/manifest.json");
  // manifest.json is JSON; fall back to sorted directory listing.
  try {
    const m = JSON.parse(files);
    for (const entry of m.migrations) db.exec(read(`migration-history/0001-0031/${entry.file}`));
  } catch {
    for (const file of [
      "0001_init.sql","0002_module_list_indexes.sql","0003_property_scoped_contracts.sql",
      "0004_published_snapshots.sql","0005_media_registry.sql","0006_working_revision_pointer.sql",
      "0007_amenity_editorial.sql","0008_durable_hotspots.sql","0009_media_placement_flags.sql",
      "0010_photo_hotspot_drafts.sql","0011_photo_hotspot_deletions.sql","0012_editorial_publication_state.sql",
      "0013_amenity_foundation.sql","0014_policy_foundation.sql","0015_outlet_foundation.sql",
      "0016_rate_card_foundation.sql","0017_extras_foundation.sql","0018_editorial_fields.sql",
      "0019_location_content_sections.sql","0020_extra_media.sql","0021_room_source_provenance.sql",
      "0022_mews_mappings.sql","0023_room_bed_types.sql","0024_schema_metadata.sql",
      "0025_canonical_rates_extras.sql","0026_canonical_amenities.sql","0027_review_index_parity.sql",
      "0028_content_item_wordsmith_metadata.sql","0029_app_settings_registry.sql",
      "0030_icon_amenities_registry.sql","0031_users.sql",
    ]) db.exec(read(`migration-history/0001-0031/${file}`));
  }
  db.exec("ALTER TABLE audit_log RENAME TO audit_logs");
  // room_type_groups is created by migration 0007_accommodation_domain.sql, which is not
  // in the migration-history manifest (it jumps 0006 -> 0008). 0009's composite FK references
  // room_type_groups(tenant_id, location_id, id), so create it here.
  db.exec(`
    CREATE TABLE IF NOT EXISTS room_type_groups (
      tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(tenant_id,location_id,id),
      FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
    );
  `);
  db.exec(read("migration-history/0001-0048/0009_editorial_entity_links.sql"));
  // COW-151: align the archived 0001-0031 lineage with the production
  // (migration-history/0001-0048/) names the Worker targets; the snapshot refresh path reads
  // these tables. RENAME keeps foreign keys, triggers and indexes consistent.
  db.exec("ALTER TABLE room_type_publication RENAME TO room_type_publications");
  db.exec("ALTER TABLE location_publication RENAME TO location_publications");
  db.exec("ALTER TABLE amenity_feature_locations RENAME COLUMN amenities_features_id TO amenity_feature_id");
  db.exec("ALTER TABLE amenity_registry_revision RENAME TO amenity_registry_revisions");
  db.exec("INSERT INTO tenants (id, slug, name) VALUES ('urban-cowboy','urban-cowboy','Urban Cowboy')");
  db.exec("INSERT INTO tenants (id, slug, name) VALUES ('other-tenant','other-tenant','Other Tenant')");
  db.exec("INSERT INTO locations (id, tenant_id, slug, name) VALUES ('catskills','urban-cowboy','catskills','Catskills')");
  db.exec("INSERT INTO locations (id, tenant_id, slug, name) VALUES ('other-loc','other-tenant','other','Other')");
  db.exec("INSERT INTO amenities_features (id, tenant_id, name, slug, active, sort_order) VALUES ('amenity-a','urban-cowboy','Amenity A','amenity-a',1,0)");
  db.exec("INSERT INTO amenities_features (id, tenant_id, name, slug, active, sort_order) VALUES ('amenity-b','other-tenant','Amenity B','amenity-b',1,0)");
  return db;
}

test("linkContentItemToEntity rejects content item owned by another tenant", async () => {
  const db = makeMigrationDb();
  // content item belongs to other-tenant.
  db.exec("INSERT INTO content_items (id, tenant_id, kind, slug, status) VALUES ('item-other','other-tenant','policy','item-other','draft')");
  let err: any = null;
  try {
    await linkContentItemToEntity(d1(db), TENANT, "item-other", "policy", { policyDefinitionId: "policy-a" });
  } catch (e: any) {
    err = e.message;
  }
  assert.equal(err, "content item does not belong to tenant");
  db.close();
});

test("linkContentItemToEntity rejects kind/owner mismatch", async () => {
  const db = makeMigrationDb();
  // content item exists under urban-cowboy with kind=policy; owner is amenityId (wrong column).
  db.exec("INSERT INTO content_items (id, tenant_id, kind, slug, status) VALUES ('item-policy','urban-cowboy','policy','item-policy','draft')");
  let err: any = null;
  try {
    await linkContentItemToEntity(d1(db), TENANT, "item-policy", "policy", { amenityId: "amenity-a" });
  } catch (e: any) {
    err = e.message;
  }
  assert.equal(err, "kind/owner mismatch");
  db.close();
});

test("linkContentItemToEntity accepts valid kind/owner and same-tenant", async () => {
  const db = makeMigrationDb();
  db.exec("INSERT INTO content_items (id, tenant_id, kind, slug, status) VALUES ('item-policy','urban-cowboy','policy','item-policy','draft')");
  db.exec("INSERT INTO policies (id, tenant_id, type_id, name) VALUES ('policy-a','urban-cowboy','property','Policy A')");
  const row = await linkContentItemToEntity(d1(db), TENANT, "item-policy", "policy", { policyDefinitionId: "policy-a" });
  assert.equal(row.contentItemId, "item-policy");
  assert.equal(row.kind, "policy");
  db.close();
});

test("cross-tenant owner id is rejected (actual migration chain)", async () => {
  const db = makeMigrationDb();
  const res = await createEditorDraft(ctx(db, {
    kind: "amenity_content", slug: "steal", payload: { shortName: "X" },
    entityLink: { amenityId: "amenity-b" }, // belongs to other-tenant
  }), allowAdmin);
  assert.equal(res.status, 400);
  const body = await res.json() as any;
  assert.equal(body.error, "entity_owner_not_found");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_items").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM editorial_entity_links").get().n, 0);
  db.close();
});

test("discard is atomic against concurrent publish and preserves audit trail", async () => {
  const db = makeDb();
  const { id, revisionId } = await create(db, { kind: "policy", slug: "race", payload: { title: "v1" } });
  // Simulate a concurrent publish committing between read and discard batch:
  // force status to published directly (as another request would).
  db.prepare("UPDATE content_items SET status='published', current_revision_id=? WHERE id=? AND tenant_id=?").run(revisionId, id, TENANT);

  const discarded = await discardEditorItem(ctx(db, {}), id, allowAdmin);
  assert.equal(discarded.status, 409);
  const body = await discarded.json() as any;
  assert.equal(body.error, "discard_conflict");

  // Item and its history remain intact.
  assert.equal(db.prepare("SELECT status FROM content_items WHERE id=?").get(id).status, "published");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_revisions WHERE content_item_id=?").get(id).n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_item_pointers WHERE content_item_id=?").get(id).n, 1);
  // Audit trail preserved (no wipe); discard audit not recorded on conflict.
  const auditCount = (db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE target_id=?").get(id) as any).n;
  assert.ok(auditCount >= 1);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE target_id=? AND action='draft_discarded'").get(id) as any).n, 0);
  db.close();
});

test("archive retries snapshot refresh when already archived (idempotent recovery)", async () => {
  const db = makeMigrationDb();
  const { id, revisionId } = await create(db, { kind: "amenity_content", slug: "amenity-a", payload: { shortName: "A" } });
  const pub = await publishEditorItem(ctx(db, { revisionId }), id, allowAdmin);
  assert.equal(pub.status, 200);
  const { getSnapshot } = await import("../worker/published-snapshots.ts");
  const AMENITY_ID = "amenity-a";

  // While published, the amenity is in the guest-facing amenities snapshot.
  let snap = await getSnapshot(d1(db) as any, { tenantId: TENANT }, "amenities");
  assert.ok(snap);
  assert.ok((JSON.parse(snap!.payloadJson).items as any[]).some((i: any) => i.id === AMENITY_ID));

  // Simulate the bad state: item archived directly but the snapshot never refreshed,
  // so the stale public snapshot still serves the archived content.
  db.prepare("UPDATE content_items SET status='archived' WHERE id=?").run(id);
  snap = await getSnapshot(d1(db) as any, { tenantId: TENANT }, "amenities");
  assert.ok(snap);
  assert.ok((JSON.parse(snap!.payloadJson).items as any[]).some((i: any) => i.id === AMENITY_ID));

  // Archive again (already archived): the idempotent recovery path deactivates
  // the canonical amenity and retries the refresh so the archived item drops out
  // of the public amenities snapshot.
  const res = await archiveEditorItem(ctx(db, {}), id, allowAdmin);
  assert.equal(res.status, 200);
  const body = await res.json() as any;
  assert.equal(body.status, "archived");
  assert.equal(body.snapshotRefreshed, true);
  assert.equal(body.amenitySnapshotsRefreshed, true);

  // Archive deactivates the canonical amenity, so it drops out of guest-facing snapshots.
  assert.equal(db.prepare("SELECT active FROM amenities_features WHERE id=?").get(AMENITY_ID).active, 0);

  // The archived amenity is no longer in the guest-facing amenities snapshot.
  snap = await getSnapshot(d1(db) as any, { tenantId: TENANT }, "amenities");
  assert.ok(snap);
  const snapItems = JSON.parse(snap!.payloadJson).items as any[];
  assert.equal(snapItems.some((i: any) => i.id === AMENITY_ID), false);

  // Refresh succeeded for both affected collections.
  // The amenity has been deactivated so it drops from the guest snapshot.
  db.close();
});



test("concurrent archive requests produce exactly one content_archived audit event", async () => {
  const db = makeMigrationDb();
  const { id, revisionId } = await create(db, { kind: "amenity_content", slug: "amenity-a", payload: { shortName: "A" } });
  const pub = await publishEditorItem(ctx(db, { revisionId }), id, allowAdmin);
  assert.equal(pub.status, 200);

  const [r1, r2] = await Promise.all([
    archiveEditorItem(ctx(db, {}), id, allowAdmin),
    archiveEditorItem(ctx(db, {}), id, allowAdmin),
  ]);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.equal(
    (db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE target_id=? AND action='content_archived'").get(id) as any).n,
    1,
  );
  assert.equal(db.prepare("SELECT status FROM content_items WHERE id=?").get(id).status, "archived");
  db.close();
});

test("archive audit records each distinct publish/archive lifecycle", async () => {
  const db = makeMigrationDb();
  const { id, revisionId } = await create(db, {
    kind: "amenity_content", slug: "amenity-a", payload: { shortName: "A" },
  });

  const firstPublish = await publishEditorItem(ctx(db, { revisionId }), id, allowAdmin);
  assert.equal(firstPublish.status, 200);
  const firstArchive = await archiveEditorItem(ctx(db, {}), id, allowAdmin);
  assert.equal(firstArchive.status, 200);

  // Re-publishing an archived item is supported; the next archive is a new
  // lifecycle transition and must produce its own audit event.
  const secondPublish = await publishEditorItem(ctx(db, { revisionId }), id, allowAdmin);
  assert.equal(secondPublish.status, 200);
  const secondArchive = await archiveEditorItem(ctx(db, {}), id, allowAdmin);
  assert.equal(secondArchive.status, 200);

  const events = db.prepare(
    "SELECT metadata_json FROM audit_logs WHERE target_id=? AND action='content_archived' ORDER BY created_at, id",
  ).all(id) as Array<{ metadata_json: string }>;
  assert.equal(events.length, 2);
  assert.deepEqual(events.map((event) => JSON.parse(event.metadata_json).fromStatus), [
    "published", "published",
  ]);
  assert.equal(db.prepare("SELECT status FROM content_items WHERE id=?").get(id).status, "archived");
  db.close();
});

test("archiving an unpublished draft leaves canonical amenity and guest snapshot unchanged", async () => {
  const db = makeMigrationDb();
  // Guest amenities snapshot currently serves the seeded active amenity-a.
  const preBuilt = await buildSnapshot("amenities", await loadPublishedCollection(d1(db), { tenantId: TENANT }, "amenities"));
  await saveSnapshot(d1(db), { tenantId: TENANT }, "amenities", preBuilt);
  assert.ok((JSON.parse(preBuilt.payloadJson).items as any[]).some((i: any) => i.id === "amenity-a"));

  // A never-published draft linked to the live amenity-a.
  const { id } = await create(db, { kind: "amenity_content", slug: "draft-a", payload: { shortName: "Draft A" } });
  const res = await archiveEditorItem(ctx(db, {}), id, allowAdmin);
  assert.equal(res.status, 200);
  const body = await res.json() as any;
  assert.equal(body.status, "archived");
  assert.equal(body.snapshotRefreshed, true);
  assert.equal(body.amenitySnapshotsRefreshed, true);

  // Canonical record untouched: the draft never published, so nothing to deactivate.
  assert.equal(db.prepare("SELECT active FROM amenities_features WHERE id='amenity-a'").get().active, 1);

  // Guest snapshot is byte-identical: same content-addressed version still serves amenity-a.
  const snap = await getSnapshot(d1(db), { tenantId: TENANT }, "amenities");
  assert.ok(snap);
  assert.equal(snap!.version, preBuilt.version);
  assert.ok((JSON.parse(snap!.payloadJson).items as any[]).some((i: any) => i.id === "amenity-a"));
  db.close();
});

test("archiving a published room_gallery removes its placements from the guest snapshot", async () => {
  const db = makeMigrationDb();
  db.exec(`
    INSERT INTO room_types (id, tenant_id, location_id, mews_room_category_id, name, slug, sort_order) VALUES
      ('room-a','${TENANT}','catskills','mews-a','Suite A','suite-a',1);
    INSERT INTO media_assets
      (id, tenant_id, location_id, kind, original_filename, squarespace_asset_id, squarespace_url, width, height) VALUES
      ('media-1','${TENANT}','catskills','image','one.jpg','sq-1','https://cdn.example/one.jpg',1200,800);
    INSERT INTO media_versions (id, media_asset_id, version, squarespace_asset_id, squarespace_url, width, height) VALUES
      ('v-1','media-1',1,'sq-1','https://cdn.example/one.jpg',1200,800);
    INSERT INTO media_asset_metadata (media_asset_id, tenant_id, current_version_id) VALUES
      ('media-1','${TENANT}','v-1');
    INSERT INTO media_placements
      (id, tenant_id, media_asset_id, target_table, target_id, placement_type, display_order) VALUES
      ('place-a','${TENANT}','media-1','room_types','room-a','room_gallery',1);
  `);
  const { id, revisionId } = await create(db, {
    kind: "room_gallery", slug: "gallery-a",
    payload: { items: [{ mediaAssetId: "media-1", displayOrder: 1 }] },
  });
  const pub = await publishEditorItem(ctx(db, { revisionId }), id, allowAdmin);
  assert.equal(pub.status, 200);

  const roomItems = (payloadJson: string, roomId: string) => {
    const items = JSON.parse(payloadJson).items as any[];
    return items.find((i: any) => i.id === roomId)?.payload?.items ?? [];
  };
  let snap = await getSnapshot(d1(db), { tenantId: TENANT }, "roomGallery");
  assert.ok(snap);
  assert.ok(roomItems(snap!.payloadJson, "room-a").some((i: any) => i.mediaAssetId === "media-1"));

  const res = await archiveEditorItem(ctx(db, {}), id, allowAdmin);
  assert.equal(res.status, 200);
  const body = await res.json() as any;
  assert.equal(body.status, "archived");
  assert.equal(body.snapshotRefreshed, true);
  assert.equal(body.amenitySnapshotsRefreshed, true);

  // Canonical placements are excluded and the guest snapshot no longer serves them.
  assert.equal(db.prepare("SELECT excluded FROM media_placement_flags WHERE placement_id='place-a'").get().excluded, 1);
  snap = await getSnapshot(d1(db), { tenantId: TENANT }, "roomGallery");
  assert.ok(snap);
  assert.equal(roomItems(snap!.payloadJson, "room-a").some((i: any) => i.mediaAssetId === "media-1"), false);
  db.close();
});

test("stale refresh winning the pointer CAS does not block the archive refresh (rebuild retry)", async () => {
  const db = makeMigrationDb();
  const { id, revisionId } = await create(db, { kind: "amenity_content", slug: "amenity-a", payload: { shortName: "A" } });
  const pub = await publishEditorItem(ctx(db, { revisionId }), id, allowAdmin);
  assert.equal(pub.status, 200);
  const publishedPointer = await getSnapshotPointer(d1(db), { tenantId: TENANT }, "contentItems");
  assert.ok(publishedPointer);

  // A stale in-flight refresh built from pre-archive source.
  const staleBuilt = await buildSnapshot("contentItems", [
    { id, collection: "contentItems", payload: { slug: "amenity-a", name: "stale" } },
  ]);

  // Interpose on the archive refresh's first pointer read: capture the pointer
  // the archive observed, then let the stale refresh win the CAS, then return
  // the captured (now stale) pointer so the archive's CAS must fail and retry.
  const base = d1(db);
  let armed = false;
  let fired = false;
  const api: any = {
    prepare(sql: string) {
      const stmt = base.prepare(sql);
      if (sql.includes("FROM snapshot_pointers")) {
        const origFirst = stmt.first.bind(stmt);
        stmt.first = async () => {
          const result = await origFirst();
          if (armed && !fired) {
            fired = true;
            await saveSnapshot(base, { tenantId: TENANT }, "contentItems", staleBuilt);
          }
          return result;
        };
      }
      return stmt;
    },
    batch: (statements: unknown) => base.batch(statements),
  };
  const archiveCtx: EditorCtx = {
    request: new Request("https://example.test/api/content/editor/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }),
    env: { DB: api } as any,
    waitUntil: () => {},
  };

  armed = true;
  const res = await archiveEditorItem(archiveCtx, id, allowAdmin);
  assert.equal(res.status, 200);
  const body = await res.json() as any;
  assert.equal(body.status, "archived");
  assert.equal(body.snapshotRefreshed, true);
  assert.equal(fired, true, "interleaving must have fired");

  // The retry rebuilt against post-archive source and installed its snapshot:
  // the pointer is neither the stale version nor the pre-archive version, and
  // the guest contentItems snapshot no longer contains the archived item.
  const pointer = await getSnapshotPointer(d1(db), { tenantId: TENANT }, "contentItems");
  assert.ok(pointer);
  assert.notEqual(pointer!.currentVersion, staleBuilt.version);
  assert.notEqual(pointer!.currentVersion, publishedPointer!.currentVersion);
  const snap = await getSnapshot(d1(db), { tenantId: TENANT }, "contentItems");
  assert.ok(snap);
  assert.equal((JSON.parse(snap!.payloadJson).items as any[]).some((i: any) => i.id === id), false);
  db.close();
});

test("a refresh that loaded before an archive commits cannot overwrite the archive snapshot", async () => {
  const db = makeMigrationDb();
  const { id, revisionId } = await create(db, { kind: "amenity_content", slug: "amenity-a", payload: { shortName: "A" } });
  const pub = await publishEditorItem(ctx(db, { revisionId }), id, allowAdmin);
  assert.equal(pub.status, 200);

  // Stale refresher: observes the pointer and loads/builds pre-archive source.
  const expectedBeforeArchive = (await getSnapshotPointer(d1(db), { tenantId: TENANT }, "contentItems"))?.currentVersion ?? null;
  assert.ok(expectedBeforeArchive);
  const staleBuilt = await buildSnapshot("contentItems", [
    { id, collection: "contentItems", payload: { slug: "amenity-a", name: "stale pre-archive" } },
  ]);

  // Archive commits first and installs the post-archive snapshot.
  const arch = await archiveEditorItem(ctx(db, {}), id, allowAdmin);
  assert.equal(arch.status, 200);
  const archivePointer = await getSnapshotPointer(d1(db), { tenantId: TENANT }, "contentItems");
  assert.ok(archivePointer);
  assert.notEqual(archivePointer!.currentVersion, expectedBeforeArchive);

  // The stale refresh now tries to commit with its pre-load expectation: the
  // CAS must reject it instead of restoring the archived item.
  await assert.rejects(
    () => saveSnapshot(d1(db), { tenantId: TENANT }, "contentItems", staleBuilt, expectedBeforeArchive),
    /snapshot_pointer_conflict/,
  );
  const after = await getSnapshotPointer(d1(db), { tenantId: TENANT }, "contentItems");
  assert.equal(after!.currentVersion, archivePointer!.currentVersion);
  const snap = await getSnapshot(d1(db), { tenantId: TENANT }, "contentItems");
  assert.ok(snap);
  assert.equal((JSON.parse(snap!.payloadJson).items as any[]).some((i: any) => i.id === id), false);
  db.close();
});

test("entityLink is required: omitted entityLink is rejected", async () => {
  const db = makeDb();
  const noLink = await createEditorDraft(ctx(db, {
    kind: "policy", slug: "nolink", payload: { title: "No link" },
  }), allowAdmin);
  assert.equal(noLink.status, 400);
  const body = await noLink.json() as any;
  assert.equal(body.error, "invalid_input");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_items").get().n, 0);
  db.close();
});

test("entityLink is required: null entityLink is rejected", async () => {
  const db = makeDb();
  const nullLink = await createEditorDraft(ctx(db, {
    kind: "policy", slug: "nulllink", payload: { title: "Null link" },
    entityLink: null,
  }), allowAdmin);
  assert.equal(nullLink.status, 400);
  const body = await nullLink.json() as any;
  assert.equal(body.error, "invalid_input");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_items").get().n, 0);
  db.close();
});

test("kind-to-owner mismatch is rejected", async () => {
  const db = makeDb();
  // policy kind expects policyDefinitionId owner; supplying amenityId mismatches.
  const mismatch = await createEditorDraft(ctx(db, {
    kind: "policy", slug: "mismatch", payload: { title: "M" },
    entityLink: { amenityId: "amenity-a" },
  }), allowAdmin);
  assert.equal(mismatch.status, 400);
  const body = await mismatch.json() as any;
  assert.equal(body.error, "kind_owner_mismatch");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_items").get().n, 0);
  db.close();
});

test("composite room-type-group owner requires both group_location_id and room_type_group_id", async () => {
  const db = makeMigrationDb();
  // group_location_id alone (without room_type_group_id) is invalid.
  const incomplete = await createEditorDraft(ctx(db, {
    kind: "room_amenities", slug: "incomplete", payload: { items: [] },
    entityLink: { groupLocationId: "catskills" },
  }), allowAdmin);
  assert.equal(incomplete.status, 400);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_items").get().n, 0);
  db.close();
});
