// COW-215: verify every D1-backed API operation against the canonical migrated
// schema and scoped fixture records. Complements tests/apiRouteAudit.test.ts
// (dispatch/status/shape only) with read correctness, mutation persistence,
// independent read-back, failure atomicity and published/draft isolation.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { cleanupAuditHarness, restoreFetchMock, TOKENS } from "./lib/apiRouteAudit.mjs";
import {
  BINARY_READS, EMPTY_FIXTURE_READS, READ_EXPECTATIONS, d1Operations,
  diffDatabase, domainChanges, runD1Audit, snapshotDatabase, withAuditDatabase,
} from "./lib/d1ApiAudit.mjs";

const root = resolve(import.meta.dirname, "..");

let auditRows: Promise<any[]> | null = null;
function audit() {
  auditRows ??= runD1Audit();
  return auditRows;
}

test.after(() => {
  cleanupAuditHarness();
  restoreFetchMock();
});

test("every D1-backed read surfaces its canonical seeded fixture", async () => {
  const rows = await audit();
  const reads = rows.filter((row: any) => row.kind === "read");
  const expectedReads = d1Operations().filter((operation: any) => !(operation.route.writes ?? []).includes(operation.method)).length;
  assert.equal(reads.length, expectedReads, "D1 read operation count");
  const failures = reads.filter((row: any) => !row.ok);
  assert.deepEqual(
    failures.map((row: any) => `${row.key}: ${row.missing?.join(",") || row.status}`),
    [],
    "D1 reads with missing fixture data, wrong status or exceptions",
  );
  for (const row of reads) {
    assert.ok(Array.isArray(READ_EXPECTATIONS[row.key]) || row.expectations.length === 0, `${row.key} expectation shape`);
    assert.ok(row.status === 200 || row.status === 0 || row.expectations.length === 0, `${row.key} status ${row.status}`);
  }
});

test("every D1-backed mutation changes domain state and survives independent read-back", async () => {
  const rows = await audit();
  const writes = rows.filter((row: any) => row.kind === "write");
  const expectedWrites = d1Operations().filter((operation: any) => (operation.route.writes ?? []).includes(operation.method)).length;
  assert.equal(writes.length, expectedWrites, "D1 write operation count");
  const failures = writes.filter((row: any) => !row.ok);
  assert.deepEqual(
    failures.map((row: any) => `${row.key}: status=${row.status} tables=${row.tables?.join(",")} readback=${JSON.stringify(row.readback)} persisted=${row.persisted}`),
    [],
    "D1 writes without persisted domain state, read-back, or correct status",
  );
  for (const row of writes) {
    if (row.failClosed) {
      assert.equal(row.tables.length, 0, `${row.key} fail-closed must not persist`);
    }
  }
});

test("checked-in D1 audit evidence is reproducible", async () => {
  const rows = await audit();
  const output = execFileSync(
    process.execPath,
    [resolve(root, "scripts/api/generate-d1-evidence.mjs"), "--check"],
    { cwd: root, encoding: "utf8", stdio: "pipe" },
  );
  assert.ok(output.includes(`D1 audit evidence is current (${rows.length} operations)`), output);
});

test("icon and feature mutations persist to canonical columns and read back independently", async () => {
  await withAuditDatabase(async ({ db, dispatch }) => {
    const iconId = "11111111-1111-4111-8111-111111111111";
    const newIcon = await dispatch({
      method: "POST",
      path: "/api/admin/icons",
      body: {
        name: "Pool Umbrella",
        slug: "pool-umbrella",
        category: "other",
        svgContent: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect x="4" y="4" width="40" height="40"/></svg>',
        confirmUnique: true,
      },
    });
    assert.equal(newIcon.status, 201, JSON.stringify(newIcon.json));
    const iconRow = db.prepare("SELECT * FROM icons WHERE id = ?").get(newIcon.json.id) as any;
    assert.equal(iconRow.name, "Pool Umbrella");
    assert.equal(iconRow.tenant_id, "urban-cowboy");

    const iconRead = await dispatch({ method: "GET", path: "/api/admin/icons" });
    assert.ok(JSON.stringify(iconRead.json).includes(newIcon.json.id), "new icon read-back");

    const featureIcon = await dispatch({
      method: "PATCH",
      path: "/api/admin/amenities-features/{featureId}/icon",
      params: { featureId: "feature-1" },
      body: { iconId: newIcon.json.id },
    });
    assert.equal(featureIcon.status, 200, JSON.stringify(featureIcon.json));
    const featureRow = db.prepare("SELECT icon_id FROM amenities_features WHERE id = 'feature-1'").get() as any;
    assert.equal(featureRow.icon_id, newIcon.json.id);

    const featureRead = await dispatch({
      method: "GET",
      path: "/api/admin/amenities-features",
    });
    const items = featureRead.json.items as any[];
    assert.equal(items.find((item) => item.id === "feature-1").iconId, newIcon.json.id);

    const iconScope = await dispatch({
      method: "PATCH",
      path: "/api/admin/icons/{iconId}/scope",
      params: { iconId },
      body: { isGlobal: false, locationIds: ["catskills"] },
    });
    assert.equal(iconScope.status, 200, JSON.stringify(iconScope.json));
    const scopeRow = db.prepare("SELECT is_global FROM icons WHERE id = ?").get(iconId) as any;
    assert.equal(scopeRow.is_global, 0);
    const iconLocations = db.prepare("SELECT location_id FROM icon_locations WHERE icon_id = ? AND tenant_id = ?").all(iconId, "urban-cowboy") as any[];
    assert.deepEqual(iconLocations.map((row) => row.location_id), ["catskills"]);

    const feature = await dispatch({
      method: "POST",
      path: "/api/admin/amenities-features",
      body: { name: "Sauna", slug: "sauna", typeId: "feature", categoryId: "rooms", isGlobal: true, locationIds: [] },
    });
    assert.equal(feature.status, 201, JSON.stringify(feature.json));
    const newFeature = db.prepare("SELECT * FROM amenities_features WHERE id = ?").get(feature.json.id) as any;
    assert.equal(newFeature.name, "Sauna");
    const featureAfter = await dispatch({ method: "GET", path: "/api/admin/amenities-features" });
    assert.ok(JSON.stringify(featureAfter.json).includes(feature.json.id), "new feature read-back");
  });
});

test("Wordsmith write/read-back works for tenant and property overrides and clears on inherit", async () => {
  await withAuditDatabase(async ({ db, dispatch }) => {
    const copyKey = "policy_language.refundable_language";
    const tenantWrite = await dispatch({
      method: "PUT",
      path: "/api/admin/app-copy/{copyKey}",
      params: { copyKey },
      body: { scope: "tenant", text: "Tenant override text" },
    });
    assert.equal(tenantWrite.status, 200, JSON.stringify(tenantWrite.json));
    const tenantRow = db.prepare(
      "SELECT custom_text FROM app_copy WHERE tenant_id = ? AND copy_key = ? AND is_global = 0",
    ).get("urban-cowboy", copyKey) as any;
    assert.equal(tenantRow.custom_text, "Tenant override text");

    const propertyWrite = await dispatch({
      method: "PUT",
      path: "/api/admin/app-copy/{copyKey}",
      params: { copyKey },
      body: { scope: "property", locationId: "catskills", text: "Property override text" },
    });
    assert.equal(propertyWrite.status, 200, JSON.stringify(propertyWrite.json));
    const propertyRow = db.prepare(
      `SELECT l.custom_text
         FROM app_copy_locations l
         JOIN app_copy a ON a.tenant_id = l.tenant_id AND a.id = l.copy_id
        WHERE l.tenant_id = ? AND l.location_id = ? AND a.copy_key = ?`,
    ).get("urban-cowboy", "catskills", copyKey) as any;
    assert.equal(propertyRow.custom_text, "Property override text");

    const adminRead = await dispatch({
      method: "GET",
      path: "/api/admin/app-copy",
      query: { location: "catskills" },
    });
    const definition = (adminRead.json.definitions as any[]).find((entry) => entry.copyKey === copyKey);
    assert.equal(definition.effectiveText, "Property override text");

    const guestRead = await dispatch({
      method: "GET",
      path: "/api/content/app-copy",
      query: { location: "catskills" },
    });
    const item = (guestRead.json.items as any[]).find((entry) => entry.copyKey === copyKey);
    assert.equal(item.text, "Property override text");

    const inheritWrite = await dispatch({
      method: "PUT",
      path: "/api/admin/app-copy/{copyKey}",
      params: { copyKey },
      body: { scope: "property", locationId: "catskills", inherit: true },
    });
    assert.equal(inheritWrite.status, 200, JSON.stringify(inheritWrite.json));
    const cleared = db.prepare(
      `SELECT l.custom_text
         FROM app_copy_locations l
         JOIN app_copy a ON a.tenant_id = l.tenant_id AND a.id = l.copy_id
        WHERE l.tenant_id = ? AND l.location_id = ? AND a.copy_key = ?`,
    ).get("urban-cowboy", "catskills", copyKey) as any;
    assert.equal(cleared, undefined, "property override cleared");
    const adminAfter = await dispatch({
      method: "GET",
      path: "/api/admin/app-copy",
      query: { location: "catskills" },
    });
    assert.equal(
      (adminAfter.json.definitions as any[]).find((entry) => entry.copyKey === copyKey).effectiveText,
      "Tenant override text",
    );
  });
});

test("failed mutations return explicit errors and leave canonical tables unchanged", async () => {
  const cases: Array<{ label: string; spec: any; status: number; error: string }> = [
    {
      label: "wordsmith over catalog limit",
      spec: { method: "PUT", path: "/api/admin/app-copy/{copyKey}", params: { copyKey: "policy_language.refundable_language" }, body: { scope: "tenant", text: "x".repeat(76) } },
      status: 400,
      error: "policy_language_too_long",
    },
    {
      label: "icon invalid svg",
      spec: { method: "POST", path: "/api/admin/icons", body: { name: "Bad", slug: "bad-icon", category: "other", svgContent: "not-svg" } },
      status: 400,
      error: "invalid_input",
    },
    {
      label: "feature missing name",
      spec: { method: "POST", path: "/api/admin/amenities-features", body: { slug: "nope" } },
      status: 400,
      error: "invalid_feature_input",
    },
    {
      label: "feature unknown icon",
      spec: { method: "PATCH", path: "/api/admin/amenities-features/{featureId}/icon", params: { featureId: "feature-1" }, body: { iconId: "33333333-3333-4333-8333-333333333333" } },
      status: 400,
      error: "icon_not_available_at_feature_locations",
    },
    {
      label: "rate missing required product id",
      spec: { method: "POST", path: "/api/admin/rates", body: { name: "No id" } },
      status: 400,
      error: "rate_product_id_required",
    },
    {
      label: "editor stale revision",
      spec: { method: "PATCH", path: "/api/content/editor/items/{itemId}", params: { itemId: "content-1" }, body: { payload: { title: "x" }, expectedRevisionId: "revision-stale" } },
      status: 409,
      error: "edit_conflict",
    },
    {
      label: "duplicate outlet slug",
      spec: { method: "POST", path: "/api/admin/outlets", body: { id: "outlet-dup", locationId: "catskills", name: "Pub", outletName: "Pub", shortName: "Pub", slug: "public-house", outletTypeId: "restaurant", status: "published" } },
      status: 409,
      error: "slug_conflict",
    },
    {
      label: "unknown policy delete",
      spec: { method: "DELETE", path: "/api/admin/policies/{policyId}", params: { policyId: "no-such-policy" } },
      status: 404,
      error: "policy_not_found",
    },
    {
      label: "malformed room amenities replacement",
      spec: { method: "PUT", path: "/api/admin/rooms/{roomId}/amenities", params: { roomId: "room-alpine" }, body: { amenities: "nope" } },
      status: 400,
      error: "invalid_input",
    },
    {
      label: "malformed room policies replacement",
      spec: { method: "PUT", path: "/api/admin/rooms/{roomId}/policies", params: { roomId: "room-alpine" }, body: { policies: [{ policyId: "" }] } },
      status: 400,
      error: "invalid_input",
    },
    {
      label: "null room amenities body",
      spec: { method: "PUT", path: "/api/admin/rooms/{roomId}/amenities", params: { roomId: "room-alpine" }, body: null },
      status: 400,
      error: "invalid_input",
    },
    {
      label: "null room policies body",
      spec: { method: "PUT", path: "/api/admin/rooms/{roomId}/policies", params: { roomId: "room-alpine" }, body: null },
      status: 400,
      error: "invalid_input",
    },
  ];

  for (const entry of cases) {
    await withAuditDatabase(async ({ db, dispatch }) => {
      const before = snapshotDatabase(db);
      const result = await dispatch(entry.spec);
      assert.equal(result.thrown, null, `${entry.label} threw: ${result.thrown}`);
      assert.equal(result.status, entry.status, `${entry.label} status (${JSON.stringify(result.json)})`);
      assert.equal(result.json?.error, entry.error, `${entry.label} error`);
      const after = snapshotDatabase(db);
      const changed = domainChanges(diffDatabase(before, after));
      assert.equal(changed.size, 0, `${entry.label} changed ${[...changed.keys()].join(",")}`);
    });
  }
});

test("cross-tenant and out-of-scope reads and mutations are denied without persisting", async () => {
  await withAuditDatabase(async ({ db, dispatch }) => {
    db.exec(`
      INSERT INTO outlets (id, tenant_id, location_id, name, slug, status)
      VALUES ('foreign-outlet-row', 'other-tenant', 'foreign-loc', 'Foreign Outlet', 'foreign-outlet', 'published');
    `);
    const before = snapshotDatabase(db);

    const crossTenant = await dispatch({
      method: "POST",
      path: "/api/admin/outlets",
      body: { id: "foreign-outlet", locationId: "foreign-loc", name: "Foreign", slug: "foreign", outletTypeId: "restaurant", status: "published" },
    });
    assert.equal(crossTenant.thrown, null, `cross-tenant write threw: ${crossTenant.thrown}`);
    assert.equal(crossTenant.status, 403, JSON.stringify(crossTenant.json));
    assert.equal(crossTenant.json?.error, "forbidden");

    const unknownLocation = await dispatch({
      method: "POST",
      path: "/api/admin/outlets",
      body: { id: "unknown-outlet", locationId: "no-such-loc", name: "Unknown", slug: "unknown", outletTypeId: "restaurant", status: "published" },
    });
    assert.equal(unknownLocation.status, 403, JSON.stringify(unknownLocation.json));

    const foreignLocationRead = await dispatch({
      method: "GET",
      path: "/api/admin/property-editor/locations/{entityId}",
      params: { entityId: "foreign-loc" },
    });
    assert.equal(foreignLocationRead.status, 403, JSON.stringify(foreignLocationRead.json));

    const foreignOutletRead = await dispatch({
      method: "GET",
      path: "/api/admin/outlets/{outletId}",
      params: { outletId: "foreign-outlet-row" },
    });
    assert.equal(foreignOutletRead.status, 404, JSON.stringify(foreignOutletRead.json));
    const foreignOutletList = await dispatch({ method: "GET", path: "/api/admin/outlets" });
    assert.ok(!JSON.stringify(foreignOutletList.json).includes("foreign-outlet-row"), "foreign outlet leaked in list");

    const foreignOutletUpdate = await dispatch({
      method: "PATCH",
      path: "/api/admin/outlets/{outletId}",
      params: { outletId: "foreign-outlet-row" },
      body: { name: "Cross Tenant Update", slug: "foreign-outlet" },
    });
    assert.equal(foreignOutletUpdate.status, 404, JSON.stringify(foreignOutletUpdate.json));

    const outletUpdateToForeignLocation = await dispatch({
      method: "PATCH",
      path: "/api/admin/outlets/{outletId}",
      params: { outletId: "outlet-1" },
      body: { name: "The Public House", slug: "public-house", locationId: "foreign-loc" },
    });
    assert.equal(outletUpdateToForeignLocation.status, 403, JSON.stringify(outletUpdateToForeignLocation.json));

    const viewerWrite = await dispatch({
      method: "PATCH",
      path: "/api/admin/users/{userId}",
      params: { userId: "user-viewer" },
      body: { role: "admin", reason: "Not allowed" },
      jwt: TOKENS.viewer,
    });
    assert.equal(viewerWrite.status, 403, JSON.stringify(viewerWrite.json));

    const after = snapshotDatabase(db);
    const changed = domainChanges(diffDatabase(before, after));
    assert.equal(changed.size, 0, `denied operations changed ${[...changed.keys()].join(",")}`);
    const foreignRow = db.prepare("SELECT name FROM outlets WHERE id = 'foreign-outlet-row'").get() as any;
    assert.equal(foreignRow.name, "Foreign Outlet", "foreign outlet must be untouched");
    const ownRow = db.prepare("SELECT location_id, name FROM outlets WHERE id = 'outlet-1'").get() as any;
    assert.equal(ownRow.location_id, "catskills");
    assert.equal(ownRow.name, "The Public House");
  });
});

test("a mid-batch failure rolls back earlier statements atomically", async () => {
  await withAuditDatabase(async ({ db, dispatch }) => {
    db.exec(`
      CREATE TRIGGER inject_amenity_failure
      BEFORE INSERT ON room_type_amenities
      WHEN NEW.amenity_id = 'feature-1'
      BEGIN
        SELECT RAISE(FAIL, 'injected_mid_batch_failure');
      END;
    `);
    const before = snapshotDatabase(db);
    const result = await dispatch({
      method: "PUT",
      path: "/api/admin/rooms/{roomId}/amenities",
      params: { roomId: "room-alpine" },
      body: { items: [{ amenityId: "feature-1", displayOrder: 2, excluded: true }] },
    });
    assert.ok(result.thrown || result.status >= 400, `injected failure must fail: ${result.status} ${JSON.stringify(result.json)}`);
    const changed = domainChanges(diffDatabase(before, snapshotDatabase(db)));
    assert.equal(changed.size, 0, `partial batch persisted: ${[...changed.keys()].join(",")}`);
    const surviving = db.prepare(
      "SELECT amenity_id, display_order, excluded FROM room_type_amenities WHERE room_type_id = 'room-alpine'",
    ).all() as any[];
    assert.deepEqual(surviving.map((row) => [row.amenity_id, row.display_order, row.excluded]), [["feature-1", 0, 0]]);
  });
});

test("published and draft editorial state stay isolated across publish", async () => {
  await withAuditDatabase(async ({ db, dispatch }) => {
    // Draft write updates the working revision only.
    const draft = await dispatch({
      method: "PATCH",
      path: "/api/content/editor/items/{itemId}",
      params: { itemId: "content-1" },
      body: { payload: { title: "Draft Title" }, expectedRevisionId: "revision-1" },
    });
    assert.equal(draft.status, 200, JSON.stringify(draft.json));
    const working = db.prepare(
      "SELECT working_revision_id FROM content_item_pointers WHERE tenant_id = 'urban-cowboy' AND content_item_id = 'content-1'",
    ).get() as any;
    const stored = db.prepare("SELECT payload_json FROM content_revisions WHERE id = ?").get(working.working_revision_id) as any;
    assert.equal(JSON.parse(stored.payload_json).title, "Draft Title");
    const publishedBefore = db.prepare("SELECT current_revision_id FROM content_items WHERE id = 'content-1'").get() as any;
    assert.equal(publishedBefore.current_revision_id, "revision-1", "draft write must not publish");

    const publish = await dispatch({
      method: "POST",
      path: "/api/content/editor/items/{itemId}/publish",
      params: { itemId: "content-1" },
      body: {},
    });
    assert.equal(publish.status, 200, JSON.stringify(publish.json));
    const publishedAfter = db.prepare("SELECT status, current_revision_id FROM content_items WHERE id = 'content-1'").get() as any;
    assert.equal(publishedAfter.status, "published");
    assert.equal(publishedAfter.current_revision_id, working.working_revision_id);

    const adminRead = await dispatch({
      method: "GET",
      path: "/api/content/editor/items/{itemId}",
      params: { itemId: "content-1" },
    });
    assert.ok(JSON.stringify(adminRead.json).includes("Draft Title"));
  });
});

test("every D1 read has a seeded-fixture expectation, explicit empty fixture, or binary outcome", () => {
  const reads = d1Operations().filter((operation: any) => !(operation.route.writes ?? []).includes(operation.method));
  const missing = reads
    .map((operation: any) => `${operation.method} ${operation.path}`)
    .filter((key) => {
      if (BINARY_READS.has(key)) return false;
      if (key in EMPTY_FIXTURE_READS) {
        const definition = (EMPTY_FIXTURE_READS as Record<string, { reason?: string }>)[key];
        return !definition.reason;
      }
      const expectations = (READ_EXPECTATIONS as Record<string, string[]>)[key];
      return !Array.isArray(expectations) || expectations.length === 0;
    });
  assert.deepEqual(missing, [], "D1 reads without fixture values, documented empty-fixture reason, or binary outcome");
});
