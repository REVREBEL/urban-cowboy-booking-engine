// COW-161: Outlets, Events and Local Insights lifecycle & contract tests.
// Verifies:
// 1. Migration 0020 schema: outlets, outlet_types/ref_outlet_types, activities, activity_locations, events, event_recurrence_weekdays.
// 2. Outlets CRUD, slug uniqueness per tenant, and outlet types lookup.
// 3. Local insights (activities) CRUD, location assignment, and overrides JSON validation.
// 4. Events CRUD with typed venues (onsite, offsite, custom, unknown) and virtual generated columns.
// 5. Onsite scope validation (rejecting cross-property building or outlet venues at both API and SQLite composite FK level).
// 6. Weekday recurrence keeping local wall-clock time across DST transitions (EST <-> EDT).
// 7. Editorial publication write-through for outlets and events (draft -> publish -> archive).

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  listAdminOutletTypes,
  listAdminOutlets,
  getAdminOutlet,
  saveAdminOutlet,
  deleteAdminOutlet,
  listAdminActivities,
  getAdminActivity,
  saveAdminActivity,
  deleteAdminActivity,
  saveActivityLocationAssignment,
} from "../worker/outlets-admin.ts";
import {
  listAdminEvents,
  getAdminEvent,
  saveAdminEvent,
  deleteAdminEvent,
  eventOccurrences,
} from "../worker/events.ts";
import {
  createEditorDraft,
  saveEditorDraft,
  getEditorItem,
  publishEditorItem,
  archiveEditorItem,
} from "../worker/content-editor.ts";
import {
  RESOURCE_SECTIONS,
  displayFields,
  recordsFromResponse,
} from "../admin-app/lib/resource-fields.ts";
import { expandEventOccurrences, toEventSchedule } from "../src/lib/event-recurrence.ts";
import type { Principal } from "../worker/auth.ts";

const root = new URL("../", import.meta.url);
const read = (relPath: string) => readFileSync(new URL(relPath, root), "utf8");

const TENANT_A = "urban-cowboy";
const TENANT_B = "other-tenant";

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const migrationFiles = readdirSync(new URL("../migration-history/0001-0048/", import.meta.url))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of migrationFiles) {
    const sql = read(`migration-history/0001-0048/${file}`);
    db.exec(sql);
    if (file.includes("0001_baseline")) {
      db.exec(`
        INSERT OR IGNORE INTO tenants (id, slug, name) VALUES
          ('${TENANT_A}', 'urban-cowboy', 'Urban Cowboy'),
          ('${TENANT_B}', 'other-tenant', 'Other Tenant');
      `);
    }
  }

  // Seed Tenants & Locations
  db.exec(`
    INSERT OR IGNORE INTO tenants (id, slug, name) VALUES
      ('${TENANT_A}', 'urban-cowboy', 'Urban Cowboy'),
      ('${TENANT_B}', 'other-tenant', 'Other Tenant');

    INSERT OR IGNORE INTO locations (id, tenant_id, slug, name) VALUES
      ('loc-catskills', '${TENANT_A}', 'catskills', 'The Catskills'),
      ('loc-nashville', '${TENANT_A}', 'nashville', 'Urban Cowboy Nashville');

    INSERT OR IGNORE INTO buildings (id, tenant_id, location_id, name) VALUES
      ('bldg-catskills-main', '${TENANT_A}', 'loc-catskills', 'Main Lodge'),
      ('bldg-nashville-mansion', '${TENANT_A}', 'loc-nashville', 'The Victorian Mansion');
  `);

  return db;
}

function makeD1Adapter(db: DatabaseSync): any {
  return {
    prepare(sql: string) {
      let bound: unknown[] = [];
      return {
        get sql() { return sql; },
        get params() { return bound; },
        bind(...args: unknown[]) {
          bound = args;
          return this;
        },
        async all() {
          const stmt = db.prepare(sql);
          const rows = /\?\d+/.test(sql)
            ? stmt.all(Object.fromEntries(bound.map((val, i) => [`?${i + 1}`, val])))
            : stmt.all(...bound);
          return { results: rows };
        },
        async first(col?: string) {
          const stmt = db.prepare(sql);
          const row = (/\?\d+/.test(sql)
            ? stmt.get(Object.fromEntries(bound.map((val, i) => [`?${i + 1}`, val])))
            : stmt.get(...bound)) as Record<string, unknown> | undefined;
          if (!row) return null;
          if (col) return row[col] ?? null;
          return row;
        },
        async run() {
          const stmt = db.prepare(sql);
          const res = /\?\d+/.test(sql)
            ? stmt.run(Object.fromEntries(bound.map((val, i) => [`?${i + 1}`, val])))
            : stmt.run(...bound);
          return {
            success: true,
            meta: { changes: res.changes, last_row_id: Number(res.lastInsertRowid) },
          };
        },
      };
    },
    async batch(statements: any[]) {
      const results = [];
      for (const stmt of statements) {
        results.push(await stmt.run());
      }
      return results;
    },
    async exec(rawSql: string) {
      db.exec(rawSql);
      return { count: 1, duration: 0 };
    },
  };
}

const portfolioAdmin: Principal = {
  sub: "admin-1",
  email: "admin@urbancowboy.com",
  groups: ["admin"],
  roles: ["viewer", "admin"],
  authorizedProperties: "all",
  tenantId: TENANT_A,
};

const catskillsAdmin: Principal = {
  sub: "catskills-mgr",
  email: "catskills@urbancowboy.com",
  groups: ["manager"],
  roles: ["viewer", "admin"],
  authorizedProperties: ["loc-catskills"],
  tenantId: TENANT_A,
};

const auth = (p: Principal) => async () => p;

test("1. Outlet types lookup and Outlet CRUD with slug uniqueness & property scoping", async () => {
  const db = makeDb();
  const d1 = makeD1Adapter(db);
  const env: any = { DB: d1, TENANT_ID: TENANT_A };

  // 1a. Outlet types lookup
  const typesRes = await listAdminOutletTypes(
    new Request("https://admin.test/api/admin/outlet-types"),
    env,
    auth(portfolioAdmin),
  );
  assert.equal(typesRes.status, 200);
  const typesBody = await typesRes.json() as any;
  assert.ok(Array.isArray(typesBody.types));
  assert.ok(typesBody.types.some((t: any) => t.name === "Bar"));
  assert.ok(typesBody.types.some((t: any) => t.name === "Restaurant"));

  const restaurantType = typesBody.types.find((t: any) => t.name === "Restaurant");
  assert.ok(restaurantType);

  // 1b. Create an outlet for loc-catskills
  const createReq = new Request("https://admin.test/api/admin/outlets", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "outlet-public-house",
      locationId: "loc-catskills",
      name: "The Public House",
      outletName: "The Public House Dining Room",
      slug: "public-house",
      outletTypeId: restaurantType.id,
      status: "published",
      shortDescription: "Wood-fired Catskills dining and local craft cider.",
      hoursOfOperation: "Wed-Sun 5pm-10pm",
    }),
  });
  const createRes = await saveAdminOutlet(createReq, env, undefined, auth(portfolioAdmin));
  assert.equal(createRes.status, 201);
  const createdBody = await createRes.json() as any;
  assert.equal(createdBody.outlet.slug, "public-house");
  assert.equal(createdBody.outlet.location_id, "loc-catskills");
  assert.equal(createdBody.outlet.outlet_type_id, restaurantType.id);

  // 1c. Slug uniqueness per tenant
  const dupSlugReq = new Request("https://admin.test/api/admin/outlets", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "outlet-public-house-2",
      locationId: "loc-catskills",
      name: "Another Public House",
      slug: "public-house", // Duplicate slug in same tenant
      status: "draft",
    }),
  });
  const dupSlugRes = await saveAdminOutlet(dupSlugReq, env, undefined, auth(portfolioAdmin));
  assert.equal(dupSlugRes.status, 409);
  assert.equal((await dupSlugRes.json()).error, "slug_conflict");

  // 1d. Property authorization enforcement
  const unauthorizedReq = new Request("https://admin.test/api/admin/outlets/outlet-public-house", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Modified Name",
      slug: "public-house-mod",
      locationId: "loc-catskills",
    }),
  });
  const unauthorizedAdmin: Principal = {
    ...catskillsAdmin,
    authorizedProperties: ["loc-nashville"], // Catskills outlet forbidden to Nashville manager
  };
  const forbiddenRes = await saveAdminOutlet(
    unauthorizedReq,
    env,
    "outlet-public-house",
    auth(unauthorizedAdmin),
  );
  assert.equal(forbiddenRes.status, 403);

  // 1e. Get and List outlets
  const getRes = await getAdminOutlet(
    new Request("https://admin.test/api/admin/outlets/outlet-public-house"),
    env,
    "outlet-public-house",
    auth(catskillsAdmin),
  );
  assert.equal(getRes.status, 200);
  const getBody = await getRes.json() as any;
  assert.equal(getBody.outlet.name, "The Public House");

  const listRes = await listAdminOutlets(
    new Request("https://admin.test/api/admin/outlets?locationId=loc-catskills"),
    env,
    auth(catskillsAdmin),
  );
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json() as any;
  assert.equal(listBody.outlets.length, 1);
  assert.equal(listBody.outlets[0].id, "outlet-public-house");

  // 1f. Delete outlet
  const delRes = await deleteAdminOutlet(
    new Request("https://admin.test/api/admin/outlets/outlet-public-house", { method: "DELETE" }),
    env,
    "outlet-public-house",
    auth(portfolioAdmin),
  );
  assert.equal(delRes.status, 200);

  const getAfterDel = await getAdminOutlet(
    new Request("https://admin.test/api/admin/outlets/outlet-public-house"),
    env,
    "outlet-public-house",
    auth(portfolioAdmin),
  );
  assert.equal(getAfterDel.status, 404);
});

test("2. Local insights (Activities & Activity Locations) CRUD and property assignments", async () => {
  const db = makeDb();
  const d1 = makeD1Adapter(db);
  const env: any = { DB: d1, TENANT_ID: TENANT_A };

  // 2a. Create activity
  const actReq = new Request("https://admin.test/api/admin/activities", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "act-fly-fishing",
      name: "Fly Fishing on the Esopus",
      slug: "fly-fishing",
      fullName: "Catskills Guided Fly Fishing",
      shortDescription: "Cast a line in the legendary Esopus Creek.",
      benefitHeadline: "Catch and release brook trout",
      sortOrder: 10,
      active: true,
    }),
  });
  const actRes = await saveAdminActivity(actReq, env, undefined, auth(portfolioAdmin));
  assert.equal(actRes.status, 201);
  const actBody = await actRes.json() as any;
  assert.equal(actBody.activity.slug, "fly-fishing");

  // 2b. Assign to location with overrides JSON
  const assignReq = new Request("https://admin.test/api/admin/activities/act-fly-fishing/locations/loc-catskills", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      enabled: true,
      overrides: {
        guideContact: "guide@esopus.test",
        season: "April-October",
      },
    }),
  });
  const assignRes = await saveActivityLocationAssignment(
    assignReq,
    env,
    "act-fly-fishing",
    "loc-catskills",
    auth(catskillsAdmin),
  );
  assert.equal(assignRes.status, 200);

  // 2c. Location authorization prevents Nashville manager assigning Catskills location
  const unauthorizedAssign = await saveActivityLocationAssignment(
    assignReq,
    env,
    "act-fly-fishing",
    "loc-catskills",
    auth({ ...catskillsAdmin, authorizedProperties: ["loc-nashville"] }),
  );
  assert.equal(unauthorizedAssign.status, 403);

  // 2d. List activities aggregates location assignments
  const listRes = await listAdminActivities(
    new Request("https://admin.test/api/admin/activities"),
    env,
    auth(portfolioAdmin),
  );
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json() as any;
  const found = listBody.activities.find((a: any) => a.id === "act-fly-fishing");
  assert.ok(found);
  assert.equal(found.locations.length, 1);
  assert.equal(found.locations[0].location_id, "loc-catskills");
  assert.deepEqual(JSON.parse(found.locations[0].overrides_json), {
    guideContact: "guide@esopus.test",
    season: "April-October",
  });
});

test("3. Events CRUD, Typed Venues & SQLite Generated Virtual Columns", async () => {
  const db = makeDb();
  const d1 = makeD1Adapter(db);
  const env: any = { DB: d1, TENANT_ID: TENANT_A };

  // Seed an onsite outlet and building
  db.exec(`
    INSERT INTO outlets (id, tenant_id, location_id, name, slug, status)
    VALUES ('outlet-lounge', '${TENANT_A}', 'loc-catskills', 'The Canteen Lounge', 'canteen-lounge', 'published');
  `);

  // 3a. Onsite Event with Building
  const bldgEventReq = new Request("https://admin.test/api/admin/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "evt-bldg",
      locationId: "loc-catskills",
      title: "Lobby Acoustic Sessions",
      slug: "lobby-acoustic",
      shortDescription: "Acoustic folk by the stone fireplace.",
      venueType: "onsite",
      venueBuildingId: "bldg-catskills-main",
      timeZone: "America/New_York",
      startsAt: "2026-06-15T20:00:00",
      endsAt: "2026-06-15T22:00:00",
      recurrenceType: "one_time",
      status: "published",
    }),
  });
  const bldgRes = await saveAdminEvent(bldgEventReq, env, undefined, auth(portfolioAdmin));
  assert.equal(bldgRes.status, 201);

  // 3b. Onsite Event with Outlet
  const outletEventReq = new Request("https://admin.test/api/admin/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "evt-outlet",
      locationId: "loc-catskills",
      title: "Late Night Cider Tasting",
      slug: "cider-tasting",
      shortDescription: "Heirloom apple tastings with our cider maker.",
      venueType: "onsite",
      venueOutletId: "outlet-lounge",
      timeZone: "America/New_York",
      startsAt: "2026-06-20T21:00:00",
      endsAt: "2026-06-20T23:00:00",
      recurrenceType: "one_time",
      status: "published",
    }),
  });
  const outletRes = await saveAdminEvent(outletEventReq, env, undefined, auth(portfolioAdmin));
  assert.equal(outletRes.status, 201);

  // 3c. Custom venue event
  const customEventReq = new Request("https://admin.test/api/admin/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "evt-custom",
      locationId: "loc-catskills",
      title: "Mountain Trail Hike",
      slug: "trail-hike",
      shortDescription: "Morning trek up Giant Ledge.",
      venueType: "custom",
      venueName: "Giant Ledge Trailhead",
      timeZone: "America/New_York",
      startsAt: "2026-06-21T08:00:00",
      recurrenceType: "one_time",
      status: "published",
    }),
  });
  const customRes = await saveAdminEvent(customEventReq, env, undefined, auth(portfolioAdmin));
  assert.equal(customRes.status, 201);

  // 3d. Verify SQLite generated virtual columns
  const rawRow = db.prepare("SELECT * FROM events WHERE id = 'evt-custom'").get() as any;
  assert.equal(rawRow.description, rawRow.short_description);
  assert.equal(rawRow.venue, "Giant Ledge Trailhead");
  assert.equal(rawRow.recurrence_rule, "one_time");

  // 3e. Weekly event with weekdays
  const weeklyEventReq = new Request("https://admin.test/api/admin/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "evt-weekly",
      locationId: "loc-catskills",
      title: "Friday Firepit Social",
      slug: "friday-firepit",
      shortDescription: "S'mores and whiskey cocktails by the roaring fire.",
      venueType: "custom",
      venueName: "The Main Firepit",
      timeZone: "America/New_York",
      startsAt: "2026-06-05T19:00:00",
      endsAt: "2026-06-05T22:00:00",
      recurrenceType: "weekly",
      repeatEvery: 1,
      recurrenceEndAt: "2026-10-30T23:59:59",
      weekdays: [5], // Friday
      status: "published",
    }),
  });
  const weeklyRes = await saveAdminEvent(weeklyEventReq, env, undefined, auth(portfolioAdmin));
  assert.equal(weeklyRes.status, 201);

  const getWeeklyRes = await getAdminEvent(
    new Request("https://admin.test/api/admin/events/evt-weekly"),
    env,
    "evt-weekly",
    auth(portfolioAdmin),
  );
  assert.equal(getWeeklyRes.status, 200);
  const getWeeklyBody = await getWeeklyRes.json() as any;
  assert.deepEqual(getWeeklyBody.event.weekdays, [5]);
});

test("4. Onsite Scope Validation (rejecting cross-property building or outlet venues)", async () => {
  const db = makeDb();
  const d1 = makeD1Adapter(db);
  const env: any = { DB: d1, TENANT_ID: TENANT_A };

  // Seed Nashville outlet
  db.exec(`
    INSERT INTO outlets (id, tenant_id, location_id, name, slug, status)
    VALUES ('outlet-nashville-bar', '${TENANT_A}', 'loc-nashville', 'The Parlor Bar', 'parlor-bar', 'published');
  `);

  // 4a. API rejection: Onsite event for Catskills pointing to Nashville building
  const badBldgReq = new Request("https://admin.test/api/admin/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "evt-mismatched-bldg",
      locationId: "loc-catskills",
      title: "Mismatched Building Event",
      venueType: "onsite",
      venueBuildingId: "bldg-nashville-mansion", // Belongs to Nashville, not Catskills!
      timeZone: "America/New_York",
      startsAt: "2026-07-01T18:00:00",
      recurrenceType: "one_time",
    }),
  });
  const badBldgRes = await saveAdminEvent(badBldgReq, env, undefined, auth(portfolioAdmin));
  assert.equal(badBldgRes.status, 400);
  const badBldgBody = await badBldgRes.json() as any;
  assert.equal(badBldgBody.error, "venue_scope_mismatch");

  // 4b. API rejection: Onsite event for Catskills pointing to Nashville outlet
  const badOutletReq = new Request("https://admin.test/api/admin/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "evt-mismatched-outlet",
      locationId: "loc-catskills",
      title: "Mismatched Outlet Event",
      venueType: "onsite",
      venueOutletId: "outlet-nashville-bar", // Belongs to Nashville, not Catskills!
      timeZone: "America/New_York",
      startsAt: "2026-07-01T18:00:00",
      recurrenceType: "one_time",
    }),
  });
  const badOutletRes = await saveAdminEvent(badOutletReq, env, undefined, auth(portfolioAdmin));
  assert.equal(badOutletRes.status, 400);
  const badOutletBody = await badOutletRes.json() as any;
  assert.equal(badOutletBody.error, "venue_scope_mismatch");

  // 4c. Database composite FK rejection: direct SQLite insertion bypass attempt
  assert.throws(
    () => {
      db.prepare(`
        INSERT INTO events (
          id, tenant_id, location_id, title, venue_type, venue_building_id,
          time_zone, starts_at, recurrence_type, repeat_every, display_flag, status
        ) VALUES (
          'evt-raw-bypass', '${TENANT_A}', 'loc-catskills', 'Raw Bypass', 'onsite', 'bldg-nashville-mansion',
          'America/New_York', '2026-07-01T18:00:00', 'one_time', 1, 1, 'draft'
        )
      `).run();
    },
    /FOREIGN KEY constraint failed/i,
  );
});

test("5. Weekday Recurrence keeping local wall-clock time across DST transitions", async () => {
  // Weekly event on Sunday at 10:00 AM America/New_York spanning March (EST -> EDT) and November (EDT -> EST)
  // 10:00 AM EST on 2026-03-01 is 15:00:00 UTC
  const eventRow = {
    id: "evt-sunday-yoga",
    title: "Sunday Morning Yoga",
    starts_at: "2026-03-01T15:00:00.000Z",
    ends_at: "2026-03-01T16:00:00.000Z",
    time_zone: "America/New_York",
    recurrence_type: "weekly",
    repeat_every: 1,
    recurrence_end_at: "2026-11-15T23:59:59.000Z",
    display_flag: 1,
    venue_type: "custom",
    venue_name: "The Yoga Barn",
    adults_only_21: 0,
  };

  const schedule = toEventSchedule(eventRow, "America/New_York", [0]); // Sunday = 0

  // Spring transition: 2026-03-08 is spring forward in America/New_York
  const marchOccurrences = expandEventOccurrences(schedule, "2026-03-01", "2026-03-20");
  assert.equal(marchOccurrences.length, 3); // March 1, March 8 (spring forward Sunday), March 15

  const march1 = marchOccurrences.find((o) => o.localDate === "2026-03-01")!;
  const march15 = marchOccurrences.find((o) => o.localDate === "2026-03-15")!;
  assert.equal(march1.startsAt, "2026-03-01T15:00:00.000Z"); // EST (UTC-5): 10:00 AM local
  assert.equal(march15.startsAt, "2026-03-15T14:00:00.000Z"); // EDT (UTC-4): 10:00 AM local

  // Fall transition: 2026-11-01 is fall back in America/New_York
  const novOccurrences = expandEventOccurrences(schedule, "2026-10-25", "2026-11-05");
  assert.equal(novOccurrences.length, 2); // Oct 25 (EDT), Nov 1 (fall back Sunday, EST)
  const oct25 = novOccurrences.find((o) => o.localDate === "2026-10-25")!;
  const nov1 = novOccurrences.find((o) => o.localDate === "2026-11-01")!;
  assert.equal(oct25.startsAt, "2026-10-25T14:00:00.000Z"); // EDT (UTC-4): 10:00 AM local
  assert.equal(nov1.startsAt, "2026-11-01T15:00:00.000Z"); // EST (UTC-5): 10:00 AM local
});

test("6. Editorial Publication Write-Through for Outlets and Events", async () => {
  const db = makeDb();
  const d1 = makeD1Adapter(db);
  const env: any = { DB: d1, TENANT_ID: TENANT_A };

  // Seed canonical owner entities in DB
  db.exec(`
    INSERT INTO outlets (id, tenant_id, location_id, name, slug, status)
    VALUES ('outlet-moonlight', '${TENANT_A}', 'loc-catskills', 'Moonlight Cantina (Draft)', 'moonlight-cantina', 'draft');

    INSERT INTO events (id, tenant_id, location_id, title, starts_at, recurrence_type, repeat_every, display_flag, status)
    VALUES ('evt-whiskey', '${TENANT_A}', 'loc-catskills', 'Whiskey Wednesdays (Draft)', '2026-08-05T19:00:00', 'weekly', 1, 1, 'draft');
  `);

  // 6a. Draft, Revise, Inspect, and Publish an Outlet with coordinates and address
  const outletDraftReq = new Request("https://admin.test/api/content/drafts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      kind: "outlet",
      slug: "moonlight-cantina",
      locationId: "loc-catskills",
      entityLink: { outletId: "outlet-moonlight" },
      payload: {
        name: "Moonlight Cantina",
        outletName: "Moonlight Cantina & Bar",
        slug: "moonlight-cantina",
        status: "published",
        shortDescription: "Late night tacos and mezcal cocktails.",
        hoursOfOperation: "Fri-Sun 6pm-2am",
        addressLine1: "682 Big Indian Rd",
        city: "Big Indian",
        state: "NY",
        postalCode: "12410",
        latitude: 42.1487,
        longitude: -74.5182,
      },
    }),
  });
  const draftRes = await createEditorDraft(
    { request: outletDraftReq, env, waitUntil: () => {} },
    auth(portfolioAdmin),
  );
  assert.equal(draftRes.status, 201);
  const draftBody = await draftRes.json() as any;
  const itemId = draftBody.id;

  // Revise the outlet draft coordinates before publishing
  const reviseOutletReq = new Request(`https://admin.test/api/content/items/${itemId}/draft`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      expectedRevisionId: draftBody.revisionId,
      payload: {
        name: "Moonlight Cantina",
        outletName: "Moonlight Cantina & Bar",
        slug: "moonlight-cantina",
        status: "published",
        shortDescription: "Late night tacos and mezcal cocktails.",
        hoursOfOperation: "Fri-Sun 6pm-2am",
        addressLine1: "682 Big Indian Rd",
        city: "Big Indian",
        state: "NY",
        postalCode: "12410",
        latitude: 42.1495,
        longitude: -74.5191,
      },
    }),
  });
  const reviseOutletRes = await saveEditorDraft(
    { request: reviseOutletReq, env, waitUntil: () => {} },
    itemId,
    auth(portfolioAdmin),
  );
  assert.equal(reviseOutletRes.status, 200);

  // Inspect editor item preview before publish
  const getOutletItemRes = await getEditorItem(
    { request: new Request(`https://admin.test/api/content/items/${itemId}`), env, waitUntil: () => {} },
    itemId,
    auth(portfolioAdmin),
  );
  assert.equal(getOutletItemRes.status, 200);
  const getOutletItemBody = await getOutletItemRes.json() as any;
  assert.equal(getOutletItemBody.preview.latitude, 42.1495);
  assert.equal(getOutletItemBody.preview.longitude, -74.5191);

  // Publish the outlet draft
  const publishReq = new Request(`https://admin.test/api/content/items/${itemId}/publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  const pubRes = await publishEditorItem(
    { request: publishReq, env, waitUntil: () => {} },
    itemId,
    auth(portfolioAdmin),
  );
  assert.equal(pubRes.status, 200);

  // Verify write-through landed in canonical outlets table & Admin resource fields render coordinates
  const publishedOutlet = db.prepare(
    "SELECT * FROM outlets WHERE tenant_id = ? AND slug = ?",
  ).get(TENANT_A, "moonlight-cantina") as any;
  assert.ok(publishedOutlet);
  assert.equal(publishedOutlet.name, "Moonlight Cantina");
  assert.equal(publishedOutlet.status, "published");
  assert.equal(publishedOutlet.latitude, 42.1495);
  assert.equal(publishedOutlet.longitude, -74.5191);

  const adminOutletsRes = await listAdminOutlets(
    new Request("https://admin.test/api/admin/outlets?locationId=loc-catskills"),
    env,
    auth(portfolioAdmin),
  );
  const adminOutletsPayload = await adminOutletsRes.json();
  const outletRows = recordsFromResponse(adminOutletsPayload, RESOURCE_SECTIONS.outlets);
  const outletDisplay = Object.fromEntries(
    displayFields(outletRows[0], RESOURCE_SECTIONS.outlets).map((f) => [f.label, f.value]),
  );
  assert.equal(outletDisplay.Latitude, "42.1495");
  assert.equal(outletDisplay.Longitude, "-74.5191");
  assert.equal(outletDisplay.Address, "682 Big Indian Rd");

  // Archive the outlet item
  const archiveReq = new Request(`https://admin.test/api/content/items/${itemId}/archive`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  const archRes = await archiveEditorItem(
    { request: archiveReq, env, waitUntil: () => {} },
    itemId,
    auth(portfolioAdmin),
  );
  assert.equal(archRes.status, 200);

  const archivedOutlet = db.prepare(
    "SELECT * FROM outlets WHERE tenant_id = ? AND slug = ?",
  ).get(TENANT_A, "moonlight-cantina") as any;
  assert.equal(archivedOutlet.status, "archived");

  // 6b. Draft, Revise, Inspect, and Publish an Event with Venue Address & Recurrence Weekdays
  const eventDraftReq = new Request("https://admin.test/api/content/drafts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      kind: "event",
      slug: "whiskey-tasting-wednesdays",
      locationId: "loc-catskills",
      entityLink: { eventId: "evt-whiskey" },
      payload: {
        title: "Whiskey Wednesdays",
        slug: "whiskey-wednesdays",
        shortDescription: "Curated bourbon flights in the parlor.",
        venueType: "custom",
        venueName: "The Parlor Room",
        venueAddress: "682 Big Indian Rd, Big Indian, NY 12410",
        timeZone: "America/New_York",
        startsAt: "2026-08-05T19:00:00",
        endsAt: "2026-08-05T21:00:00",
        recurrenceType: "weekly",
        repeatEvery: 1,
        recurrenceEndAt: "2026-10-28T23:59:59",
        weekdays: [3], // Wednesday
        status: "published",
      },
    }),
  });
  const evtDraftRes = await createEditorDraft(
    { request: eventDraftReq, env, waitUntil: () => {} },
    auth(portfolioAdmin),
  );
  assert.equal(evtDraftRes.status, 201);
  const evtDraftBody = await evtDraftRes.json() as any;
  const evtItemId = evtDraftBody.id;

  // Revise the event draft venueAddress before publishing
  const reviseEvtReq = new Request(`https://admin.test/api/content/items/${evtItemId}/draft`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      expectedRevisionId: evtDraftBody.revisionId,
      payload: {
        title: "Whiskey Wednesdays",
        slug: "whiskey-wednesdays",
        shortDescription: "Curated bourbon flights in the parlor.",
        venueType: "custom",
        venueName: "The Parlor Room",
        venueAddress: "700 Big Indian Rd, Suite B, Big Indian, NY 12410",
        timeZone: "America/New_York",
        startsAt: "2026-08-05T19:00:00",
        endsAt: "2026-08-05T21:00:00",
        recurrenceType: "weekly",
        repeatEvery: 1,
        recurrenceEndAt: "2026-10-28T23:59:59",
        weekdays: [3, 5],
        status: "published",
      },
    }),
  });
  const reviseEvtRes = await saveEditorDraft(
    { request: reviseEvtReq, env, waitUntil: () => {} },
    evtItemId,
    auth(portfolioAdmin),
  );
  assert.equal(reviseEvtRes.status, 200);

  // Publish event draft
  const evtPubReq = new Request(`https://admin.test/api/content/items/${evtItemId}/publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  const evtPubRes = await publishEditorItem(
    { request: evtPubReq, env, waitUntil: () => {} },
    evtItemId,
    auth(portfolioAdmin),
  );
  assert.equal(evtPubRes.status, 200);

  // Verify write-through landed in canonical events table & event_recurrence_weekdays
  const publishedEvent = db.prepare(
    "SELECT * FROM events WHERE tenant_id = ? AND slug = ?",
  ).get(TENANT_A, "whiskey-wednesdays") as any;
  assert.ok(publishedEvent);
  assert.equal(publishedEvent.title, "Whiskey Wednesdays");
  assert.equal(publishedEvent.status, "published");
  assert.equal(publishedEvent.venue_address, "700 Big Indian Rd, Suite B, Big Indian, NY 12410");

  const weekdaysRows = db.prepare(
    "SELECT weekday FROM event_recurrence_weekdays WHERE tenant_id = ? AND event_id = ? ORDER BY weekday",
  ).all(TENANT_A, publishedEvent.id) as any[];
  assert.deepEqual(weekdaysRows.map((r) => r.weekday), [3, 5]);

  const adminEventsRes = await listAdminEvents(
    new Request("https://admin.test/api/admin/events?locationId=loc-catskills"),
    env,
    auth(portfolioAdmin),
  );
  const adminEventsPayload = await adminEventsRes.json();
  const eventRows = recordsFromResponse(adminEventsPayload, RESOURCE_SECTIONS.events);
  const eventDisplay = Object.fromEntries(
    displayFields(eventRows[0], RESOURCE_SECTIONS.events).map((f) => [f.label, f.value]),
  );
  assert.equal(eventDisplay["Venue address"], "700 Big Indian Rd, Suite B, Big Indian, NY 12410");
  assert.equal(eventDisplay.Weekdays, "[3,5]");
});

test("7. Direct-ID overwrite rejection across properties & NULL-location authorization", async () => {
  const db = makeDb();
  const d1 = makeD1Adapter(db);
  const env: any = { DB: d1, TENANT_ID: TENANT_A };

  // Seed an outlet and event belonging to Nashville
  db.exec(`
    INSERT INTO outlets (id, tenant_id, location_id, outlet_type_id, name, slug, status)
    VALUES ('outlet-nash-bar', '${TENANT_A}', 'loc-nashville', '4f8dbe9c0a99353279b971327c3790c3', 'Nashville Bar', 'nash-bar', 'published');

    INSERT INTO events (id, tenant_id, location_id, title, slug, venue_type, venue_name, starts_at, status)
    VALUES ('evt-nash-party', '${TENANT_A}', 'loc-nashville', 'Nashville Party', 'nash-party', 'custom', 'Nashville Spot', '2026-07-01T20:00:00', 'published');
  `);

  // Catskills admin attempts to overwrite existing Nashville outlet via targetId -> 403
  const crossOutletReq = new Request("https://admin.test/api/admin/outlets", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "outlet-nash-bar",
      locationId: "loc-catskills",
      name: "Hacked Bar",
      slug: "hacked-bar",
      typeId: "bar",
      status: "published",
    }),
  });
  const crossOutletRes = await saveAdminOutlet(crossOutletReq, env, undefined, auth(catskillsAdmin));
  assert.equal(crossOutletRes.status, 403);

  // Catskills admin attempts to overwrite existing Nashville event via targetId -> 403
  const crossEventReq = new Request("https://admin.test/api/admin/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "evt-nash-party",
      locationId: "loc-catskills",
      title: "Hacked Party",
      slug: "hacked-party",
      venueType: "custom",
      venueName: "Hacked Venue",
      timeZone: "America/New_York",
      startsAt: "2026-07-01T20:00:00",
      recurrenceType: "one_time",
      status: "published",
    }),
  });
  const crossEventRes = await saveAdminEvent(crossEventReq, env, undefined, auth(catskillsAdmin));
  assert.equal(crossEventRes.status, 403);

  // Catskills admin attempts NULL-location outlet creation -> 403
  const nullOutletReq = new Request("https://admin.test/api/admin/outlets", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Tenant Wide Outlet",
      slug: "tenant-wide-outlet",
      typeId: "shop",
      locationId: null,
      status: "published",
    }),
  });
  const nullOutletDenied = await saveAdminOutlet(nullOutletReq.clone(), env, undefined, auth(catskillsAdmin));
  assert.equal(nullOutletDenied.status, 403);

  // Portfolio admin creates NULL-location outlet -> 201
  const nullOutletAllowed = await saveAdminOutlet(nullOutletReq.clone(), env, undefined, auth(portfolioAdmin));
  assert.equal(nullOutletAllowed.status, 201);

  // ---------------------------------------------------------------------------
  // Concurrent scope move between pre-read SELECT and UPDATE/DELETE
  // ---------------------------------------------------------------------------
  db.exec(`
    INSERT INTO outlets (id, tenant_id, location_id, outlet_type_id, name, slug, status)
    VALUES ('outlet-race', '${TENANT_A}', 'loc-catskills', '4f8dbe9c0a99353279b971327c3790c3', 'Catskills Saloon', 'catskills-saloon', 'published');

    INSERT INTO events (id, tenant_id, location_id, title, slug, venue_type, venue_name, starts_at, recurrence_type, repeat_every, status, updated_at)
    VALUES ('evt-race', '${TENANT_A}', 'loc-catskills', 'Catskills Jam', 'catskills-jam', 'custom', 'Barn', '2026-07-01T20:00:00', 'weekly', 1, 'published', '2026-01-01T00:00:00.000Z');

    INSERT INTO event_recurrence_weekdays (tenant_id, event_id, weekday)
    VALUES ('${TENANT_A}', 'evt-race', 2), ('${TENANT_A}', 'evt-race', 4);
  `);

  function makeRaceD1(onAfterFirstSelect: () => void) {
    let triggered = false;
    return {
      ...d1,
      prepare(sql: string) {
        const stmt = d1.prepare(sql);
        return {
          ...stmt,
          bind(...args: unknown[]) {
            stmt.bind(...args);
            return this;
          },
          async first(col?: string) {
            const res = await stmt.first(col);
            if (!triggered && /SELECT location_id/i.test(sql)) {
              triggered = true;
              onAfterFirstSelect();
            }
            return res;
          },
        };
      },
    };
  }

  // 7a. Outlet PUT: concurrent move from loc-catskills to loc-nashville before UPDATE
  const raceOutletPutEnv: any = {
    DB: makeRaceD1(() => {
      db.exec(`UPDATE outlets SET location_id = 'loc-nashville' WHERE id = 'outlet-race'`);
    }),
    TENANT_ID: TENANT_A,
  };
  const raceOutletPutRes = await saveAdminOutlet(
    new Request("https://admin.test/api/admin/outlets/outlet-race", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        locationId: "loc-catskills",
        name: "Hijacked Saloon",
        slug: "catskills-saloon",
        status: "published",
      }),
    }),
    raceOutletPutEnv,
    "outlet-race",
    auth(catskillsAdmin),
  );
  assert.equal(raceOutletPutRes.status, 403);
  const outletAfterPutRace = db.prepare("SELECT name, location_id FROM outlets WHERE id = 'outlet-race'").get() as any;
  assert.equal(outletAfterPutRace.name, "Catskills Saloon");
  assert.equal(outletAfterPutRace.location_id, "loc-nashville");

  // Reset outlet-race to loc-catskills and test concurrent move before DELETE
  db.exec(`UPDATE outlets SET location_id = 'loc-catskills' WHERE id = 'outlet-race'`);
  const raceOutletDelEnv: any = {
    DB: makeRaceD1(() => {
      db.exec(`UPDATE outlets SET location_id = 'loc-nashville' WHERE id = 'outlet-race'`);
    }),
    TENANT_ID: TENANT_A,
  };
  const raceOutletDelRes = await deleteAdminOutlet(
    new Request("https://admin.test/api/admin/outlets/outlet-race", { method: "DELETE" }),
    raceOutletDelEnv,
    "outlet-race",
    auth(catskillsAdmin),
  );
  assert.equal(raceOutletDelRes.status, 403);
  const outletAfterDelRace = db.prepare("SELECT id, location_id FROM outlets WHERE id = 'outlet-race'").get() as any;
  assert.ok(outletAfterDelRace, "Outlet must not be deleted after concurrent scope change");
  assert.equal(outletAfterDelRace.location_id, "loc-nashville");

  // 7b. Event PUT: concurrent move from loc-catskills to loc-nashville before batch UPDATE + weekdays
  const raceEventPutEnv: any = {
    DB: makeRaceD1(() => {
      db.exec(`UPDATE events SET location_id = 'loc-nashville' WHERE id = 'evt-race'`);
    }),
    TENANT_ID: TENANT_A,
  };
  const raceEventPutRes = await saveAdminEvent(
    new Request("https://admin.test/api/admin/events/evt-race", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        locationId: "loc-catskills",
        title: "Hijacked Jam",
        slug: "catskills-jam",
        venueType: "custom",
        venueName: "Barn",
        startsAt: "2026-07-01T20:00:00",
        recurrenceType: "weekly",
        repeatEvery: 1,
        weekdays: [6], // Attempt to overwrite weekdays to Saturday
        status: "published",
      }),
    }),
    raceEventPutEnv,
    "evt-race",
    auth(catskillsAdmin),
  );
  assert.equal(raceEventPutRes.status, 403);
  const eventAfterPutRace = db.prepare("SELECT title, location_id FROM events WHERE id = 'evt-race'").get() as any;
  assert.equal(eventAfterPutRace.title, "Catskills Jam");
  assert.equal(eventAfterPutRace.location_id, "loc-nashville");
  const weekdaysAfterPutRace = db.prepare(
    "SELECT weekday FROM event_recurrence_weekdays WHERE event_id = 'evt-race' ORDER BY weekday",
  ).all() as any[];
  assert.deepEqual(
    weekdaysAfterPutRace.map((r) => r.weekday),
    [2, 4],
    "Weekday batch must not execute when parent event update is rejected due to scope move",
  );

  // 7c. Event DELETE (and archive=true): concurrent move from loc-catskills to loc-nashville
  db.exec(`UPDATE events SET location_id = 'loc-catskills' WHERE id = 'evt-race'`);
  const raceEventArchEnv: any = {
    DB: makeRaceD1(() => {
      db.exec(`UPDATE events SET location_id = 'loc-nashville' WHERE id = 'evt-race'`);
    }),
    TENANT_ID: TENANT_A,
  };
  const raceEventArchRes = await deleteAdminEvent(
    new Request("https://admin.test/api/admin/events/evt-race?archive=true", { method: "DELETE" }),
    raceEventArchEnv,
    "evt-race",
    auth(catskillsAdmin),
  );
  assert.equal(raceEventArchRes.status, 403);
  const eventAfterArchRace = db.prepare("SELECT status FROM events WHERE id = 'evt-race'").get() as any;
  assert.equal(eventAfterArchRace.status, "published");

  db.exec(`UPDATE events SET location_id = 'loc-catskills' WHERE id = 'evt-race'`);
  const raceEventDelEnv: any = {
    DB: makeRaceD1(() => {
      db.exec(`UPDATE events SET location_id = 'loc-nashville' WHERE id = 'evt-race'`);
    }),
    TENANT_ID: TENANT_A,
  };
  const raceEventDelRes = await deleteAdminEvent(
    new Request("https://admin.test/api/admin/events/evt-race", { method: "DELETE" }),
    raceEventDelEnv,
    "evt-race",
    auth(catskillsAdmin),
  );
  assert.equal(raceEventDelRes.status, 403);
  const eventAfterDelRace = db.prepare("SELECT id FROM events WHERE id = 'evt-race'").get() as any;
  assert.ok(eventAfterDelRace, "Event must not be deleted after concurrent scope move");
  const weekdaysAfterDelRace = db.prepare(
    "SELECT weekday FROM event_recurrence_weekdays WHERE event_id = 'evt-race' ORDER BY weekday",
  ).all() as any[];
  assert.deepEqual(weekdaysAfterDelRace.map((r) => r.weekday), [2, 4]);

  // 7d. Deterministic same-millisecond concurrent writers regression:
  // Two writers read the same initial event version in the exact same millisecond.
  // Writer A wins (200) and writes weekdays [1, 3, 5]; Writer B loses CAS (409)
  // and must NOT overwrite Writer A's winning recurrence weekdays with [0, 6].
  db.exec(`
    UPDATE events SET location_id = 'loc-catskills', title = 'Initial Jam', updated_at = '2026-01-01T00:00:00.000Z' WHERE id = 'evt-race';
  `);

  let preReadCount = 0;
  let releaseBothPreReads!: () => void;
  const bothPreReadsReady = new Promise<void>((resolve) => {
    releaseBothPreReads = resolve;
  });

  const barrierD1 = {
    ...d1,
    prepare(sql: string) {
      const stmt = d1.prepare(sql);
      return {
        ...stmt,
        bind(...args: unknown[]) {
          stmt.bind(...args);
          return this;
        },
        async first(col?: string) {
          const res = await stmt.first(col);
          if (/SELECT location_id, mutation_version FROM events/i.test(sql)) {
            preReadCount += 1;
            if (preReadCount === 2) {
              releaseBothPreReads();
            }
            await bothPreReadsReady;
          }
          return res;
        },
      };
    },
  };

  const origToISOString = Date.prototype.toISOString;
  const origDateNow = Date.now;
  Date.prototype.toISOString = () => "2026-12-14T23:50:00.000Z";
  Date.now = () => 1797292200000;
  try {
    const barrierEnv: any = { DB: barrierD1, TENANT_ID: TENANT_A };
    const writerAReq = new Request("https://admin.test/api/admin/events/evt-race", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        locationId: "loc-catskills",
        title: "Winner Event",
        slug: "catskills-jam",
        venueType: "custom",
        venueName: "Barn",
        startsAt: "2026-07-01T20:00:00",
        recurrenceType: "weekly",
        repeatEvery: 1,
        weekdays: [1, 3, 5],
        status: "published",
      }),
    });
    const writerBReq = new Request("https://admin.test/api/admin/events/evt-race", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        locationId: "loc-catskills",
        title: "Loser Event",
        slug: "catskills-jam",
        venueType: "custom",
        venueName: "Barn",
        startsAt: "2026-07-01T20:00:00",
        recurrenceType: "weekly",
        repeatEvery: 1,
        weekdays: [0, 6],
        status: "published",
      }),
    });

    const [resA, resB] = await Promise.all([
      saveAdminEvent(writerAReq, barrierEnv, "evt-race", auth(catskillsAdmin)),
      saveAdminEvent(writerBReq, barrierEnv, "evt-race", auth(catskillsAdmin)),
    ]);

    assert.equal(resA.status, 200, "First writer should win CAS update");
    assert.equal(resB.status, 409, "Second concurrent writer in same millisecond should fail CAS with 409");

    const finalEvent = db.prepare("SELECT title, updated_at, mutation_version, julianday(updated_at) AS audit_julian FROM events WHERE id = 'evt-race'").get() as any;
    assert.equal(finalEvent.title, "Winner Event");
    assert.equal(finalEvent.updated_at, "2026-12-14T23:50:00.000Z");
    assert.ok(Number.isFinite(finalEvent.audit_julian));
    assert.match(finalEvent.mutation_version, /^[0-9a-f-]{36}$/);
    const winnerVersion = finalEvent.mutation_version;
    db.exec("UPDATE events SET title = 'Published elsewhere' WHERE id = 'evt-race'");
    const externalVersion = db.prepare("SELECT mutation_version FROM events WHERE id = 'evt-race'").get() as any;
    assert.notEqual(externalVersion.mutation_version, winnerVersion);

    const finalWeekdays = db.prepare(
      "SELECT weekday FROM event_recurrence_weekdays WHERE event_id = 'evt-race' ORDER BY weekday",
    ).all() as any[];
    assert.deepEqual(
      finalWeekdays.map((r) => r.weekday),
      [1, 3, 5],
      "Rejected same-millisecond concurrent writer must not overwrite winning writer's recurrence weekdays",
    );
  } finally {
    Date.prototype.toISOString = origToISOString;
    Date.now = origDateNow;
  }
});

test("8. Activity catalog portfolio-only authorization & property-scoped assignment filtering", async () => {
  const db = makeDb();
  const d1 = makeD1Adapter(db);
  const env: any = { DB: d1, TENANT_ID: TENANT_A };

  // Catskills admin attempts to create catalog activity -> 403
  const catReq = new Request("https://admin.test/api/admin/activities", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Canoeing",
      slug: "canoeing",
      category: "outdoor",
      season: "summer",
      status: "published",
    }),
  });
  const catDenied = await saveAdminActivity(catReq, env, undefined, auth(catskillsAdmin));
  assert.equal(catDenied.status, 403);

  // Portfolio admin creates catalog activity -> 201
  const catAllowed = await saveAdminActivity(catReq, env, undefined, auth(portfolioAdmin));
  assert.equal(catAllowed.status, 201);
  const actBody = await catAllowed.json() as any;
  const actId = actBody.activity.id;

  // Portfolio admin assigns activity to Catskills and Nashville
  await saveActivityLocationAssignment(
    new Request(`https://admin.test/api/admin/activities/${actId}/locations/loc-catskills`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isFeatured: true, displayOrder: 1 }),
    }),
    env,
    actId,
    "loc-catskills",
    auth(portfolioAdmin),
  );
  await saveActivityLocationAssignment(
    new Request(`https://admin.test/api/admin/activities/${actId}/locations/loc-nashville`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isFeatured: false, displayOrder: 2 }),
    }),
    env,
    actId,
    "loc-nashville",
    auth(portfolioAdmin),
  );

  // Catskills admin gets activity -> only Catskills location is visible
  const getCatskillsRes = await getAdminActivity(
    new Request(`https://admin.test/api/admin/activities/${actId}`),
    env,
    actId,
    auth(catskillsAdmin),
  );
  assert.equal(getCatskillsRes.status, 200);
  const getCatskillsBody = await getCatskillsRes.json() as any;
  assert.equal(getCatskillsBody.activity.locations.length, 1);
  assert.equal(getCatskillsBody.activity.locations[0].location_id, "loc-catskills");

  // Portfolio admin gets activity -> both locations visible and locationIds populated
  const getPortfolioRes = await getAdminActivity(
    new Request(`https://admin.test/api/admin/activities/${actId}`),
    env,
    actId,
    auth(portfolioAdmin),
  );
  assert.equal(getPortfolioRes.status, 200);
  const getPortfolioBody = await getPortfolioRes.json() as any;
  assert.equal(getPortfolioBody.activity.locations.length, 2);
  assert.deepEqual(getPortfolioBody.activity.locationIds.sort(), ["loc-catskills", "loc-nashville"]);

  // Verify RESOURCE_SECTIONS["local-insights"] displays Property assignments
  const listPortfolioActsRes = await listAdminActivities(
    new Request("https://admin.test/api/admin/activities"),
    env,
    auth(portfolioAdmin),
  );
  const listPortfolioActsPayload = await listPortfolioActsRes.json();
  const actRows = recordsFromResponse(listPortfolioActsPayload, RESOURCE_SECTIONS["local-insights"]);
  const actDisplay = Object.fromEntries(
    displayFields(actRows[0], RESOURCE_SECTIONS["local-insights"]).map((f) => [f.label, f.value]),
  );
  assert.ok(actDisplay["Property assignments"].includes("loc-catskills"));
  assert.ok(actDisplay["Property assignments"].includes("loc-nashville"));

  // Catskills admin disables Catskills assignment -> locationIds updates
  const disableCatskillsRes = await saveActivityLocationAssignment(
    new Request(`https://admin.test/api/admin/activities/${actId}/locations/loc-catskills`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false, overrides: { seasonalNote: "Closed for winter" } }),
    }),
    env,
    actId,
    "loc-catskills",
    auth(catskillsAdmin),
  );
  assert.equal(disableCatskillsRes.status, 200);
  const afterDisableRes = await getAdminActivity(
    new Request(`https://admin.test/api/admin/activities/${actId}`),
    env,
    actId,
    auth(portfolioAdmin),
  );
  const afterDisableBody = await afterDisableRes.json() as any;
  assert.deepEqual(afterDisableBody.activity.locationIds, ["loc-nashville"]);

  // Catskills admin attempts to delete activity -> 403
  const delDenied = await deleteAdminActivity(
    new Request(`https://admin.test/api/admin/activities/${actId}`, { method: "DELETE" }),
    env,
    actId,
    auth(catskillsAdmin),
  );
  assert.equal(delDenied.status, 403);
});

test("9. Event occurrences publication filter, weekday hydration, and venue resolution", async () => {
  const db = makeDb();
  const d1 = makeD1Adapter(db);
  const env: any = { DB: d1, TENANT_ID: TENANT_A };

  // Save building for venue resolution
  db.exec(`
    INSERT OR IGNORE INTO buildings (id, tenant_id, location_id, name)
    VALUES ('bldg-lodge', '${TENANT_A}', 'loc-catskills', 'The Grand Lodge');
  `);

  // 1. Draft event -> should be excluded from occurrences
  db.exec(`
    INSERT INTO events (id, tenant_id, location_id, title, slug, venue_type, venue_name, time_zone, starts_at, recurrence_type, display_flag, status)
    VALUES ('evt-draft', '${TENANT_A}', 'loc-catskills', 'Draft Secret Show', 'draft-show', 'custom', 'Secret Spot', 'America/New_York', '2026-06-10T19:00:00', 'one_time', 1, 'draft');
  `);

  // 2. Archived event -> should be excluded
  db.exec(`
    INSERT INTO events (id, tenant_id, location_id, title, slug, venue_type, venue_name, time_zone, starts_at, recurrence_type, display_flag, status)
    VALUES ('evt-archived', '${TENANT_A}', 'loc-catskills', 'Past Summer Fest', 'past-fest', 'custom', 'Past Spot', 'America/New_York', '2026-06-11T19:00:00', 'one_time', 1, 'archived');
  `);

  // 3. Published weekly event with weekdays and building venue
  const weeklySaveRes = await saveAdminEvent(
    new Request("https://admin.test/api/admin/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "evt-weekly-pub",
        locationId: "loc-catskills",
        title: "Lodge Live Music",
        slug: "lodge-live-music",
        venueType: "onsite",
        venueBuildingId: "bldg-lodge",
        timeZone: "America/New_York",
        startsAt: "2026-06-01T20:00:00",
        endsAt: "2026-06-01T22:00:00",
        recurrenceType: "weekly",
        repeatEvery: 1,
        recurrenceEndAt: "2026-06-30T23:59:59",
        weekdays: [2, 4], // Tuesday, Thursday
        status: "published",
        displayFlag: true,
      }),
    }),
    env,
    undefined,
    auth(portfolioAdmin),
  );
  assert.equal(weeklySaveRes.status, 201);

  // Call eventOccurrences for June 2026
  const occReq = new Request("https://example.test/api/content/events/occurrences?from=2026-06-01&to=2026-06-30&locationId=loc-catskills");
  const occRes = await eventOccurrences(
    { request: occReq, env, waitUntil: () => {} },
    auth(portfolioAdmin),
  );
  assert.equal(occRes.status, 200);
  const occBody = await occRes.json() as any;

  // Verify draft and archived events are excluded
  const eventIds = new Set(occBody.occurrences.map((o: any) => o.eventId));
  assert.equal(eventIds.has("evt-draft"), false);
  assert.equal(eventIds.has("evt-archived"), false);
  assert.equal(eventIds.has("evt-weekly-pub"), true);

  // Verify venue resolution resolved bldg-lodge name "The Grand Lodge"
  const weeklyOccs = occBody.occurrences.filter((o: any) => o.eventId === "evt-weekly-pub");
  assert.ok(weeklyOccs.length >= 8); // At least 8 Tuesdays and Thursdays in June
  assert.equal(weeklyOccs[0].venue, "The Grand Lodge");

  // 4. Verify toEventSchedule legacy runtime fallback ordering:
  // When a row has recurrence_type = 'weekly', repeat_every = 1, venue_type = 'unknown',
  // adults_only_21 = 0, and no weekdays array passed, legacy recurrence_rule JSON must supply
  // weekdays, every, untilLocalDate, venueType, and adultsOnly without being overwritten.
  const legacyRuntimeSchedule = toEventSchedule({
    id: "evt-legacy-runtime",
    title: "Legacy Runtime Show",
    time_zone: "America/New_York",
    starts_at: "2026-06-01T20:00:00", // Monday (weekday 1)
    recurrence_type: "weekly",
    repeat_every: 1,
    recurrence_end_at: null,
    venue_type: "unknown",
    adults_only_21: 0,
    display_flag: 1,
    recurrence_rule: JSON.stringify({
      recurrenceRule: {
        type: "weekly",
        every: 2,
        weekdays: [2, 5], // Tuesday and Friday (not Monday anchor!)
        untilLocalDate: "2026-06-30",
      },
      venueType: "onsite",
      adultsOnly: true,
    }),
  });
  assert.equal(legacyRuntimeSchedule.recurrenceRule?.type, "weekly");
  assert.equal(legacyRuntimeSchedule.recurrenceRule?.every, 2);
  assert.deepEqual(legacyRuntimeSchedule.recurrenceRule?.weekdays, [2, 5]);
  assert.equal(legacyRuntimeSchedule.recurrenceRule?.untilLocalDate, "2026-06-30");
  assert.equal(legacyRuntimeSchedule.venueType, "onsite");
  assert.equal(legacyRuntimeSchedule.adultsOnly, true);

  // 5. Verify fail-closed behavior: unexpected DB errors in eventOccurrences or weekday query propagate
  const brokenEventsEnv: any = {
    DB: {
      prepare(sql: string) {
        if (/FROM events e/i.test(sql)) {
          return {
            bind() { return this; },
            async all() { throw new Error("simulated_events_query_failure"); },
          };
        }
        return d1.prepare(sql);
      },
    },
    TENANT_ID: TENANT_A,
  };
  await assert.rejects(
    () =>
      eventOccurrences(
        { request: occReq, env: brokenEventsEnv, waitUntil: () => {} },
        auth(portfolioAdmin),
      ),
    /simulated_events_query_failure/,
  );

  const brokenWeekdaysEnv: any = {
    DB: {
      prepare(sql: string) {
        if (/FROM event_recurrence_weekdays/i.test(sql)) {
          return {
            bind() { return this; },
            async all() { throw new Error("simulated_weekdays_query_failure"); },
          };
        }
        return d1.prepare(sql);
      },
    },
    TENANT_ID: TENANT_A,
  };
  await assert.rejects(
    () =>
      eventOccurrences(
        { request: occReq, env: brokenWeekdaysEnv, waitUntil: () => {} },
        auth(portfolioAdmin),
      ),
    /simulated_weekdays_query_failure/,
  );
});

test("10. Predecessor editorial links migration and rollback safety", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");

  // Apply migrations up to 0021
  const migrationFiles = readdirSync(new URL("../migration-history/0001-0048/", import.meta.url))
    .filter((f) => f.endsWith(".sql") && f < "0046_" && !f.startsWith("0022_"))
    .sort();
  for (const file of migrationFiles) {
    db.exec(read(`migration-history/0001-0048/${file}`));
    if (file.includes("0001_baseline")) {
      db.exec(`
        INSERT OR IGNORE INTO tenants (id, slug, name) VALUES
          ('${TENANT_A}', 'urban-cowboy', 'Urban Cowboy');
      `);
    }
  }

  db.exec(`
    INSERT OR IGNORE INTO tenants (id, slug, name) VALUES ('${TENANT_A}', 'urban-cowboy', 'Urban Cowboy');
    INSERT OR IGNORE INTO locations (id, tenant_id, slug, name) VALUES ('loc-catskills', '${TENANT_A}', 'catskills', 'The Catskills');

    -- Insert legacy outlet and event
    INSERT INTO outlets (id, tenant_id, location_id, name, slug)
    VALUES ('legacy-outlet-1', '${TENANT_A}', 'loc-catskills', 'Legacy Dining', 'legacy-dining');

    INSERT INTO events (id, tenant_id, location_id, title, time_zone, starts_at, display_flag, recurrence_rule)
    VALUES (
      'legacy-event-1',
      '${TENANT_A}',
      'loc-catskills',
      'Legacy Concert',
      'America/New_York',
      '2026-07-07T18:00:00',
      1,
      '{"recurrenceRule":{"type":"weekly","every":2,"weekdays":[2,5],"timeZone":"America/New_York","localStartDate":"2026-07-07","localTime":"18:00","untilLocalDate":"2026-07-31"},"venueType":"onsite","adultsOnly":true}'
    );

    -- Insert content items and editorial entity links pointing to legacy outlet and event
    INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status)
    VALUES
      ('ci-1', '${TENANT_A}', 'loc-catskills', 'outlet', 'ci-outlet', 'draft'),
      ('ci-2', '${TENANT_A}', 'loc-catskills', 'event', 'ci-event', 'draft');

    INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, outlet_id, event_id)
    VALUES
      ('${TENANT_A}', 'ci-1', 'outlet', 'legacy-outlet-1', NULL),
      ('${TENANT_A}', 'ci-2', 'event', NULL, 'legacy-event-1');
  `);

  // Pre-migration occurrence schedule
  const preRow = db.prepare("SELECT * FROM events WHERE id = 'legacy-event-1'").get() as any;
  const preSchedule = toEventSchedule(preRow, "America/New_York");
  const preOccurrences = expandEventOccurrences(preSchedule, "2026-07-01", "2026-08-15");
  assert.ok(preOccurrences.length > 0);
  assert.equal(preSchedule.venueType, "onsite");
  assert.equal(preSchedule.adultsOnly, true);

  // Apply migration 0022
  const m0022 = read("migration-history/0001-0048/0022_cow161_outlets_events_activities.sql");
  db.exec(m0022);

  // Check FK integrity after migration
  const fkCheckAfterMigrate = db.prepare("PRAGMA foreign_key_check").all();
  assert.deepEqual(fkCheckAfterMigrate, []);

  // Post-migration occurrence parity check
  const postRow = db.prepare("SELECT * FROM events WHERE id = 'legacy-event-1'").get() as any;
  const postWeekdays = (
    db.prepare("SELECT weekday FROM event_recurrence_weekdays WHERE tenant_id = ? AND event_id = 'legacy-event-1' ORDER BY weekday").all(TENANT_A) as any[]
  ).map((r) => Number(r.weekday));
  assert.deepEqual(postWeekdays, [2, 5]);
  const postSchedule = toEventSchedule(postRow, "America/New_York", postWeekdays);
  const postOccurrences = expandEventOccurrences(postSchedule, "2026-07-01", "2026-08-15");
  assert.deepEqual(postOccurrences, preOccurrences);
  assert.equal(postSchedule.venueType, preSchedule.venueType);
  assert.equal(postSchedule.adultsOnly, preSchedule.adultsOnly);

  // Verify links are still intact
  const linksAfter = db.prepare("SELECT * FROM editorial_entity_links WHERE tenant_id = ? ORDER BY content_item_id").all(TENANT_A) as any[];
  assert.equal(linksAfter.length, 2);
  assert.equal(linksAfter[0].outlet_id, "legacy-outlet-1");
  assert.equal(linksAfter[1].event_id, "legacy-event-1");

  // Apply rollback down migration
  const rollbackSql = read("scripts/d1-rollback/0022_cow161_outlets_events_activities_down.sql");
  db.exec(rollbackSql);

  // Check FK integrity after rollback
  const fkCheckAfterRollback = db.prepare("PRAGMA foreign_key_check").all();
  assert.deepEqual(fkCheckAfterRollback, []);
});

test("11. Admin UI editor round-trip for Outlets (latitude/longitude), Events (venueAddress), and Local Insights location assignments", async () => {
  const db = makeDb();
  const d1 = makeD1Adapter(db);
  const env: any = { DB: d1, TENANT_ID: TENANT_A };

  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost" });
  globalThis.window = dom.window as any;
  globalThis.document = dom.window.document as any;
  Object.defineProperty(globalThis, "navigator", {
    value: dom.window.navigator,
    configurable: true,
    writable: true,
  });
  globalThis.Node = dom.window.Node as any;
  globalThis.NodeFilter = dom.window.NodeFilter as any;
  globalThis.Element = dom.window.Element as any;
  globalThis.HTMLElement = dom.window.HTMLElement as any;
  globalThis.HTMLInputElement = dom.window.HTMLInputElement as any;
  globalThis.HTMLSelectElement = dom.window.HTMLSelectElement as any;
  globalThis.HTMLTextAreaElement = dom.window.HTMLTextAreaElement as any;
  globalThis.Event = dom.window.Event as any;
  globalThis.CustomEvent = dom.window.CustomEvent as any;
  globalThis.MouseEvent = dom.window.MouseEvent as any;
  globalThis.KeyboardEvent = dom.window.KeyboardEvent as any;
  globalThis.FocusEvent = dom.window.FocusEvent as any;
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window) as any;
  globalThis.MutationObserver = dom.window.MutationObserver as any;

  const esbuild = (await import("esbuild")).default;
  const path = (await import("node:path")).default;
  const { mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const tmpDir = path.resolve("./tests/.tmp_test_cow161_ui");
  mkdirSync(tmpDir, { recursive: true });

  const entryFile = `${tmpDir}/entry.ts`;
  writeFileSync(
    entryFile,
    `
    export {
      OutletsAdminPanel,
      EventsAdminPanel,
      LocalInsightsAdminPanel,
    } from "../../admin-app/components/outlets-events/OutletsEventsInsightsPanels.tsx";
    export { AdminPropertyProvider } from "../../admin-app/lib/property-context.tsx";
    export { PORTFOLIO_PROPERTIES } from "../../admin-app/lib/blueprint-nav.ts";
    `,
  );

  esbuild.buildSync({
    entryPoints: [entryFile],
    outfile: `${tmpDir}/bundle.js`,
    bundle: true,
    format: "esm",
    packages: "external",
    jsx: "automatic",
  });

  const api: any = {
    async get(path: string) {
      if (path.startsWith("/api/admin/outlet-types")) {
        const res = await listAdminOutletTypes(new Request(`https://admin.test${path}`), env, auth(portfolioAdmin));
        return res.json();
      }
      if (path.startsWith("/api/admin/outlets")) {
        const res = await listAdminOutlets(new Request(`https://admin.test${path}`), env, auth(portfolioAdmin));
        return res.json();
      }
      if (path.startsWith("/api/admin/references")) {
        return { tenantId: TENANT_A, domains: { locations: [{ id: "loc-catskills", name: "The Catskills", slug: "catskills", tenant_id: TENANT_A }] } };
      }
      if (path.startsWith("/api/admin/events")) {
        const res = await listAdminEvents(new Request(`https://admin.test${path}`), env, auth(portfolioAdmin));
        return res.json();
      }
      if (path.startsWith("/api/admin/activities")) {
        const res = await listAdminActivities(new Request(`https://admin.test${path}`), env, auth(portfolioAdmin));
        return res.json();
      }
      if (path.startsWith("/api/d1/locations")) {
        return {
          items: [
            { id: "loc-catskills", name: "The Catskills" },
            { id: "loc-nashville", name: "Nashville" },
          ],
        };
      }
      return { items: [] };
    },
    async post(path: string, body: unknown) {
      const req = new Request(`https://admin.test${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (path === "/api/admin/outlets") {
        const res = await saveAdminOutlet(req, env, undefined, auth(portfolioAdmin));
        return res.json();
      }
      if (path === "/api/admin/events") {
        const res = await saveAdminEvent(req, env, undefined, auth(portfolioAdmin));
        return res.json();
      }
      if (path === "/api/admin/activities") {
        const res = await saveAdminActivity(req, env, undefined, auth(portfolioAdmin));
        return res.json();
      }
      throw new Error(`Unhandled POST ${path}`);
    },
    async put(path: string, body: unknown) {
      const req = new Request(`https://admin.test${path}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const outletMatch = path.match(/^\/api\/admin\/outlets\/([^/]+)$/);
      if (outletMatch) {
        const res = await saveAdminOutlet(req, env, outletMatch[1], auth(portfolioAdmin));
        return res.json();
      }
      const eventMatch = path.match(/^\/api\/admin\/events\/([^/]+)$/);
      if (eventMatch) {
        const res = await saveAdminEvent(req, env, eventMatch[1], auth(portfolioAdmin));
        return res.json();
      }
      const actLocMatch = path.match(/^\/api\/admin\/activities\/([^/]+)\/locations\/([^/]+)$/);
      if (actLocMatch) {
        const res = await saveActivityLocationAssignment(
          req,
          env,
          actLocMatch[1],
          actLocMatch[2],
          auth(portfolioAdmin),
        );
        return res.json();
      }
      throw new Error(`Unhandled PUT ${path}`);
    },
  };

  try {
    const React = await import("react");
    const { render, screen, fireEvent, act } = await import("@testing-library/react");
    const {
      OutletsAdminPanel,
      EventsAdminPanel,
      LocalInsightsAdminPanel,
      AdminPropertyProvider,
      PORTFOLIO_PROPERTIES,
    } = await import(`${tmpDir}/bundle.js?t=${Date.now()}`);

    // 11a. OutletsAdminPanel round-trip (latitude, longitude, address)
    const outletView = render(
      React.createElement(
        AdminPropertyProvider,
        { properties: PORTFOLIO_PROPERTIES, initialPropertyId: "all", isSwitchingDelivered: true },
        React.createElement(OutletsAdminPanel, { api }),
      ),
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    fireEvent.change(screen.getByLabelText("Outlet Name"), { target: { value: "Roberta's Pizza" } });
    fireEvent.change(screen.getByLabelText("Outlet Slug"), { target: { value: "robertas-pizza" } });
    fireEvent.change(screen.getByLabelText("Address Line 1"), { target: { value: "702 Woodland Ave" } });
    fireEvent.change(screen.getByLabelText("Latitude"), { target: { value: "36.1745" } });
    fireEvent.change(screen.getByLabelText("Longitude"), { target: { value: "-86.7489" } });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Create Outlet/i }));
      await new Promise((r) => setTimeout(r, 20));
    });

    const savedOutlet = db.prepare("SELECT * FROM outlets WHERE slug = 'robertas-pizza'").get() as any;
    assert.ok(savedOutlet);
    assert.equal(savedOutlet.latitude, 36.1745);
    assert.equal(savedOutlet.longitude, -86.7489);
    assert.equal(savedOutlet.address_line_1, "702 Woodland Ave");

    // Edit the existing outlet's coordinates in the UI and save via PUT
    fireEvent.change(screen.getByLabelText("Latitude"), { target: { value: "36.1751" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Save Outlet/i }));
      await new Promise((r) => setTimeout(r, 20));
    });
    const updatedOutlet = db.prepare("SELECT * FROM outlets WHERE slug = 'robertas-pizza'").get() as any;
    assert.equal(updatedOutlet.latitude, 36.1751);
    outletView.unmount();

    // 11b. EventsAdminPanel round-trip (venueAddress & weekdays)
    const eventView = render(
      React.createElement(
        AdminPropertyProvider,
        { properties: PORTFOLIO_PROPERTIES, initialPropertyId: "all", isSwitchingDelivered: true },
        React.createElement(EventsAdminPanel, { api, referenceApi: api }),
      ),
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    fireEvent.change(screen.getByLabelText("Event Title"), { target: { value: "Campfire Vinyl Sessions" } });
    fireEvent.change(screen.getByLabelText("Event Slug"), { target: { value: "campfire-vinyl" } });
    fireEvent.change(screen.getByLabelText("Venue Name"), { target: { value: "Fire Pit" } });
    fireEvent.change(screen.getByLabelText("Venue Address"), { target: { value: "682 Big Indian Rd, Fire Pit Lawn" } });
    const eventDateTime = screen.getByLabelText("Event Date and Time") as HTMLInputElement;
    assert.equal(eventDateTime.type, "datetime-local");
    fireEvent.change(eventDateTime, { target: { value: "2027-02-01T19:30" } });
    fireEvent.change(screen.getByLabelText("Recurrence Type"), { target: { value: "weekly" } });

    await act(async () => {
      fireEvent.click(screen.getByLabelText("Weekday Fri"));
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Create Event/i }));
      await new Promise((r) => setTimeout(r, 20));
    });

    const savedEvent = db.prepare("SELECT * FROM events WHERE slug = 'campfire-vinyl'").get() as any;
    assert.ok(savedEvent);
    assert.equal(savedEvent.venue_address, "682 Big Indian Rd, Fire Pit Lawn");
    assert.equal(savedEvent.starts_at, "2027-02-02T00:30:00.000Z");
    assert.equal(savedEvent.time_zone, "America/New_York");
    const savedEventWeekdays = db.prepare("SELECT weekday FROM event_recurrence_weekdays WHERE event_id = ?").all(savedEvent.id) as any[];
    assert.deepEqual(savedEventWeekdays.map((r) => r.weekday), [5]);
    eventView.unmount();

    db.prepare("UPDATE events SET ends_at = ?, recurrence_end_at = ? WHERE id = ?")
      .run("2027-02-02T02:30:00.000Z", "2027-02-09T00:30:00.000Z", savedEvent.id);
    const editView = render(
      React.createElement(
        AdminPropertyProvider,
        { properties: PORTFOLIO_PROPERTIES, initialPropertyId: "all", isSwitchingDelivered: true },
        React.createElement(EventsAdminPanel, { api, referenceApi: api }),
      ),
    );
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    fireEvent.click(screen.getByRole("button", { name: "Campfire Vinyl Sessions" }));
    fireEvent.change(screen.getByLabelText("Venue Type"), { target: { value: "unknown" } });
    fireEvent.change(screen.getByLabelText("Venue Address"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Event Date and Time"), { target: { value: "2027-03-01T19:30" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Save Event/i }));
      await new Promise((r) => setTimeout(r, 20));
    });
    const rescheduled = db.prepare("SELECT * FROM events WHERE id = ?").get(savedEvent.id) as any;
    assert.equal(rescheduled.venue_type, "unknown");
    assert.equal(rescheduled.venue_name, null);
    assert.equal(rescheduled.venue_address, null);
    assert.equal(rescheduled.venue_outlet_id, null);
    assert.equal(rescheduled.venue_building_id, null);
    assert.equal(rescheduled.starts_at, "2027-03-02T00:30:00.000Z");
    assert.equal(rescheduled.ends_at, "2027-03-02T02:30:00.000Z");
    assert.equal(rescheduled.recurrence_end_at, "2027-03-09T00:30:00.000Z");
    editView.unmount();

    // 11c. LocalInsightsAdminPanel round-trip (activity creation + property assignment toggles)
    const insightsView = render(
      React.createElement(
        AdminPropertyProvider,
        { properties: PORTFOLIO_PROPERTIES, initialPropertyId: "all", isSwitchingDelivered: true },
        React.createElement(LocalInsightsAdminPanel, { api }),
      ),
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    fireEvent.change(screen.getByLabelText("Activity Name"), { target: { value: "Esopus Creek Tubing" } });
    fireEvent.change(screen.getByLabelText("Activity Slug"), { target: { value: "esopus-tubing" } });
    fireEvent.change(screen.getByLabelText("Activity Description"), { target: { value: "Guided river tubing." } });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Create Activity/i }));
      await new Promise((r) => setTimeout(r, 20));
    });

    // Assign to loc-catskills via UI button
    const assignCatskillsBtn = screen.getByRole("button", { name: "Assign Esopus Creek Tubing to loc-catskills" });
    assert.ok(assignCatskillsBtn.textContent?.includes("Unassigned"));

    await act(async () => {
      fireEvent.click(assignCatskillsBtn);
      await new Promise((r) => setTimeout(r, 20));
    });

    const updatedAssignBtn = screen.getByRole("button", { name: "Assign Esopus Creek Tubing to loc-catskills" });
    assert.ok(updatedAssignBtn.textContent?.includes("Assigned"));

    const actRow = db.prepare("SELECT id FROM activities WHERE slug = 'esopus-tubing'").get() as any;
    const locAssign = db.prepare(
      "SELECT enabled FROM activity_locations WHERE activity_id = ? AND location_id = 'loc-catskills'",
    ).get(actRow.id) as any;
    assert.equal(locAssign.enabled, 1);

    insightsView.unmount();
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("automated event publication, tenant deduplication, staff locks and image persistence", async () => {
  const db = makeDb();
  const env: any = { DB: makeD1Adapter(db), TENANT_ID: TENANT_A };
  const { saveEngineOption } = await import("../worker/engine-options.ts");
  const insert = db.prepare(`INSERT INTO events
    (id, tenant_id, title, starts_at, source, external_key, status, latitude, longitude, distance_miles, proximity_tier, source_image_url)
    VALUES (?, ?, 'Concert', '2027-01-01T18:00:00Z', ?, ?, ?, 42, -74, 12, 'Short Drive', 'https://cdn.example.com/event.jpg')`);
  insert.run("manual", TENANT_A, null, null, "published");
  insert.run("default-draft", TENANT_A, "upstate_vibe", "one", "published");
  const apply = await saveEngineOption({
    request: new Request("https://admin.test/api/admin/engine-options", {
      method: "POST", body: JSON.stringify({ settingKey: "events.auto_publish", value: true }),
    }), env,
  } as any, auth(portfolioAdmin));
  assert.equal(apply.status, 200);
  insert.run("auto-published", TENANT_A, "upstate_vibe", "two", "draft");
  insert.run("other-tenant-draft", TENANT_B, "upstate_vibe", "two", "published");
  assert.throws(() => insert.run("duplicate", TENANT_A, "upstate_vibe", "two", "draft"), /UNIQUE/);
  const status = (id: string) => (db.prepare("SELECT status FROM events WHERE id=?").get(id) as any).status;
  assert.equal(status("manual"), "published");
  assert.equal(status("default-draft"), "draft");
  assert.equal(status("auto-published"), "published");
  assert.equal(status("other-tenant-draft"), "draft");
  const body = { title: "Staff edit", locationId: "loc-catskills", startsAt: "2027-01-01T18:00:00Z", status: "published",
    sourceImageUrl: "https://cdn.example.com/staff.jpg" };
  const updated = await saveAdminEvent(new Request("https://admin.test/api/admin/events/auto-published", {
    method: "PUT", body: JSON.stringify(body),
  }), env, "auto-published", auth(portfolioAdmin));
  assert.equal(updated.status, 200);
  assert.equal((await updated.json() as any).event.is_locked, 1);
  db.prepare("UPDATE events SET title='Sync edit' WHERE tenant_id=? AND source=? AND external_key=? AND is_locked=0")
    .run(TENANT_A, "upstate_vibe", "two");
  db.prepare("DELETE FROM events WHERE tenant_id=? AND source IS NOT NULL AND is_locked=0").run(TENANT_A);
  assert.equal((db.prepare("SELECT title FROM events WHERE id='auto-published'").get() as any).title, "Staff edit");
  assert.equal((db.prepare("SELECT source_image_url FROM events WHERE id='auto-published'").get() as any).source_image_url, body.sourceImageUrl);
  assert.equal(status("manual"), "published");
  const objects = new Map<string, any>();
  env.EVENT_IMAGES = {
    async put(key: string, bytes: Uint8Array, options: any) { objects.set(key, { body: bytes, httpMetadata: options.httpMetadata }); },
    async get(key: string) { return objects.get(key); },
    async delete(key: string) { objects.delete(key); },
  };
  const form = new FormData();
  form.append("event", JSON.stringify({ ...body, status: "draft" }));
  const bytes = new Uint8Array([255,216,255,224,0,16,74,70,73,70]);
  form.append("image", new Blob([bytes], { type: "image/jpeg" }), "event.jpg");
  const saved = await saveAdminEvent(new Request("https://admin.test/api/admin/events/auto-published", {
    method: "POST", body: form,
  }), env, "auto-published", auth(portfolioAdmin));
  assert.equal(saved.status, 200);
  const result = (await saved.json() as any).event;
  assert.match(result.source_image_url, /^\/api\/event-images\/[0-9a-f-]{36}$/);
  assert.equal((db.prepare("SELECT source_image_url FROM events WHERE id='auto-published'").get() as any).source_image_url, result.source_image_url);
  const { getEventImage } = await import("../worker/events.ts");
  const imageRequest = new Request("https://admin.test" + result.source_image_url);
  const imageId = result.source_image_url.split("/").at(-1);
  const unauthorized = await getEventImage(imageRequest, env, imageId, async () => new Response(null, { status: 401 }));
  assert.equal(unauthorized.status, 404);
  const image = await getEventImage(imageRequest, env, imageId, auth(portfolioAdmin));
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "image/jpeg");
  assert.deepEqual(new Uint8Array(await image.arrayBuffer()), bytes);
  db.prepare("UPDATE events SET status='published' WHERE id='auto-published'").run();
  assert.equal((await getEventImage(imageRequest, env, imageId, async () => new Response(null, { status: 401 }))).status, 200);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();
});
