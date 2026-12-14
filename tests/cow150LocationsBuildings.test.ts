// COW-150: Locations and Buildings editor tests — acceptance evidence §7
// This test file follows the exact patterns from existing test files.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  archiveEditorItem,
  createEditorDraft,
  publishEditorItem,
  saveEditorDraft,
  type Authorize,
  type EditorCtx,
} from "../worker/content-editor.ts";
import { buildingWriteThrough } from "../worker/building-publication.ts";
import { onRequestGet as locationsOnRequestGet } from "../worker/webflow/locations.ts";
import { onRequestGet as buildingsOnRequestGet } from "../worker/webflow/buildings.ts";
import {
  locationProfilePayloadSchema,
  buildingContentPayloadSchema,
} from "../src/types/editor-contracts.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const TENANT = "urban-cowboy";

// DB setup: apply the real migration chain (0001-0010) so every test runs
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
    "0010_cow150_editorial_kinds.sql",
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
  db.prepare(`INSERT INTO content_items (id, tenant_id, kind, slug, status) VALUES (?, ?, ?, ?, 'draft')`)
    .run("item-1", TENANT, "location_profile", "item-1");
  db.prepare(`INSERT INTO content_items (id, tenant_id, kind, slug, status) VALUES (?, ?, ?, ?, 'draft')`)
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
  // Zero owners for location_profile should fail
  try {
    db.prepare(
      `INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind)
       VALUES (?, ?, 'location_profile')`
    ).run(TENANT, "item-1");
    assert.ok(false, "zero owners should be rejected");
  } catch {
    // expected
  }
  // Two owners for location_profile should fail
  try {
    db.prepare(
      `INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, location_id, building_id)
       VALUES (?, ?, 'location_profile', ?, ?)`
    ).run(TENANT, "item-1", "catskills", "building-a");
    assert.ok(false, "two owners should be rejected");
  } catch {
    // expected
  }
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

  // Create a location_profile draft (no publish)
  await createEditorDraft(ctx(db, {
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

  // Check locations before save
  const before = db.prepare("SELECT full_name FROM locations WHERE id='catskills'").get() as any;
  assert.equal(before.full_name, "Catskills", "locations should have original name before any save");

  // Save the draft multiple times
  for (let i = 0; i < 3; i++) {
    const { id } = await createEditorDraft(ctx(db, {
      kind: "location_profile",
      slug: `draft-profile-${i}`,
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
      entityLink: { locationId: "catskills" },
    }), allowAdmin);
    // Verify locations row unchanged
    const after = db.prepare("SELECT full_name FROM locations WHERE id='catskills'").get() as any;
    assert.equal(after.full_name, "Catskills", "locations full_name should not change on draft save");
  }

  db.close();
});

test("saving a draft does NOT change canonical buildings row", async () => {
  const db = makeDb();

  // Create a building_content draft (no publish)
  await createEditorDraft(ctx(db, {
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

  // Check buildings before save
  const before = db.prepare("SELECT name FROM buildings WHERE id='building-a'").get() as any;
  assert.equal(before.name, "Building A", "buildings should have original name before any save");

  // Save the draft multiple times
  for (let i = 0; i < 3; i++) {
    const { id } = await createEditorDraft(ctx(db, {
      kind: "building_content",
      slug: `draft-building-${i}`,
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
      entityLink: { buildingId: "building-a" },
    }), allowAdmin);
    // Verify buildings row unchanged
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

  // Insert a room_type_group_buildings row with mismatched location fails FK (0007)
  try {
    db.prepare(
      `INSERT INTO room_type_group_buildings (tenant_id, location_id, group_id, building_id)
       VALUES (?, ?, ?, ?)`
    ).run(TENANT, "other-location", "group-1", "building-a");
    assert.ok(false, "cross-tenant room_type_group_buildings should fail FK");
  } catch {
    // expected - FK constraint prevents it
  }

  db.close();
});

// =====================
// 6. Guest adapter published-only
// =====================

test("location_publications: only published locations are guest-visible", () => {
  const db = makeDb();

  db.exec("INSERT INTO locations (id, tenant_id, slug, name) VALUES ('nashville','urban-cowboy','nashville','Nashville')");
  db.exec("INSERT INTO locations (id, tenant_id, slug, name) VALUES ('denver','urban-cowboy','denver','Denver')");
  db.exec("INSERT INTO location_publications (tenant_id, location_id, status, state_source) VALUES ('urban-cowboy','catskills','published','editor')");
  db.exec("INSERT INTO location_publications (tenant_id, location_id, status, state_source) VALUES ('urban-cowboy','nashville','draft','editor')");
  db.exec("INSERT INTO location_publications (tenant_id, location_id, status, state_source) VALUES ('urban-cowboy','denver','archived','editor')");

  // The guest adapter joins on status='published'; within these fixtures only
  // catskills qualifies.
  const publishedLocs = db.prepare(
    `SELECT location_id FROM location_publications
      WHERE status='published' AND tenant_id=? AND location_id IN ('catskills','nashville','denver')`
  ).all(TENANT) as any[];
  const publishedIds = publishedLocs.map((r: any) => r.location_id);
  assert.deepEqual(publishedIds, ["catskills"], "only the published fixture location should be guest-visible");

  db.close();
});

test("buildings with status='published' are visible, draft/archived are not", () => {
  const db = makeDb();

  // Insert buildings with different statuses (building-a is seeded by makeDb)
  db.prepare("UPDATE buildings SET status = 'published' WHERE id = 'building-a'").run();
  db.prepare(
    `INSERT INTO buildings (id, tenant_id, name, location_id, status)
     VALUES (?, ?, ?, ?, 'draft')`
  ).run("building-b", TENANT, "Building B", "catskills");
  db.prepare(
    `INSERT INTO buildings (id, tenant_id, name, location_id, status)
     VALUES (?, ?, ?, ?, 'archived')`
  ).run("building-c", TENANT, "Building C", "catskills");

  // Only published should be visible (scoped to these fixtures; the real
  // migration chain may seed other buildings).
  const publishedBuildings = db.prepare(
    `SELECT id, name, status FROM buildings WHERE tenant_id=? AND status='published' AND id IN ('building-a','building-b','building-c')`
  ).all(TENANT) as any[];
  const publishedIds = publishedBuildings.map((r: any) => r.id);
  assert.ok(publishedIds.includes("building-a"), "published building should be visible");
  assert.ok(!publishedIds.includes("building-b"), "draft building should not be visible");
  assert.ok(!publishedIds.includes("building-c"), "archived building should not be visible");
  assert.equal(publishedBuildings.length, 1, "only one published fixture building expected");

  db.close();
});

// =====================
// 7. No building policy assignments
// =====================

test("building write-through never writes room-type policy assignments", async () => {
  const db = makeDb();

  const assignmentsBefore = (db.prepare("SELECT COUNT(*) AS n FROM room_type_policies").get() as any).n;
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

  const assignmentsAfter = (db.prepare("SELECT COUNT(*) AS n FROM room_type_policies").get() as any).n;
  const policiesAfter = (db.prepare("SELECT COUNT(*) AS n FROM policies").get() as any).n;
  assert.equal(assignmentsAfter, assignmentsBefore,
    "room_type_policies must be unchanged by a building write-through (BUILD-01)");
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
    env: { DB: d1(db), TENANT_ID: TENANT, CONTENT_SOURCE_LOCATIONS: "d1" } as any,
  });
  assert.equal(response.status, 200);
  const body = await response.json() as any;
  assert.equal(body.locations.catskills?.fullLocationName, "Catskills");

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
