// COW-150: Locations and Buildings editor tests — acceptance evidence §7
// This test file follows the exact patterns from existing test files.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  archiveEditorItem,
  createEditorDraft,
  listEditorItems,
  publishEditorItem,
  rollbackEditorItem,
  saveEditorDraft,
  type Authorize,
  type EditorCtx,
} from "../worker/content-editor.ts";
import { buildingWriteThrough } from "../worker/building-publication.ts";
import { onRequestGet as locationsOnRequestGet } from "../worker/webflow/locations.ts";
import { normalizeBuildingsWithGroups, onRequestGet as buildingsOnRequestGet } from "../worker/webflow/buildings.ts";
import {
  locationProfilePayloadSchema,
  buildingContentPayloadSchema,
} from "../src/types/editor-contracts.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const TENANT = "urban-cowboy";

// DB setup: apply the real migration chain (0001-0011) so every test runs
// against the production schema, then seed the COW-150 fixtures.
function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const file of [
    "0001_baseline.sql",
    "0002_rate_card_theme_fields.sql",
    "0003_rate_geo_targets.sql",
    "0004_policy_and_mews_collections.sql",
    "0005_boolean_constraints.sql",
    "0006_schema_field_coverage.sql",
    "0007_accommodation_domain.sql",
    "0008_source_metadata_reconciliation.sql",
    "0009_editorial_entity_links.sql",
    "0010_themes_and_typography.sql",
    "0011_cow150_editorial_kinds.sql",
    "0012_cow150_instagram_handle_fix.sql",
    "0013_room_match_configuration.sql",
    "0014_cow150_integrity_and_media_scope.sql",
    "0015_cow150_editorial_item_kind_parity.sql",
    "0016_cow150_published_owner_required.sql",
    "0017_cow150_publication_and_media_audit_guards.sql",
    "0018_rate_cards_catalog.sql",
    "0019_cow158_extras_upgrades_merchandising.sql",
    "0020_policy_and_geo_targeting.sql",
  ]) {
    db.exec(read(`migrations/${file}`));
  }
  db.exec("INSERT OR IGNORE INTO tenants (id, slug, name) VALUES ('urban-cowboy','urban-cowboy','Urban Cowboy')");
  db.exec("INSERT OR IGNORE INTO locations (id, tenant_id, slug, name, full_name) VALUES ('catskills','urban-cowboy','catskills','Catskills','Catskills')");
  db.exec("INSERT OR IGNORE INTO buildings (id, tenant_id, name, slug, location_id, status) VALUES ('building-a','urban-cowboy','Building A','building-a','catskills','draft')");
  db.exec("INSERT OR IGNORE INTO room_types (id, tenant_id, location_id, mews_room_category_id, name) VALUES ('room-a','urban-cowboy','catskills','mews-room-a','Room A')");
  return db;
}

/** createEditorDraft resolves to a Response; unwrap its JSON body. */
async function createdId(response: Response): Promise<string> {
  assert.equal(response.status, 201, "draft creation should return 201");
  const body = await response.json() as { id?: unknown };
  assert.equal(typeof body.id, "string", "created draft should carry an id");
  return body.id as string;
}

function d1(db: DatabaseSync): any {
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
  sub: "editor-1", email: "editor@example.test", groups: [], roles: ["viewer", "admin"] as ("viewer" | "admin")[],
  tenantId: TENANT,
  authorizedProperties: "all" as const,
};
const allowAdmin: Authorize = async (_request, _env, role) =>
  role === "admin" ? principal : new Response(JSON.stringify({ error: "forbidden" }), { status: 403 });

function ctx(db: DatabaseSync, body?: unknown): EditorCtx {
  return {
    request: new Request("https://example.test/api/content/editor/items", body === undefined ? {} : {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    env: { DB: d1(db) } as any,
    waitUntil: () => {},
  };
}

// =====================
// 1. Kind CHECK (DB)
// =====================

test("kind CHECK accepts location_profile and building_content in editorial_entity_links", () => {
  const db = makeDb();
  // Create content items first (required by FK to content_items)
  // COW-150 validate triggers (0014, recreated verbatim by 0020) require the
  // content item's property to match the owner link exactly.
  db.prepare(`INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES (?, ?, 'catskills', ?, ?, 'draft')`)
    .run("item-1", TENANT, "location_profile", "item-1");
  db.prepare(`INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES (?, ?, 'catskills', ?, ?, 'draft')`)
    .run("item-2", TENANT, "building_content", "item-2");
  // location_profile row with location_id owner (fixtures seeded by makeDb)
  db.prepare(
    `INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, location_id)
     VALUES (?, ?, 'location_profile', ?)`
  ).run(TENANT, "item-1", "catskills");
  // building_content row with building_id owner
  db.prepare(
    `INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, building_id)
     VALUES (?, ?, 'building_content', ?)`
  ).run(TENANT, "item-2", "building-a");
  // Verify both rows exist
  const locRow = db.prepare("SELECT kind, location_id FROM editorial_entity_links WHERE kind='location_profile'").get();
  const buildRow = db.prepare("SELECT kind, building_id FROM editorial_entity_links WHERE kind='building_content'").get();
  assert.ok(locRow, "location_profile row should exist");
  assert.equal(locRow.location_id, "catskills");
  assert.ok(buildRow, "building_content row should exist");
  assert.equal(buildRow.building_id, "building-a");
  // Verify kind CHECK: unknown kind should fail
  let threw = false;
  try {
    db.prepare(
      `INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, location_id)
       VALUES (?, ?, 'unknown_kind', ?)`
    ).run(TENANT, "item-1", "catskills");
  } catch {
    threw = true;
  }
  assert.ok(threw, "unknown kind should be rejected by CHECK constraint");
  db.close();
});

test("kind CHECK rejects unknown kind in editorial_entity_links", () => {
  const db = makeDb();
  db.prepare(`INSERT INTO content_items (id, tenant_id, kind, slug, status) VALUES (?, ?, ?, ?, 'draft')`)
    .run("item-1", TENANT, "location_profile", "item-1");
  let threw = false;
  try {
    db.prepare(
      `INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, location_id)
       VALUES (?, ?, 'unknown_kind', ?)`
    ).run(TENANT, "item-1", "catskills");
  } catch {
    threw = true;
  }
  assert.ok(threw, "unknown kind should be rejected by CHECK constraint");
  db.close();
});

test("exactly-one-owner CHECK still enforced for new kinds", () => {
  const db = makeDb();
  db.prepare(`INSERT INTO content_items (id, tenant_id, kind, slug, status) VALUES (?, ?, ?, ?, 'draft')`)
    .run("item-1", TENANT, "location_profile", "item-1");

  // Zero owners for location_profile should fail. The threw flag is asserted
  // AFTER the catch so a swallowed AssertionError cannot mask success.
  let zeroOwnerThrew = false;
  try {
    db.prepare(
      `INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind)
       VALUES (?, ?, 'location_profile')`
    ).run(TENANT, "item-1");
  } catch {
    zeroOwnerThrew = true;
  }
  assert.ok(zeroOwnerThrew, "zero owners should be rejected by the exactly-one-owner CHECK");

  // Two owners for location_profile should fail the same way.
  let twoOwnerThrew = false;
  try {
    db.prepare(
      `INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, location_id, building_id)
       VALUES (?, ?, 'location_profile', ?, ?)`
    ).run(TENANT, "item-1", "catskills", "building-a");
  } catch {
    twoOwnerThrew = true;
  }
  assert.ok(twoOwnerThrew, "two owners should be rejected by the exactly-one-owner CHECK");

  db.close();
});

// =====================
// 2. Payload validation (Zod)
// =====================

test("locationProfilePayloadSchema accepts valid payload", () => {
  const result = locationProfilePayloadSchema.safeParse({
    fullName: "Catskills Hotel",
    shortName: "catskills",
    addressLine1: "123 Main St",
    city: "Woodstock",
    state: "NY",
    postalCode: "12401",
    primaryPhone: "123-456-7890",
    frontDeskOperationsEmails: "ops@example.com",
    reservationsEmail: "reservations@example.com",
    salesEmail: "sales@example.com",
    generalEmail: "general@example.com",
    website: "https://example.com",
  });
  assert.ok(result.success, "valid location profile should pass Zod schema");
});

test("locationProfilePayloadSchema rejects non-http(s) URL", () => {
  const result = locationProfilePayloadSchema.safeParse({
    fullName: "Test",
    website: "not-a-valid-url",
  });
  assert.ok(result.success === false, "non-http(s) URL should be rejected");
});

test("locationProfilePayloadSchema rejects malformed email", () => {
  const result = locationProfilePayloadSchema.safeParse({
    fullName: "Test",
    frontDeskOperationsEmails: "not-an-email",
  });
  assert.ok(result.success === false, "malformed email should be rejected");
  if (result.error) {
    assert.ok(result.error.message.includes("must be an email address"));
  }
});

test("locationProfilePayloadSchema rejects oversized text", () => {
  const result = locationProfilePayloadSchema.safeParse({
    fullName: "A".repeat(301), // exceeds max of 300
  });
  assert.ok(result.success === false, "oversized fullName should be rejected");
});

test("buildingContentPayloadSchema accepts valid payload", () => {
  const result = buildingContentPayloadSchema.safeParse({
    name: "Building A",
    slug: "building-a",
    subheadline: "A subheadline",
    shortDescription: "Short description",
    longDescription: "A very long description",
    featureBenefits: "Feature benefits",
    sortOrder: 0,
    status: "draft",
  });
  assert.ok(result.success, "valid building content should pass Zod schema");
});

test("buildingContentPayloadSchema rejects missing name", () => {
  const result = buildingContentPayloadSchema.safeParse({
    slug: "building-a",
  });
  assert.ok(result.success === false, "missing name should be rejected");
});

test("buildingContentPayloadSchema rejects missing slug", () => {
  const result = buildingContentPayloadSchema.safeParse({
    name: "Building A",
  });
  assert.ok(result.success === false, "missing slug should be rejected");
});

test("buildingContentPayloadSchema rejects invalid status", () => {
  const result = buildingContentPayloadSchema.safeParse({
    name: "Building A",
    slug: "building-a",
    status: "invalid_status",
  });
  assert.ok(result.success === false, "invalid status should be rejected");
});

// =====================
// 3. Publish write-through
// =====================

test("publishing location_profile draft materializes profile columns", async () => {
  const db = makeDb();
  const api = d1(db);

  // Create a location_profile draft via the API path
  const id = await createdId(await createEditorDraft(ctx(db, {
    kind: "location_profile",
    slug: "catskills-profile",
    payload: {
      fullName: "Catskills Hotel",
      shortName: "catskills",
      addressLine1: "123 Main St",
      city: "Woodstock",
      state: "NY",
      postalCode: "12401",
      primaryPhone: "123-456-7890",
      frontDeskOperationsEmails: "ops@example.com",
      reservationsEmail: "reservations@example.com",
      salesEmail: "sales@example.com",
      generalEmail: "general@example.com",
      website: "https://example.com",
    },
    entityLink: { locationId: "catskills" },
  }), allowAdmin));

  // Publish it
  const published = await publishEditorItem(ctx(db, {}), id, allowAdmin);
  assert.equal(published.status, 200, "publish should succeed");

  // Check locations columns were materialized
  const location = db.prepare("SELECT full_name, short_name, city, state, postal_code FROM locations WHERE id='catskills'").get() as any;
  assert.ok(location, "locations row should exist");
  assert.equal(location.full_name, "Catskills Hotel");
  assert.equal(location.short_name, "catskills");
  assert.equal(location.city, "Woodstock");
  assert.equal(location.state, "NY");
  assert.equal(location.postal_code, "12401");

  // Check location_publications status
  const locPub = db.prepare("SELECT status FROM location_publications WHERE tenant_id=? AND location_id=?")
    .get(TENANT, "catskills") as any;
  assert.ok(locPub, "location_publications row should exist");
  assert.equal(locPub.status, "published");

  db.close();
});

test("publishing building_content draft materializes building columns", async () => {
  const db = makeDb();
  const api = d1(db);

  // Create a building_content draft via the API path
  const id = await createdId(await createEditorDraft(ctx(db, {
    kind: "building_content",
    slug: "building-a-draft",
    payload: {
      name: "Building A Updated",
      slug: "building-a",
      subheadline: "Updated subheadline",
      shortDescription: "Updated short description",
      longDescription: "Updated long description",
      featureBenefits: "Updated feature benefits",
      sortOrder: 1,
      status: "draft",
    },
    entityLink: { buildingId: "building-a" },
  }), allowAdmin));

  // Publish it
  const published = await publishEditorItem(ctx(db, {}), id, allowAdmin);
  assert.equal(published.status, 200, "publish should succeed");

  // Check buildings columns were materialized
  const building = db.prepare("SELECT name, slug, subheadline, short_description, long_description, feature_benefits, sort_order, status FROM buildings WHERE id='building-a'").get() as any;
  assert.ok(building, "buildings row should exist");
  assert.equal(building.name, "Building A Updated");
  assert.equal(building.subheadline, "Updated subheadline");
  assert.equal(building.short_description, "Updated short description");
  assert.equal(building.long_description, "Updated long description");
  assert.equal(building.feature_benefits, "Updated feature benefits");
  assert.equal(building.sort_order, 1);
  assert.equal(building.status, "published");

  db.close();
});

// =====================
// 4. Draft isolation
// =====================

test("saving a draft does NOT change canonical locations row", async () => {
  const db = makeDb();

  // Create a location_profile draft (no publish); assert the 201 + ids so a
  // rejected creation cannot make the isolation assertions pass trivially.
  const created = await createEditorDraft(ctx(db, {
    kind: "location_profile",
    slug: "draft-profile",
    payload: {
      fullName: "Original Name",
      shortName: "draft",
      addressLine1: "1 Original St",
      city: "Original",
      state: "OP",
      postalCode: "00000",
      primaryPhone: "000-000-0000",
      frontDeskOperationsEmails: "orig@example.com",
      reservationsEmail: "orig@example.com",
      salesEmail: "orig@example.com",
      generalEmail: "orig@example.com",
      website: "https://original.com",
    },
    entityLink: { locationId: "catskills" },
  }), allowAdmin);
  assert.equal(created.status, 201, "draft creation should return 201");
  const { id, revisionId } = await created.json() as { id: string; revisionId: string };
  assert.equal(typeof id, "string", "created draft should carry an id");
  assert.equal(typeof revisionId, "string", "created draft should carry a revisionId");

  // Canonical row untouched by creation.
  const before = db.prepare("SELECT full_name FROM locations WHERE id='catskills'").get() as any;
  assert.equal(before.full_name, "Catskills", "locations should have original name before any save");

  // Exercise the real draft-save path three times, chaining revision ids.
  let expectedRevisionId = revisionId;
  for (let i = 0; i < 3; i++) {
    const saved = await saveEditorDraft(ctx(db, {
      payload: {
        fullName: `Changed Name ${i}`,
        shortName: `draft-${i}`,
        addressLine1: `1 Changed St ${i}`,
        city: `Changed ${i}`,
        state: `OP${i}`,
        postalCode: `0000${i}`,
        primaryPhone: `000-000-000${i}`,
        frontDeskOperationsEmails: `changed${i}@example.com`,
        reservationsEmail: `changed${i}@example.com`,
        salesEmail: `changed${i}@example.com`,
        generalEmail: `changed${i}@example.com`,
        website: `https://changed${i}.com`,
      },
      expectedRevisionId,
    }), id, allowAdmin);
    assert.equal(saved.status, 200, `draft save ${i} should succeed`);
    const savedBody = await saved.json() as { revisionId: string; status: string };
    assert.equal(savedBody.status, "draft", "saved item stays a draft until publish");
    expectedRevisionId = savedBody.revisionId;

    // Canonical row still untouched: saves land in revisions only.
    const after = db.prepare("SELECT full_name FROM locations WHERE id='catskills'").get() as any;
    assert.equal(after.full_name, "Catskills", "locations full_name should not change on draft save");
  }

  db.close();
});

test("saving a draft does NOT change canonical buildings row", async () => {
  const db = makeDb();

  // Create a building_content draft (no publish); assert the 201 + ids so a
  // rejected creation cannot make the isolation assertions pass trivially.
  const created = await createEditorDraft(ctx(db, {
    kind: "building_content",
    slug: "draft-building",
    payload: {
      name: "Original Building",
      slug: "original-building",
      subheadline: "Original subheadline",
      shortDescription: "Original short",
      longDescription: "Original long",
      featureBenefits: "Original features",
      sortOrder: 0,
      status: "draft",
    },
    entityLink: { buildingId: "building-a" },
  }), allowAdmin);
  assert.equal(created.status, 201, "draft creation should return 201");
  const { id, revisionId } = await created.json() as { id: string; revisionId: string };
  assert.equal(typeof id, "string", "created draft should carry an id");
  assert.equal(typeof revisionId, "string", "created draft should carry a revisionId");

  // Canonical row untouched by creation.
  const before = db.prepare("SELECT name FROM buildings WHERE id='building-a'").get() as any;
  assert.equal(before.name, "Building A", "buildings should have original name before any save");

  // Exercise the real draft-save path three times, chaining revision ids.
  let expectedRevisionId = revisionId;
  for (let i = 0; i < 3; i++) {
    const saved = await saveEditorDraft(ctx(db, {
      payload: {
        name: `Changed Building ${i}`,
        slug: `changed-building-${i}`,
        subheadline: `Changed sub ${i}`,
        shortDescription: `Changed short ${i}`,
        longDescription: `Changed long ${i}`,
        featureBenefits: `Changed features ${i}`,
        sortOrder: i,
        status: "draft",
      },
      expectedRevisionId,
    }), id, allowAdmin);
    assert.equal(saved.status, 200, `draft save ${i} should succeed`);
    const savedBody = await saved.json() as { revisionId: string; status: string };
    assert.equal(savedBody.status, "draft", "saved item stays a draft until publish");
    expectedRevisionId = savedBody.revisionId;

    // Canonical row still untouched: saves land in revisions only.
    const after = db.prepare("SELECT name FROM buildings WHERE id='building-a'").get() as any;
    assert.equal(after.name, "Building A", "buildings name should not change on draft save");
  }

  db.close();
});

// =====================
// 5. Property scope
// =====================

test("cross-tenant composite FK rejection (0007): junction cannot bind another tenant's building", () => {
  const db = makeDb();

  // A building that lives in another tenant/property exists…
  db.exec("INSERT OR IGNORE INTO tenants (id, slug, name) VALUES ('other-tenant','other-tenant','Other')");
  db.exec("INSERT INTO locations (id, tenant_id, slug, name) VALUES ('other-loc','other-tenant','other-loc','Other')");
  db.exec("INSERT INTO buildings (id, tenant_id, name, slug, location_id, status) VALUES ('other-building','other-tenant','Other Building','other-building','other-loc','published')");
  db.exec("INSERT INTO room_type_groups (tenant_id, location_id, id, name, sort_order, section_status) VALUES ('urban-cowboy','catskills','alpine','Alpine',0,'designed')");

  // …but the composite FK (tenant_id, location_id, building_id) must reject
  // binding it into this tenant/property's group.
  let threw = false;
  try {
    db.prepare(
      `INSERT INTO room_type_group_buildings (tenant_id, location_id, group_id, building_id)
       VALUES (?, ?, ?, ?)`
    ).run(TENANT, "catskills", "alpine", "other-building");
  } catch {
    threw = true;
  }
  assert.ok(threw, "cross-tenant junction binding should fail the composite FK");

  db.close();
});

test("room_type_group_buildings FK with mismatched location fails (0007)", () => {
  const db = makeDb();

  // Seed the real parents so the failure is the location mismatch, not a
  // missing row: group-1 exists under other-location (satisfies the group
  // FK), while building-a lives under catskills (violates the building FK
  // (tenant_id, location_id, building_id) for location_id='other-location').
  db.exec("INSERT INTO locations (id, tenant_id, slug, name) VALUES ('other-location','urban-cowboy','other-location','Other Location')");
  db.exec("INSERT INTO room_type_groups (tenant_id, location_id, id, name, sort_order, section_status) VALUES ('urban-cowboy','other-location','group-1','Group 1',0,'designed')");

  let threw = false;
  try {
    db.prepare(
      `INSERT INTO room_type_group_buildings (tenant_id, location_id, group_id, building_id)
       VALUES (?, ?, ?, ?)`
    ).run(TENANT, "other-location", "group-1", "building-a");
  } catch {
    threw = true;
  }
  assert.ok(threw, "junction binding a building from another location should fail the composite FK");

  // Control: the same building binds cleanly under its own location.
  db.exec("INSERT INTO room_type_groups (tenant_id, location_id, id, name, sort_order, section_status) VALUES ('urban-cowboy','catskills','group-1','Group 1',0,'designed')");
  db.prepare(
    `INSERT INTO room_type_group_buildings (tenant_id, location_id, group_id, building_id)
     VALUES (?, ?, ?, ?)`
  ).run(TENANT, "catskills", "group-1", "building-a");

  db.close();
});

// =====================
// 6. Guest adapter published-only
// =====================

test("location_publications: only published locations are guest-visible (via the D1 guest adapter)", async () => {
  const db = makeDb();
  // Bind the catskills fixture to the single guest property key ("hotel") so
  // published-only filtering — not the unbound-skip — decides visibility.
  const env = {
    DB: d1(db),
    TENANT_ID: TENANT,
    CONTENT_SOURCE_LOCATIONS: "d1",
    WEBFLOW_LOCATION_ITEM_ID: "catskills",
  } as any;

  // Published: served by locationsD1Handler under the binding key.
  db.exec("INSERT INTO location_publications (tenant_id, location_id, status, state_source) VALUES ('urban-cowboy','catskills','published','editor')");
  const publishedResponse = await locationsOnRequestGet({ env });
  assert.equal(publishedResponse.status, 200);
  const publishedBody = await publishedResponse.json() as any;
  assert.equal(publishedBody.locations.hotel?.fullLocationName, "Catskills", "published location should be guest-visible");

  // Draft: the adapter must not serve it (falls back to empty Webflow guard).
  db.exec("UPDATE location_publications SET status='draft' WHERE location_id='catskills'");
  const draftBody = await (await locationsOnRequestGet({ env })).json() as any;
  assert.equal(draftBody.locations.hotel, undefined, "draft location must not be guest-visible");

  // Archived: likewise excluded.
  db.exec("UPDATE location_publications SET status='archived' WHERE location_id='catskills'");
  const archivedBody = await (await locationsOnRequestGet({ env })).json() as any;
  assert.equal(archivedBody.locations.hotel, undefined, "archived location must not be guest-visible");

  db.close();
});

test("buildings with status='published' are visible, draft/archived are not (via the D1 guest adapter)", async () => {
  const db = makeDb();

  db.exec("INSERT INTO room_type_groups (tenant_id, location_id, id, name, sort_order, section_status) VALUES ('urban-cowboy','catskills','alpine','Alpine',0,'designed')");
  // building-a is seeded by makeDb (draft) — publish it and bind it to the
  // alpine group. building-b (draft) and building-c (archived) get junction
  // rows too, so only the status filter can keep them out of the payload.
  db.exec("UPDATE buildings SET status='published' WHERE id='building-a'");
  db.exec("INSERT INTO room_type_group_buildings (tenant_id, location_id, group_id, building_id) VALUES ('urban-cowboy','catskills','alpine','building-a')");
  db.exec("INSERT INTO buildings (id, tenant_id, name, slug, location_id, status) VALUES ('building-b','urban-cowboy','Building B','building-b','catskills','draft')");
  db.exec("INSERT INTO buildings (id, tenant_id, name, slug, location_id, status) VALUES ('building-c','urban-cowboy','Building C','building-c','catskills','archived')");
  db.exec("INSERT INTO room_type_group_buildings (tenant_id, location_id, group_id, building_id) VALUES ('urban-cowboy','catskills','alpine','building-b')");
  db.exec("INSERT INTO room_type_group_buildings (tenant_id, location_id, group_id, building_id) VALUES ('urban-cowboy','catskills','alpine','building-c')");

  const response = await buildingsOnRequestGet({
    env: { DB: d1(db), TENANT_ID: TENANT, CONTENT_SOURCE_BUILDINGS: "d1" } as any,
  });
  assert.equal(response.status, 200);
  const body = await response.json() as any;
  assert.deepEqual(Object.keys(body.buildings).sort(), ["alpine"], "only the published building's group should be guest-visible");
  assert.equal(body.buildings.alpine?.id, "building-a", "published building should be served");
  assert.equal(body.buildings.alpine?.name, "Building A");

  db.close();
});

// =====================
// 7. No building policy assignments
// =====================

test("building write-through never writes room-type policy assignments", async () => {
  const db = makeDb();

  const assignmentsBefore = (db.prepare("SELECT COUNT(*) AS n FROM policy_assignments").get() as any).n;
  const policiesBefore = (db.prepare("SELECT COUNT(*) AS n FROM policies").get() as any).n;

  // Draft-staging payload: status must not reach canonical data on publish.
  const payload = JSON.stringify({
    name: "Test Building",
    slug: "test-building",
    subheadline: "A subheadline",
    shortDescription: "Short",
    longDescription: "Long",
    featureBenefits: "Features",
    sortOrder: 0,
    status: "draft",
  });

  const result = await buildingWriteThrough(d1(db), TENANT, "building-a", payload);
  assert.ok(!("error" in result), "building write-through should succeed");
  if ("error" in result) return;
  for (const statement of result.statements) {
    db.prepare(statement.sql).run(...statement.params);
  }

  const assignmentsAfter = (db.prepare("SELECT COUNT(*) AS n FROM policy_assignments").get() as any).n;
  const policiesAfter = (db.prepare("SELECT COUNT(*) AS n FROM policies").get() as any).n;
  assert.equal(assignmentsAfter, assignmentsBefore,
    "policy_assignments must be unchanged by a building write-through (BUILD-01)");
  assert.equal(policiesAfter, policiesBefore, "policies must be unchanged by a building write-through");

  const building = db.prepare("SELECT status FROM buildings WHERE id='building-a'").get() as any;
  assert.equal(building.status, "published", "publish write-through canonicalizes status to published");

  db.close();
});

// =====================
// 8. Archive
// =====================

test("archiving a location editor item sets canonical status archived", async () => {
  const db = makeDb();

  // Create a location_profile draft and publish it
  const id = await createdId(await createEditorDraft(ctx(db, {
    kind: "location_profile",
    slug: "arch-location",
    payload: { fullName: "To Be Archived" },
    entityLink: { locationId: "catskills" },
  }), allowAdmin));
  const published = await publishEditorItem(ctx(db, {}), id, allowAdmin);
  assert.equal(published.status, 200, "publish should succeed");

  // Verify it's published
  const locPub = db.prepare("SELECT status FROM location_publications WHERE tenant_id=? AND location_id=?")
    .get(TENANT, "catskills") as any;
  assert.equal(locPub.status, "published");

  // Archive it via the API path
  const archived = await archiveEditorItem(ctx(db, {}), id, allowAdmin);
  assert.equal(archived.status, 200, "archive should succeed");

  // Check canonical status is archived
  const item = db.prepare("SELECT status FROM content_items WHERE id=?").get(id) as any;
  assert.equal(item.status, "archived", "content item status should be archived");
  const locPubAfter = db.prepare("SELECT status FROM location_publications WHERE tenant_id=? AND location_id=?")
    .get(TENANT, "catskills") as any;
  assert.equal(locPubAfter.status, "archived", "location_publications should be archived");

  db.close();
});

test("archiving a building editor item sets canonical status archived", async () => {
  const db = makeDb();

  // Create a building_content draft and publish it
  const id = await createdId(await createEditorDraft(ctx(db, {
    kind: "building_content",
    slug: "arch-building",
    payload: { name: "To Be Archived", slug: "building-a", status: "draft" },
    entityLink: { buildingId: "building-a" },
  }), allowAdmin));
  const published = await publishEditorItem(ctx(db, {}), id, allowAdmin);
  assert.equal(published.status, 200, "publish should succeed");

  // Verify it's published
  const building = db.prepare("SELECT status FROM buildings WHERE id='building-a'").get() as any;
  assert.equal(building.status, "published");

  // Archive it via the API path
  const archived = await archiveEditorItem(ctx(db, {}), id, allowAdmin);
  assert.equal(archived.status, 200, "archive should succeed");

  // Check canonical status is archived
  const item = db.prepare("SELECT status FROM content_items WHERE id=?").get(id) as any;
  assert.equal(item.status, "archived", "content item status should be archived");

  // Check buildings status
  const buildingAfter = db.prepare("SELECT status FROM buildings WHERE id='building-a'").get() as any;
  assert.equal(buildingAfter.status, "archived", "buildings status should be archived");

  db.close();
});

// =====================
// 7. Guest route regressions: D1 before Webflow guard; KV failure fallback
// =====================

test("locations D1 mode serves published D1 locations without Webflow credentials", async () => {
  const db = makeDb();
  db.exec("INSERT INTO location_publications (tenant_id, location_id, status, state_source) VALUES ('urban-cowboy','catskills','published','editor')");

  const response = await locationsOnRequestGet({
    env: {
      DB: d1(db),
      TENANT_ID: TENANT,
      CONTENT_SOURCE_LOCATIONS: "d1",
      // Bind the fixture to the guest property key ("hotel"); unbound
      // published locations are skipped for Webflow parity.
      WEBFLOW_LOCATION_ITEM_ID: "catskills",
    } as any,
  });
  assert.equal(response.status, 200);
  const body = await response.json() as any;
  assert.equal(body.locations.hotel?.fullLocationName, "Catskills");

  db.close();
});

test("buildings D1 mode serves published D1 buildings without Webflow credentials", async () => {
  const db = makeDb();
  db.exec("UPDATE buildings SET status='published', subheadline='Alpine sub' WHERE id='building-a'");
  db.exec("INSERT INTO room_type_groups (tenant_id, location_id, id, name, sort_order, section_status) VALUES ('urban-cowboy','catskills','alpine','Alpine',0,'designed')");
  db.exec("INSERT INTO room_type_group_buildings (tenant_id, location_id, group_id, building_id) VALUES ('urban-cowboy','catskills','alpine','building-a')");

  const response = await buildingsOnRequestGet({
    env: { DB: d1(db), TENANT_ID: TENANT, CONTENT_SOURCE_BUILDINGS: "d1" } as any,
  });
  assert.equal(response.status, 200);
  const body = await response.json() as any;
  assert.equal(body.buildings.alpine?.name, "Building A");
  assert.equal(body.buildings.alpine?.subheading, "Alpine sub");

  db.close();
});

test("locations Webflow mode survives failing KV read/write and serves the second request from memory", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    return new Response(JSON.stringify({
      items: [{
        id: "loc-item-1",
        isArchived: false,
        isDraft: false,
        fieldData: {
          "full-location-name": "KV Lodge",
          "enable-demo-engine": false,
          "enable-event-dates-quick-selection": false,
          "production-layout": "card",
          "demo-layout": "card",
          "enable-feature-section": true,
          "feature-icon-1": { url: "https://cdn.example.com/icon.svg" },
          "feature-headline-1": "H1",
          "feature-paragraph-1": "P1",
          "feature-icon-2": null,
          "feature-headline-2": "",
          "feature-paragraph-2": "",
          "feature-icon-3": null,
          "feature-headline-3": "",
          "feature-paragraph-3": "",
        },
      }],
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as any;
  try {
    const env = {
      WEBFLOW_CMS_API_TOKEN: "test-token",
      WEBFLOW_LOCATION_COLLECTION_ID: "kv-loc-test-coll",
      WEBFLOW_LOCATION_ITEM_ID: "loc-item-1",
      WEBFLOW_CONTENT_CACHE: {
        get: async () => { throw new Error("kv read down"); },
        put: async () => { throw new Error("kv write down"); },
      },
    } as any;
    const first = await locationsOnRequestGet({ env });
    assert.equal(first.status, 200);
    const firstBody = await first.json() as any;
    assert.equal(firstBody.locations.hotel?.fullLocationName, "KV Lodge");

    const second = await locationsOnRequestGet({ env });
    assert.equal(second.status, 200);
    const secondBody = await second.json() as any;
    assert.equal(secondBody.locations.hotel?.fullLocationName, "KV Lodge");
    assert.equal(fetchCalls, 1, "second request must come from the in-memory cache, not a refetch");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("buildings Webflow mode works with absent KV and serves the second request from memory", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async (input: any) => {
    fetchCalls += 1;
    const url = String(input);
    const items = url.includes("kv-bld-test-coll")
      ? [{ id: "b1", isArchived: false, isDraft: false, fieldData: { slug: "alpine-haus", name: "Alpine Haus", subheadline: "Sub" } }]
      : [];
    return new Response(JSON.stringify({ items }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as any;
  try {
    const env = {
      WEBFLOW_CMS_API_TOKEN: "test-token",
      WEBFLOW_BUILDING_COLLECTION_ID: "kv-bld-test-coll",
      WEBFLOW_AMENITY_COLLECTION_ID: "kv-pol-test-coll",
    } as any;
    const first = await buildingsOnRequestGet({ env });
    assert.equal(first.status, 200);
    const firstBody = await first.json() as any;
    assert.equal(firstBody.buildings.alpine?.name, "Alpine Haus");

    const second = await buildingsOnRequestGet({ env });
    assert.equal(second.status, 200);
    const secondBody = await second.json() as any;
    assert.equal(secondBody.buildings.alpine?.name, "Alpine Haus");
    assert.equal(fetchCalls, 2, "second request must come from the in-memory cache (one refresh = two collection fetches)");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// =====================
// 8. Partial-publish COALESCE + published-only building policies (PR #566 review)
// =====================

test("publishing a partial building payload preserves omitted canonical fields", async () => {
  const db = makeDb();
  db.exec("UPDATE buildings SET subheadline='Keep this sub', short_description='Keep short', sort_order=7 WHERE id='building-a'");

  const id = await createdId(await createEditorDraft(ctx(db, {
    kind: "building_content",
    slug: "building-partial-draft",
    payload: { name: "Building A Renamed", slug: "building-a" },
    entityLink: { buildingId: "building-a" },
  }), allowAdmin));

  const published = await publishEditorItem(ctx(db, {}), id, allowAdmin);
  assert.equal(published.status, 200, "partial publish should succeed");

  const building = db.prepare("SELECT name, subheadline, short_description, sort_order, status FROM buildings WHERE id='building-a'").get() as any;
  assert.equal(building.name, "Building A Renamed");
  assert.equal(building.subheadline, "Keep this sub", "omitted subheadline must survive a partial publish");
  assert.equal(building.short_description, "Keep short", "omitted short_description must survive a partial publish");
  assert.equal(building.sort_order, 7, "omitted sortOrder must not reset to 0");
  assert.equal(building.status, "published");

  db.close();
});

test("publishing a partial location_profile payload preserves omitted profile columns", async () => {
  const db = makeDb();
  db.exec("UPDATE locations SET website='https://keep-me.example.com', city='Woodstock' WHERE id='catskills'");

  const id = await createdId(await createEditorDraft(ctx(db, {
    kind: "location_profile",
    slug: "catskills-partial-draft",
    payload: { fullName: "Renamed Lodge" },
    entityLink: { locationId: "catskills" },
  }), allowAdmin));

  const published = await publishEditorItem(ctx(db, {}), id, allowAdmin);
  assert.equal(published.status, 200, "partial publish should succeed");

  const location = db.prepare("SELECT full_name, website, city FROM locations WHERE id='catskills'").get() as any;
  assert.equal(location.full_name, "Renamed Lodge");
  assert.equal(location.website, "https://keep-me.example.com", "omitted website must survive a partial publish");
  assert.equal(location.city, "Woodstock", "omitted city must survive a partial publish");

  db.close();
});

test("building policy[] excludes policies from unpublished room types (via the D1 guest adapter)", async () => {
  const db = makeDb();

  db.exec("INSERT INTO room_type_groups (tenant_id, location_id, id, name, sort_order, section_status) VALUES ('urban-cowboy','catskills','alpine','Alpine',0,'designed')");
  db.exec("UPDATE buildings SET status='published' WHERE id='building-a'");
  db.exec("INSERT INTO room_type_group_buildings (tenant_id, location_id, group_id, building_id) VALUES ('urban-cowboy','catskills','alpine','building-a')");
  db.exec("UPDATE room_types SET building_id='building-a' WHERE id='room-a'");
  db.exec("INSERT INTO policies (id, tenant_id, type_id, name, slug, active) VALUES ('policy-1','urban-cowboy','room_type','Pet Policy','pet_policy',1)");
  db.exec("INSERT INTO policy_assignments (id, tenant_id, room_type_id, policy_id, policy_type_id, display_order) VALUES ('assign-1','urban-cowboy','room-a','policy-1','room_type',0)");
  db.exec("INSERT INTO room_type_publications (tenant_id, room_type_id, status) VALUES ('urban-cowboy','room-a','draft')");

  const env = { DB: d1(db), TENANT_ID: TENANT, CONTENT_SOURCE_BUILDINGS: "d1" } as any;

  // Draft room type: its policies must not leak into the published building.
  const draftBody = await (await buildingsOnRequestGet({ env })).json() as any;
  assert.deepEqual(draftBody.buildings.alpine?.policy, [], "draft room type's policies must not reach the guest payload");

  // Published room type: the policy is served (slug_name is generated).
  db.exec("UPDATE room_type_publications SET status='published' WHERE room_type_id='room-a'");
  const publishedBody = await (await buildingsOnRequestGet({ env })).json() as any;
  assert.equal(publishedBody.buildings.alpine?.policy?.[0]?.name, "Pet Policy", "published room type's policies should be served");
  assert.equal(publishedBody.buildings.alpine?.policy?.[0]?.slug, "pet_policy");

  db.close();
});

test("building policy[] applies guest-safe assignment rules (enabled, member-only, booking window; stay is context-free)", async () => {
  const db = makeDb();
  const day = (offset: number) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0, 10);
  };

  db.exec("INSERT INTO room_type_groups (tenant_id, location_id, id, name, sort_order, section_status) VALUES ('urban-cowboy','catskills','alpine','Alpine',0,'designed')");
  db.exec("UPDATE buildings SET status='published' WHERE id='building-a'");
  db.exec("INSERT INTO room_type_group_buildings (tenant_id, location_id, group_id, building_id) VALUES ('urban-cowboy','catskills','alpine','building-a')");
  db.exec("UPDATE room_types SET building_id='building-a' WHERE id='room-a'");
  db.exec("INSERT INTO room_type_publications (tenant_id, room_type_id, status) VALUES ('urban-cowboy','room-a','published')");

  const policies: Array<[string, string, Record<string, unknown>]> = [
    // [id, name, assignment fields]
    ["pol-current", "Current Booking Policy", { booking_start_date: day(-1), booking_end_date: day(1) }],
    ["pol-disabled", "Disabled Policy", { enabled: 0 }],
    ["pol-member", "Member Only Policy", { member_only: 1 }],
    ["pol-future", "Future Booking Policy", { booking_start_date: day(1) }],
    ["pol-past", "Past Booking Policy", { booking_end_date: day(-1) }],
    ["pol-ended-today", "Ended Earlier Today Policy", { booking_start_date: day(-1), booking_end_date: day(0), booking_end_time: "00:00" }],
    ["pol-starts-today", "Starts Today Policy", { booking_start_date: day(0), booking_start_time: "00:00" }],
    ["pol-stay-future", "Future Stay Policy", { stay_start_date: day(7), stay_end_date: day(9) }],
    ["pol-stay-past", "Past Stay Policy", { stay_start_date: day(-9), stay_end_date: day(-7) }],
  ];
  policies.forEach(([id, name], index) => {
    db.prepare("INSERT INTO policies (id, tenant_id, type_id, name, slug, active) VALUES (?1,'urban-cowboy','room_type',?2,?3,1)")
      .run(id, name, id.replaceAll("-", "_"));
    const fields = policies[index][2];
    const columns = Object.keys(fields);
    db.prepare(
      `INSERT INTO policy_assignments (id, tenant_id, room_type_id, policy_id, policy_type_id, display_order, override_priority${columns.length ? ", " + columns.join(", ") : ""})
       VALUES ('assign-${id}','urban-cowboy','room-a',?1,'room_type',?2,?3${columns.length ? ", " + columns.map(() => "?").join(", ") : ""})`,
    ).run(id, index, index + 1, ...columns.map((column) => fields[column]));
  });

  const env = { DB: d1(db), TENANT_ID: TENANT, CONTENT_SOURCE_BUILDINGS: "d1" } as any;
  const body = await (await buildingsOnRequestGet({ env })).json() as any;
  const names = (body.buildings.alpine?.policy ?? []).map((policy: any) => policy.name);
  assert.deepEqual(names, [
    "Current Booking Policy",
    "Starts Today Policy",
    "Future Stay Policy",
    "Past Stay Policy",
  ]);

  db.close();
});

// =====================
// 9. Scoped-principal lifecycle, scope binding, composite FKs, multiplicity (review round 2)
// =====================

const catskillsOnly: Authorize = async (_request, _env, role) =>
  role === "admin"
    ? ({ ...principal, authorizedProperties: ["catskills"] } as any)
    : new Response(JSON.stringify({ error: "forbidden" }), { status: 403 });

test("restricted principal can create and publish a location_profile for a granted property", async () => {
  const db = makeDb();

  const id = await createdId(await createEditorDraft(ctx(db, {
    kind: "location_profile",
    slug: "catskills-restricted-profile",
    payload: { fullName: "Restricted Rename" },
    entityLink: { locationId: "catskills" },
  }), catskillsOnly));

  // The item scope is derived from the entity link at create time.
  const item = db.prepare("SELECT location_id FROM content_items WHERE id=?").get(id) as any;
  assert.equal(item.location_id, "catskills", "item scope derives from the linked location");

  const published = await publishEditorItem(ctx(db, {}), id, catskillsOnly);
  assert.equal(published.status, 200, "granted property publish should succeed");

  const location = db.prepare("SELECT full_name FROM locations WHERE id='catskills'").get() as any;
  assert.equal(location.full_name, "Restricted Rename");

  db.close();
});

test("restricted principal can create, save, and publish building_content for a granted building", async () => {
  const db = makeDb();

  const created = await createEditorDraft(ctx(db, {
    kind: "building_content",
    slug: "building-restricted-draft",
    payload: { name: "Restricted Building", slug: "building-a" },
    entityLink: { buildingId: "building-a" },
  }), catskillsOnly);
  assert.equal(created.status, 201, "granted building create should succeed");
  const { id, revisionId } = await created.json() as { id: string; revisionId: string };

  const saved = await saveEditorDraft(ctx(db, {
    payload: { name: "Restricted Building v2", slug: "building-a" },
    expectedRevisionId: revisionId,
  }), id, catskillsOnly);
  assert.equal(saved.status, 200, "granted building draft save should succeed");

  const published = await publishEditorItem(ctx(db, {}), id, catskillsOnly);
  assert.equal(published.status, 200, "granted building publish should succeed");

  const building = db.prepare("SELECT name, status FROM buildings WHERE id='building-a'").get() as any;
  assert.equal(building.name, "Restricted Building v2");
  assert.equal(building.status, "published");

  db.close();
});

test("restricted principal is denied for other properties and non-COW-150 kinds", async () => {
  const db = makeDb();
  db.exec("INSERT INTO locations (id, tenant_id, slug, name, full_name) VALUES ('denver','urban-cowboy','denver','Denver','Denver')");

  // Create for an ungranted property: denied at the entity-link scope check.
  const deniedCreate = await createEditorDraft(ctx(db, {
    kind: "location_profile",
    slug: "denver-restricted-profile",
    payload: { fullName: "Denver Rename" },
    entityLink: { locationId: "denver" },
  }), catskillsOnly);
  assert.equal(deniedCreate.status, 403, "ungranted property create must be denied");

  // Non-COW-150 kinds stay portfolio-only for restricted principals.
  const deniedKind = await createEditorDraft(ctx(db, {
    kind: "rate_card",
    slug: "restricted-rate",
    payload: {},
    entityLink: { rateId: "rate-1" },
  }), catskillsOnly);
  assert.equal(deniedKind.status, 403, "restricted principals must not create non-scoped kinds");

  // A portfolio-created denver profile cannot be published by the restricted
  // principal (per-item grant check on the lifecycle).
  const denverId = await createdId(await createEditorDraft(ctx(db, {
    kind: "location_profile",
    slug: "denver-profile",
    payload: { fullName: "Denver Profile" },
    entityLink: { locationId: "denver" },
  }), allowAdmin));
  const deniedPublish = await publishEditorItem(ctx(db, {}), denverId, catskillsOnly);
  assert.equal(deniedPublish.status, 403, "ungranted property publish must be denied");

  db.close();
});

test("create rejects an explicit item location that disagrees with the entity owner", async () => {
  const db = makeDb();
  db.exec("INSERT INTO locations (id, tenant_id, slug, name, full_name) VALUES ('denver','urban-cowboy','denver','Denver','Denver')");

  const mismatchedProfile = await createEditorDraft(ctx(db, {
    kind: "location_profile",
    slug: "mismatched-profile",
    locationId: "catskills",
    payload: { fullName: "Mismatch" },
    entityLink: { locationId: "denver" },
  }), allowAdmin);
  assert.equal(mismatchedProfile.status, 400, "profile scope must equal the linked location");

  const mismatchedBuilding = await createEditorDraft(ctx(db, {
    kind: "building_content",
    slug: "mismatched-building",
    locationId: "denver",
    payload: { name: "Mismatch Building", slug: "building-a" },
    entityLink: { buildingId: "building-a" },
  }), allowAdmin);
  assert.equal(mismatchedBuilding.status, 400, "building scope must equal the building's location");

  db.close();
});

test("editorial_entity_links composite FKs reject cross-tenant owners (direct SQL)", () => {
  const db = makeDb();
  db.exec("INSERT INTO tenants (id, slug, name) VALUES ('tenant-b','tenant-b','Tenant B')");
  db.exec("INSERT INTO locations (id, tenant_id, slug, name) VALUES ('loc-b','tenant-b','loc-b','Loc B')");
  db.exec("INSERT INTO buildings (id, tenant_id, name, slug, location_id, status) VALUES ('building-b','tenant-b','B Building','b-building','loc-b','published')");
  db.prepare(`INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES (?, ?, 'catskills', 'location_profile', 'item-a', 'draft')`).run("item-a", TENANT);
  db.prepare(`INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES (?, ?, 'catskills', 'building_content', 'item-b', 'draft')`).run("item-b", TENANT);

  let locationThrew = false;
  try {
    db.prepare(
      `INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, location_id)
       VALUES (?, ?, 'location_profile', 'loc-b')`
    ).run(TENANT, "item-a");
  } catch {
    locationThrew = true;
  }
  assert.ok(locationThrew, "cross-tenant location owner must fail the composite FK");

  let buildingThrew = false;
  try {
    db.prepare(
      `INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, building_id)
       VALUES (?, ?, 'building_content', 'building-b')`
    ).run(TENANT, "item-b");
  } catch {
    buildingThrew = true;
  }
  assert.ok(buildingThrew, "cross-tenant building owner must fail the composite FK");

  // Control: same-tenant owners insert cleanly.
  db.prepare(
    `INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, location_id)
     VALUES (?, ?, 'location_profile', 'catskills')`
  ).run(TENANT, "item-a");
  db.prepare(
    `INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, building_id)
     VALUES (?, ?, 'building_content', 'building-a')`
  ).run(TENANT, "item-b");

  db.close();
});

test("a building linked to multiple groups is emitted under each group key", async () => {
  const db = makeDb();
  db.exec("UPDATE buildings SET status='published' WHERE id='building-a'");
  db.exec("INSERT INTO room_type_groups (tenant_id, location_id, id, name, sort_order, section_status) VALUES ('urban-cowboy','catskills','alpine','Alpine',0,'designed')");
  db.exec("INSERT INTO room_type_groups (tenant_id, location_id, id, name, sort_order, section_status) VALUES ('urban-cowboy','catskills','walden','Walden',1,'designed')");
  db.exec("INSERT INTO room_type_group_buildings (tenant_id, location_id, group_id, building_id) VALUES ('urban-cowboy','catskills','alpine','building-a')");
  db.exec("INSERT INTO room_type_group_buildings (tenant_id, location_id, group_id, building_id) VALUES ('urban-cowboy','catskills','walden','building-a')");

  const body = await (await buildingsOnRequestGet({
    env: { DB: d1(db), TENANT_ID: TENANT, CONTENT_SOURCE_BUILDINGS: "d1" } as any,
  })).json() as any;
  assert.equal(body.buildings.alpine?.id, "building-a");
  assert.equal(body.buildings.walden?.id, "building-a");
  assert.equal(body.buildings.alpine?.groupKey, "alpine");
  assert.equal(body.buildings.walden?.groupKey, "walden");

  db.close();
});

/** Wrap the test D1 shim so a simulated concurrent write commits immediately
 * before the handler's atomic batch — i.e. after the handler read state but
 * before its CAS assertion — giving a deterministic interleaving. */
function d1WithInterleave(db: DatabaseSync, beforeBatch: (raw: DatabaseSync) => void): any {
  const base = d1(db);
  let injected = false;
  return {
    prepare: base.prepare,
    async batch(statements: Array<{ sql: string; params: unknown[] }>) {
      if (!injected) {
        injected = true;
        beforeBatch(db);
      }
      return base.batch(statements);
    },
  };
}

function ctxWithDb(db: any, body?: unknown): EditorCtx {
  return {
    request: new Request("https://example.test/api/content/editor/items", body === undefined ? {} : {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    env: { DB: db } as any,
    waitUntil: () => {},
  };
}

test("restricted principal listing sees only permitted kinds", async () => {
  const db = makeDb();
  // A portfolio-only kind at the same property, created outside the restricted
  // principal's reach.
  db.prepare(`INSERT INTO content_items (id,tenant_id,location_id,kind,slug,status) VALUES ('site-item','urban-cowboy','catskills','site_settings','site-settings','draft')`).run();
  // A permitted COW-150 item at the same property.
  await createdId(await createEditorDraft(ctx(db, {
    kind: "location_profile", slug: "restricted-list-profile",
    payload: { fullName: "Listed" }, entityLink: { locationId: "catskills" },
  }), allowAdmin));

  const response = await listEditorItems({
    request: new Request("https://example.test/api/content/editor/items?location=catskills"),
    env: { DB: d1(db) } as any,
    waitUntil: () => {},
  }, catskillsOnly);
  assert.equal(response.status, 200);
  const kinds = ((await response.json() as any).items as any[]).map((i) => i.kind);
  assert.deepEqual(kinds.sort(), ["location_profile"], "only permitted kinds should be listed for a restricted principal");
  assert.ok(!kinds.includes("site_settings"), "portfolio-only kinds must not be enumerable");

  db.close();
});

test("COPY-03: only features linked through the property's settings section are guest-visible", async () => {
  const db = makeDb();
  const scope = "'urban-cowboy','catskills'";
  db.exec("INSERT INTO location_publications (tenant_id, location_id, status, state_source) VALUES ('urban-cowboy','catskills','published','editor')");

  // A published site_settings item and a revision with feature section enabled.
  db.exec(`INSERT INTO content_items (id,tenant_id,location_id,kind,slug,status,current_revision_id) VALUES ('settings-1',${scope},'site_settings','site-settings','published','settings-1-r1')`);
  db.prepare("INSERT INTO content_revisions (id,content_item_id,revision,payload_json,created_by) VALUES (?,?,1,?,'test')")
    .run("settings-1-r1", "settings-1", JSON.stringify({ enableFeatureSection: true, productionLayout: "card", demoLayout: "card" }));

  // A section explicitly linked to the settings item.
  db.exec(`INSERT INTO content_sections (tenant_id,location_id,id,slug,name,settings_content_id,setting_key) VALUES ('urban-cowboy','catskills','feature-section:catskills','feature-section','Feature Section','settings-1','enableFeatureSection')`);

  // Two published location_feature items: one linked, one not.
  for (const slug of ["feature-1", "feature-2"]) {
    db.exec(`INSERT INTO content_items (id,tenant_id,location_id,kind,slug,status,current_revision_id) VALUES ('${slug}',${scope},'location_feature','${slug}','published','${slug}-r1')`);
    db.prepare("INSERT INTO content_revisions (id,content_item_id,revision,payload_json,created_by) VALUES (?,?,1,?,'test')")
      .run(`${slug}-r1`, slug, JSON.stringify({ displayOrder: slug === "feature-1" ? 1 : 2, headline: slug === "feature-1" ? "Linked feature" : "Unlinked feature", paragraph: "P" }));
  }
  db.exec("INSERT INTO content_section_items (tenant_id,location_id,section_id,content_item_id) VALUES ('urban-cowboy','catskills','feature-section:catskills','feature-1')");

  const body = await (await locationsOnRequestGet({
    env: {
      DB: d1(db), TENANT_ID: TENANT, CONTENT_SOURCE_LOCATIONS: "d1",
      WEBFLOW_LOCATION_ITEM_ID: "catskills",
    } as any,
  })).json() as any;

  assert.ok(body.locations.hotel, "catskills should be guest-visible via the binding");
  const features = body.locations.hotel.features ?? [];
  assert.equal(features.length, 1, "only the section-linked feature should be guest-visible");
  assert.equal(features[0].headline, "Linked feature");
  assert.ok(!JSON.stringify(features).includes("Unlinked feature"), "unlinked feature must not leak");

  db.close();
});

test("direct SQL rejects same-tenant cross-property owner mismatches", () => {
  const db = makeDb();
  db.exec("INSERT INTO locations (id, tenant_id, slug, name) VALUES ('denver','urban-cowboy','denver','Denver')");
  db.exec("INSERT INTO buildings (id, tenant_id, name, slug, location_id, status) VALUES ('building-b','urban-cowboy','B Building','b','denver','draft')");
  // One item scoped to catskills, one to denver (the correct owner for building-b).
  db.prepare(`INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES ('item-loc','urban-cowboy','catskills','location_profile','item-loc','draft')`).run();
  db.prepare(`INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES ('item-bld','urban-cowboy','catskills','building_content','item-bld','draft')`).run();

  let locThrew = false;
  try {
    db.prepare(`INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, location_id) VALUES ('urban-cowboy','item-loc','location_profile','denver')`).run();
  } catch { locThrew = true; }
  assert.ok(locThrew, "same-tenant cross-property location owner must fail the scope trigger");

  let bldThrew = false;
  try {
    db.prepare(`INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, building_id) VALUES ('urban-cowboy','item-bld','building_content','building-b')`).run();
  } catch { bldThrew = true; }
  assert.ok(bldThrew, "same-tenant cross-property building owner must fail the scope trigger");

  // Updating the item's scope afterwards must also be rejected.
  db.prepare(`INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES ('item-ok','urban-cowboy','catskills','location_profile','item-ok','draft')`).run();
  db.prepare(`INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, location_id) VALUES ('urban-cowboy','item-ok','location_profile','catskills')`).run();
  let updateThrew = false;
  try {
    db.prepare("UPDATE content_items SET location_id='denver' WHERE id='item-ok'").run();
  } catch { updateThrew = true; }
  assert.ok(updateThrew, "changing an item's scope away from its owner must fail the trigger");

  db.close();
});

test("scope triggers cannot be bypassed by a kind-only update or building re-scope", () => {
  const db = makeDb();
  db.exec("INSERT INTO locations (id, tenant_id, slug, name) VALUES ('denver','urban-cowboy','denver','Denver')");
  db.prepare(`INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES ('item-kind','urban-cowboy','catskills','amenity_content','item-kind','draft')`).run();
  // A non-COW-150 kind may carry a location_id in the link; flipping only the
  // kind must still run the scope check.
  db.prepare(`INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, location_id) VALUES ('urban-cowboy','item-kind','amenity_content','denver')`).run();

  let kindThrew = false;
  try {
    db.prepare("UPDATE editorial_entity_links SET kind='location_profile' WHERE content_item_id='item-kind'").run();
  } catch { kindThrew = true; }
  assert.ok(kindThrew, "kind-only update must not bypass the location scope guard");

  // A building_content item linked to building-a; re-scoping the building
  // itself must be rejected.
  db.prepare(`INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES ('item-bld','urban-cowboy','catskills','building_content','item-bld','draft')`).run();
  db.prepare(`INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, building_id) VALUES ('urban-cowboy','item-bld','building_content','building-a')`).run();

  let buildingThrew = false;
  try {
    db.prepare("UPDATE buildings SET location_id='denver' WHERE id='building-a'").run();
  } catch { buildingThrew = true; }
  assert.ok(buildingThrew, "re-scoping a linked building must fail the scope trigger");

  db.close();
});

test("archiving a never-published draft leaves canonical data untouched", async () => {
  const db = makeDb();
  db.exec("UPDATE buildings SET status='published', subheadline='Live copy' WHERE id='building-a'");
  db.exec("UPDATE locations SET website='https://live.example.com' WHERE id='catskills'");

  const locationId = await createdId(await createEditorDraft(ctx(db, {
    kind: "location_profile", slug: "unpublished-location-archive",
    payload: { fullName: "Draft only" }, entityLink: { locationId: "catskills" },
  }), allowAdmin));
  const buildingId = await createdId(await createEditorDraft(ctx(db, {
    kind: "building_content", slug: "unpublished-building-archive",
    payload: { name: "Draft building", slug: "building-a" }, entityLink: { buildingId: "building-a" },
  }), allowAdmin));

  assert.equal((await archiveEditorItem(ctx(db, {}), locationId, allowAdmin)).status, 200);
  assert.equal((await archiveEditorItem(ctx(db, {}), buildingId, allowAdmin)).status, 200);

  assert.equal((db.prepare("SELECT status FROM location_publications WHERE tenant_id=? AND location_id='catskills'").get(TENANT) as any)?.status, undefined,
    "a never-published draft must not create an archived publication sidecar");
  assert.equal((db.prepare("SELECT website FROM locations WHERE id='catskills'").get() as any).website, "https://live.example.com");
  const building = db.prepare("SELECT status, subheadline FROM buildings WHERE id='building-a'").get() as any;
  assert.equal(building.status, "published", "archiving a draft must not archive the live building");
  assert.equal(building.subheadline, "Live copy");

  db.close();
});

test("one editor item per owner: a second profile/building editor is rejected", async () => {
  const db = makeDb();
  // A first location_profile for catskills is fine.
  await createdId(await createEditorDraft(ctx(db, {
    kind: "location_profile", slug: "first-profile",
    payload: { fullName: "First" }, entityLink: { locationId: "catskills" },
  }), allowAdmin));

  // A second profile for the same location under a different slug must be
  // rejected by the unique reverse-owner index.
  const second = await createEditorDraft(ctx(db, {
    kind: "location_profile", slug: "second-profile",
    payload: { fullName: "Second" }, entityLink: { locationId: "catskills" },
  }), allowAdmin);
  assert.equal(second.status, 409, "second editor for the same location must conflict");

  // Direct SQL cannot bypass the reverse-owner unique index either.
  db.prepare(`INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES ('direct-item','urban-cowboy','catskills','building_content','direct-item','draft')`).run();
  let threw = false;
  try {
    db.prepare(`INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, building_id) VALUES ('urban-cowboy','direct-item','building_content','building-a')`).run();
  } catch { threw = true; }
  assert.equal(threw, false, "first building_content owner link should succeed");
  let secondThrew = false;
  try {
    db.prepare(`INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES ('direct-item-2','urban-cowboy','catskills','building_content','direct-item-2','draft')`).run();
    db.prepare(`INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, building_id) VALUES ('urban-cowboy','direct-item-2','building_content','building-a')`).run();
  } catch { secondThrew = true; }
  assert.ok(secondThrew, "second building_content owner link must fail the unique index");

  db.close();
});

test("Webflow adapter also preserves every building association for a group", () => {
  const items = [
    { id: "b1", fieldData: { slug: "alpine-haus", name: "Alpine One" } },
    { id: "b2", fieldData: { slug: "alpine-haus", name: "Alpine Two" } },
  ];
  const grouped = normalizeBuildingsWithGroups(items, []);
  assert.equal(grouped.buildings.alpine?.name, "Alpine One");
  assert.deepEqual((grouped.buildingGroups.alpine ?? []).map((b) => b.name), ["Alpine One", "Alpine Two"]);
});

test("publish/save interleaving: stale publish gets 409 with no partial writes", async () => {
  const db = makeDb();
  const id = await createdId(await createEditorDraft(ctx(db, {
    kind: "location_profile",
    slug: "cas-publish-save",
    payload: { fullName: "Original" },
    entityLink: { locationId: "catskills" },
  }), allowAdmin));

  // Simulate a concurrent save that advances the working pointer after the
  // publish handler read it.
  const interleaved = d1WithInterleave(db, (raw) => {
    raw.prepare(
      "INSERT INTO content_revisions (id, content_item_id, revision, payload_json, created_by) VALUES (?, ?, 2, ?, ?)",
    ).run(`${id}-r2`, id, JSON.stringify({ fullName: "Concurrent save" }), "other");
    raw.prepare(
      "UPDATE content_item_pointers SET working_revision_id = ? WHERE tenant_id = ? AND content_item_id = ?",
    ).run(`${id}-r2`, TENANT, id);
  });

  const response = await publishEditorItem(ctxWithDb(interleaved, {}), id, allowAdmin);
  assert.equal(response.status, 409, "stale publish must be a conflict");
  assert.equal((await response.json() as any).error, "publish_conflict");

  // Nothing partially applied: item still a draft, canonical name untouched,
  // no new audit row, working pointer still the concurrent revision.
  const item = db.prepare("SELECT status, current_revision_id FROM content_items WHERE id=?").get(id) as any;
  assert.equal(item.status, "draft");
  assert.equal(item.current_revision_id, null);
  assert.equal((db.prepare("SELECT full_name FROM locations WHERE id='catskills'").get() as any).full_name, "Catskills");
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE target_id=? AND action='content_published'").get(id) as any).n, 0);
  assert.equal((db.prepare("SELECT working_revision_id FROM content_item_pointers WHERE content_item_id=?").get(id) as any).working_revision_id, `${id}-r2`);

  db.close();
});

test("rollback/publish interleaving: stale rollback gets 409 with no partial writes", async () => {
  const db = makeDb();
  const id = await createdId(await createEditorDraft(ctx(db, {
    kind: "building_content",
    slug: "cas-rollback-publish",
    payload: { name: "V1", slug: "building-a" },
    entityLink: { buildingId: "building-a" },
  }), allowAdmin));
  const first = await publishEditorItem(ctx(db, {}), id, allowAdmin);
  assert.equal(first.status, 200);
  const saved = await saveEditorDraft(ctx(db, {
    payload: { name: "V2", slug: "building-a" }, expectedRevisionId: `${id}-r1`,
  }), id, allowAdmin);
  assert.equal(saved.status, 200);

  // Simulate a concurrent publish of r2 (advances current pointer) after the
  // rollback handler read r1 as current.
  const interleaved = d1WithInterleave(db, (raw) => {
    raw.prepare(
      "UPDATE content_items SET current_revision_id = ? WHERE id = ?",
    ).run(`${id}-r2`, id);
    raw.prepare(
      "UPDATE content_item_pointers SET working_revision_id = ? WHERE tenant_id = ? AND content_item_id = ?",
    ).run(`${id}-r2`, TENANT, id);
    raw.prepare("UPDATE buildings SET name = 'V2' WHERE id = 'building-a'").run();
  });

  const response = await rollbackEditorItem(ctxWithDb(interleaved, { revisionId: `${id}-r1` }), id, allowAdmin);
  assert.equal(response.status, 409, "stale rollback must be a conflict");
  assert.equal((await response.json() as any).error, "rollback_conflict");

  // Canonical data still reflects the concurrent publish, not the rolled-back revision.
  assert.equal((db.prepare("SELECT name FROM buildings WHERE id='building-a'").get() as any).name, "V2");
  assert.equal((db.prepare("SELECT current_revision_id FROM content_items WHERE id=?").get(id) as any).current_revision_id, `${id}-r2`);

  db.close();
});

test("publish/archive interleaving: stale publish cannot reverse an archive", async () => {
  const db = makeDb();
  db.exec("UPDATE buildings SET status='draft' WHERE id='building-a'");
  const id = await createdId(await createEditorDraft(ctx(db, {
    kind: "building_content",
    slug: "cas-publish-archive",
    payload: { name: "Archive Race", slug: "building-a" },
    entityLink: { buildingId: "building-a" },
  }), allowAdmin));

  // Simulate a concurrent archive after the publish handler read status='draft'.
  const interleaved = d1WithInterleave(db, (raw) => {
    raw.prepare("UPDATE content_items SET status = 'archived' WHERE id = ?").run(id);
  });

  const response = await publishEditorItem(ctxWithDb(interleaved, {}), id, allowAdmin);
  assert.equal(response.status, 409, "publish after archive must be a conflict");
  assert.equal((await response.json() as any).error, "publish_conflict");

  // No write-through: canonical building never became published and the item
  // remains archived.
  assert.equal((db.prepare("SELECT status FROM buildings WHERE id='building-a'").get() as any).status, "draft");
  assert.equal((db.prepare("SELECT status FROM content_items WHERE id=?").get(id) as any).status, "archived");

  db.close();
});

test("publish/discard interleaving: stale publish gets 409 and leaves no orphan item", async () => {
  const db = makeDb();
  const id = await createdId(await createEditorDraft(ctx(db, {
    kind: "location_profile",
    slug: "cas-publish-discard",
    payload: { fullName: "Discard Race" },
    entityLink: { locationId: "catskills" },
  }), allowAdmin));

  // Simulate a concurrent discard deleting the draft's revisions, pointer,
  // entity link and item after the publish handler read its state.
  const interleaved = d1WithInterleave(db, (raw) => {
    raw.prepare("DELETE FROM content_revisions WHERE content_item_id = ?").run(id);
    raw.prepare("DELETE FROM content_item_pointers WHERE content_item_id = ?").run(id);
    raw.prepare("DELETE FROM editorial_entity_links WHERE content_item_id = ?").run(id);
    raw.prepare("DELETE FROM content_items WHERE id = ?").run(id);
  });

  const response = await publishEditorItem(ctxWithDb(interleaved, {}), id, allowAdmin);
  assert.equal(response.status, 409, "publish after discard must be a conflict");
  assert.equal((await response.json() as any).error, "publish_conflict");
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM content_items").get() as any).n, 0,
    "stale publish must not resurrect the discarded item or leave a cas-guard orphan");
  assert.equal((db.prepare("SELECT full_name FROM locations WHERE id='catskills'").get() as any).full_name, "Catskills");

  db.close();
});

test("two buildings claiming one group keep the first by sort_order (no silent overwrite)", async () => {
  const db = makeDb();
  db.exec("UPDATE buildings SET status='published', sort_order=1 WHERE id='building-a'");
  db.exec("INSERT INTO buildings (id, tenant_id, name, slug, location_id, status, sort_order) VALUES ('building-b','urban-cowboy','Building B','building-b-slug','catskills','published',2)");
  db.exec("INSERT INTO room_type_groups (tenant_id, location_id, id, name, sort_order, section_status) VALUES ('urban-cowboy','catskills','alpine','Alpine',0,'designed')");
  db.exec("INSERT INTO room_type_group_buildings (tenant_id, location_id, group_id, building_id) VALUES ('urban-cowboy','catskills','alpine','building-a')");
  db.exec("INSERT INTO room_type_group_buildings (tenant_id, location_id, group_id, building_id) VALUES ('urban-cowboy','catskills','alpine','building-b')");

  const body = await (await buildingsOnRequestGet({
    env: { DB: d1(db), TENANT_ID: TENANT, CONTENT_SOURCE_BUILDINGS: "d1" } as any,
  })).json() as any;
  assert.equal(body.buildings.alpine?.id, "building-a", "legacy selector keeps the first by sort_order");
  // D02: no association is dropped — both buildings are present in the additive
  // buildingGroups contract, while the legacy map stays single-valued.
  const groupedIds = (body.buildingGroups.alpine ?? []).map((b: any) => b.id);
  assert.deepEqual(groupedIds.sort(), ["building-a", "building-b"], "all buildings for the group must be preserved");

  db.close();
});
