import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import test from "node:test";
import detectPort from "detect-port";
import { chromium } from "playwright";

test("COW-143 admin browser: direct routes, responsive shell, focus trap and scoped catalog workflows", { timeout: 180_000 }, async (t) => {
  const admin = fileURLToPath(new URL("../admin-app/", import.meta.url));
  const require = createRequire(resolve(admin, "package.json"));
  const vite = resolve(dirname(require.resolve("vite/package.json")), "bin/vite.js");
  const port = await detectPort(0);
  const base = "http://127.0.0.1:" + port;
  const child = spawn(process.execPath, [vite, "dev", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
    cwd: admin,
    env: { ...process.env, NODE_ENV: "development", ADMIN_LOCAL_PREVIEW: "1", API_BASE_URL: "http://localhost:8787" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { logs = (logs + chunk.toString()).slice(-16000); });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const closed = once(child, "exit");
      child.kill("SIGTERM");
      const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
      try { await closed; } finally { clearTimeout(timer); }
    }
  });
  // Probe the actual admin health endpoint rather than Vite's terminal banner,
  // whose ANSI formatting differs between local terminals and CI runners.
  const deadline = Date.now() + 90_000;
  let ready = false;
  while (Date.now() < deadline && child.exitCode === null && child.signalCode === null) {
    try {
      const response = await fetch(base + "/api/health", {
        signal: AbortSignal.timeout(Math.min(5_000, Math.max(1, deadline - Date.now()))),
        redirect: "manual",
      });
      if (response.ok) {
        const health = await response.json();
        if (health.status === "ok" && health.app === "admin-app") {
          ready = true;
          break;
        }
      } else {
        await response.body?.cancel();
      }
    } catch {
      // Connection refused or an incomplete startup response: retry until deadline.
    }
    await new Promise(r => setTimeout(r, 200));
  }
  assert.ok(ready, "Admin preview health endpoint did not become ready: " + logs);
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  page.setDefaultTimeout(30_000);
  const browserErrors: string[] = [];
  page.on("pageerror", e => browserErrors.push(e.message));
  page.on("console", m => { if (m.type() === "error") browserErrors.push(m.text()); });
  page.on("requestfailed", r => browserErrors.push(r.url() + " " + r.failure()?.errorText));
  const records = ["rooms", "property", "outlet", "location", "other", "unknown", null].map((categoryId, i) => ({
    id: "feature-" + i, name: "Fixture " + (categoryId ?? "unclassified"),
    shortName: "Fixture " + (categoryId ?? "unclassified"),
    categoryId, category: categoryId, categoryCode: categoryId,
    sortOrder: i, imagePath: null, imageName: null, iconId: null,
    isGlobal: true, locationIds: [], active: true, shortDescription: null,
    longDescription: null, itemId: null, status: null, hasUnpublishedDraft: false,
    workingRevisionId: null, revisions: [], draft: null,
  }));
  const originalAssignments = [
    { amenityId: "feature-0", name: "Fixture rooms", shortName: "Fixture rooms", displayOrder: 0, excluded: false },
    { amenityId: "feature-1", name: "Fixture property", shortName: "Fixture property", displayOrder: 1, excluded: false },
  ];
  const assignments = structuredClone(originalAssignments);
  // COW-151 e2e: the room starts with an incomplete legacy draft that omits
  // the published out-of-scope assignment. The scoped editor must restore it,
  // keep Publish blocked until the merged payload is saved, and the save must
  // persist the complete document.
  let draftState: { items: Array<{ amenityId: string; displayOrder: number; excluded: boolean }> } | null = {
    items: [{ amenityId: "feature-0", displayOrder: 0, excluded: false }],
  };
  const mutations: { path: string; body: any }[] = [];
  let assignmentReads = 0;
  const observedRateScopes: string[] = [];

  let fixtureRoomPhotos: any[] = [
    {
      id: "place-ph-1",
      placementId: "place-ph-1",
      mediaAssetId: "media-ph-1",
      displayOrder: 1,
      caption: "Initial Caption",
      altText: "Living Room",
      excluded: 0,
      sourceUrl: "https://example.com/living.jpg",
      filename: "living.jpg",
    },
  ];
  let fixtureRoomAmenities: any[] = [
    {
      id: "amen-tub",
      amenityId: "amen-tub",
      name: "Clawfoot Tub",
      category: "Bath",
      displayOrder: 1,
      excluded: 0,
    },
    {
      id: "amen-fire",
      amenityId: "amen-fire",
      name: "Fireplace",
      category: "Comfort",
      displayOrder: 2,
      excluded: 0,
    },
  ];
  let fixtureRoomPolicies: any[] = [
    {
      id: "pol-cancel",
      policyId: "pol-cancel",
      name: "Standard Cancellation",
      policyType: "room_type",
      description: "72-hour notice",
      displayOrder: 1,
    },
    {
      id: "pol-pets",
      policyId: "pol-pets",
      name: "Dog Policy",
      policyType: "room_type",
      description: "Dogs allowed",
      displayOrder: 2,
    },
  ];

  let lastSavedPhotosPayload: any = null;
  let lastSavedAmenitiesPayload: any = null;
  let lastSavedPoliciesPayload: any = null;
  await page.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET") {
      mutations.push({ path, body: request.postDataJSON() });
      if (path === "/api/admin/amenities-features") {
        await route.fulfill({ status: 201, json: { id: "created" } });
      } else if (request.method() === "PUT" && path === "/api/admin/rooms/fixture-room/photos") {
        const body = request.postDataJSON();
        lastSavedPhotosPayload = body;
        fixtureRoomPhotos = (body.items ?? []).map((it: any, idx: number) => ({
          id: it.id || "place-gen-" + (idx + 1),
          placementId: it.id || "place-gen-" + (idx + 1),
          mediaAssetId: it.mediaAssetId,
          displayOrder: it.displayOrder ?? idx + 1,
          caption: it.caption ?? "",
          altText: it.altText ?? "",
          excluded: it.excluded ? 1 : 0,
          sourceUrl: "https://example.com/" + it.mediaAssetId + ".jpg",
          filename: it.mediaAssetId + ".jpg",
        }));
        await route.fulfill({ json: { ok: true } });
      } else if (request.method() === "PUT" && path === "/api/admin/rooms/fixture-room/amenities") {
        const body = request.postDataJSON();
        lastSavedAmenitiesPayload = body;
        fixtureRoomAmenities = (body.items ?? []).map((it: any, idx: number) => ({
          id: it.amenityId,
          amenityId: it.amenityId,
          name: it.amenityId === "amen-tub" ? "Clawfoot Tub" : "Fireplace",
          category: it.amenityId === "amen-tub" ? "Bath" : "Comfort",
          displayOrder: it.displayOrder ?? idx + 1,
          excluded: it.excluded ? 1 : 0,
        }));
        await route.fulfill({ json: { ok: true } });
      } else if (request.method() === "PUT" && path === "/api/admin/rooms/fixture-room/policies") {
        const body = request.postDataJSON();
        lastSavedPoliciesPayload = body;
        fixtureRoomPolicies = (body.items ?? []).map((it: any, idx: number) => ({
          id: it.policyId,
          policyId: it.policyId,
          name: it.policyId === "pol-cancel" ? "Standard Cancellation" : "Dog Policy",
          policyType: "room_type",
          description: it.policyId === "pol-cancel" ? "72-hour notice" : "Dogs allowed",
          displayOrder: it.displayOrder ?? idx + 1,
        }));
        await route.fulfill({ json: { ok: true } });
      } else if (request.method() === "PATCH" && path === "/api/content/editor/items/fixture-item") {
        draftState = { items: request.postDataJSON().payload.items };
        await route.fulfill({ json: { id: "fixture-item", revisionId: "fixture-revision-2" } });
      } else if (request.method() === "POST" && path === "/api/content/editor/items/fixture-item/publish") {
        await route.fulfill({
          json: {
            id: "fixture-item", revisionId: "fixture-revision-2", status: "published",
            snapshotRefreshed: true, amenitySnapshotsRefreshed: true,
          },
        });
      } else {
        await route.fulfill({ status: 400, json: { error: "unexpected fixture mutation" } });
      }
      return;
    }
    if (path === "/api/admin/references") {
      const tenantId = "urban-cowboy";
      const loc = new URL(request.url()).searchParams.get("location");
      const rows = (pairs: string[][]) => pairs.map(([id,name])=>({id,name,tenant_id:tenantId,active:1}));
      return route.fulfill({json:{tenantId,domains:{locations:rows([["catskills","Urban Cowboy Catskills"],["nashville","Urban Cowboy Nashville"]].filter(r=>!loc || r[0]===loc)),buildings:!loc||loc==="catskills"?rows([["building-a","The Lodge"],["building-b","The Cabin"]]).map(row=>({...row,location_id:"catskills"})):[],room_types:[],...(loc?{}:{amenity_feature_categories:rows([["rooms","Rooms"],["property","Property"],["outlet","Outlet"],["location","Location"],["other","Other"]]),amenity_feature_types:rows([["feature","Feature"],["amenity","Amenity"]])})}}});
    }
    if (path === "/api/admin/site-settings") {
      const settings = { productionLayout: "card", demoLayout: "card", enableDemoEngine: false,
        enableEventDatesQuickSelection: false, enableFeatureSection: false, multiRoomLayout: "list" };
      return route.fulfill({ json: { itemId: "fixture-settings", source: "fixture", published: settings,
        working: settings, workingRevisionId: "fixture-settings-revision", revisions: [] } });
    }
    if (path === "/api/admin/property-editor/locations/catskills") {
      return route.fulfill({
        json: {
          record: {
            id: "catskills",
            name: "Urban Cowboy Catskills",
            slug: "catskills",
            fullName: "Urban Cowboy Lodge & Resort",
            shortName: "Catskills",
            city: "Big Indian",
            state: "NY",
          },
          mediaPlacements: [],
        },
      });
    }
    if (path === "/api/admin/property-editor/buildings/building-a") {
      return route.fulfill({
        json: {
          record: {
            id: "building-a",
            tenantId: "urban-cowboy",
            locationId: "catskills",
            name: "The Lodge",
            slug: "the-lodge",
            subheadline: "A mountain lodge",
            shortDescription: "A short building description.",
            longDescription: "A longer building description.",
            featureBenefits: "A distinct place to stay.",
            sortOrder: 1,
            status: "published",
          },
          mediaPlacements: [],
        },
      });
    }
    if (path === "/api/content/editor/items") return route.fulfill({ json: { items: [] } });
    if (path === "/api/content/offers") {
      const scope = new URL(request.url()).searchParams.get("location") ?? "all";
      observedRateScopes.push(scope);
      const rates = [{ id: "rate-cat", name: "Catskills fixture rate", locationId: "catskills", status: "published" },
        { id: "rate-nash", name: "Nashville fixture rate", locationId: "nashville", status: "published" }];
      return route.fulfill({ json: { items: rates.filter(rate => scope === "all" || rate.locationId === scope) } });
    }
    if (path.startsWith("/api/admin/media")) {
      return route.fulfill({
        json: {
          items: [
            {
              id: "media-copper-tub",
              mediaId: "media-copper-tub",
              filename: "copper-tub.jpg",
              originalFilename: "copper-tub.jpg",
              sourceUrl: "https://example.com/copper-tub.jpg",
              kind: "image",
              status: "active",
              version: 1,
              caption: "Handcrafted copper tub",
              altText: "Clawfoot copper tub in sunlight",
              width: 1200,
              height: 800,
              tags: ["tub"],
            },
          ],
          nextCursor: null,
          hasMore: false,
        },
      });
    }
    if (path === "/api/admin/room-lookups" || path === "/api/admin/rooms/lookups") {
      return route.fulfill({
        json: {
          properties: [
            { id: "catskills", name: "Urban Cowboy Catskills", code: "catskills", slug: "catskills" },
            { id: "nashville", name: "Urban Cowboy Nashville", code: "nashville", slug: "nashville" },
          ],
          buildings: [{ id: "b-main", name: "Main Lodge", code: "main", slug: "main" }],
          roomClasses: [{ id: "rc-suite", name: "Suite", code: "rc-suite" }],
          bedTypes: [{ id: "bt-king", name: "King", code: "bt-king" }],
          roomTypeGroups: [{ id: "grp-suites", name: "Suites", code: "grp-suites", description: "Suites" }],
          reviewSources: [{ id: "rs-google", name: "Google", code: "rs-google" }],
          matchInterests: [{ id: "mi-romantic", name: "Romantic", code: "mi-romantic" }],
          amenities: [
            { id: "amen-tub", name: "Clawfoot Tub", category: "Bath", icon_name: "tub" },
            { id: "amen-fire", name: "Fireplace", category: "Comfort", icon_name: "flame" },
          ],
          policies: [
            { id: "pol-cancel", name: "Standard Cancellation", policy_type: "room_type", description: "72-hour notice" },
            { id: "pol-pets", name: "Dog Policy", policy_type: "room_type", description: "Dogs allowed" },
          ],
          physicalRooms: [
            { id: "unit-ph-301", name: "301", inventory_kind: "component-room", location_id: "catskills", room_type_id: "fixture-room", room_type_name: "Fixture Penthouse" },
            { id: "unit-cab-101", name: "101", inventory_kind: "physical-room", location_id: "catskills", room_type_id: "fixture-cabin", room_type_name: "Cabin" },
          ],
        },
      });
    }
    if (path === "/api/admin/rooms/fixture-room") {
      return route.fulfill({
        json: {
          room: {
            id: "fixture-room",
            name: "Fixture Penthouse",
            location_id: "catskills",
            locationId: "catskills",
            slug: "fixture-penthouse",
            active: 1,
            building_id: "b-main",
            room_class_id: "rc-suite",
            bed_type_id: "bt-king",
          },
          physicalRooms: [
            { id: "unit-ph-301", name: "301", inventory_kind: "component-room", location_id: "catskills", room_type_id: "fixture-room" },
          ],
          propertyRooms: [
            { id: "unit-ph-301", name: "301", inventory_kind: "component-room", location_id: "catskills", room_type_id: "fixture-room" },
            { id: "unit-cab-101", name: "101", inventory_kind: "physical-room", location_id: "catskills", room_type_id: "fixture-cabin", room_type_name: "Cabin" },
          ],
          components: [],
          photos: fixtureRoomPhotos,
          amenities: fixtureRoomAmenities,
          policies: fixtureRoomPolicies,
          reviews: [],
          matching: null,
          status: "published",
        },
      });
    }
    if (path === "/api/admin/rooms") return route.fulfill({ json: { items: [{ id: "fixture-room", name: "Fixture Room", locationId: "catskills", slug: "fixture-room" }] } });
    if (path === "/api/admin/amenities") return route.fulfill({ json: { items: records } });
    if (path === "/api/admin/rooms/fixture-room/amenities") {
      assignmentReads++;
      return route.fulfill({ json: { roomId: "fixture-room", roomName: "Fixture Room", items: assignments, itemId: "fixture-item", status: "published", hasUnpublishedDraft: draftState !== null, workingRevisionId: "fixture-revision", revisions: [{ id: "fixture-revision", revision: 1 }], draft: draftState } });
    }
    return route.fulfill({ json: { items: [], locations: [], settings: [] } });
  });
  const navigate = async (path: string, heading: string) => {
    const response = await page.goto(base + path, { timeout: 90_000 });
    assert.equal(response?.status(), 200, "direct route " + path);
    await page.getByRole("heading", { name: heading, exact: true }).first().waitFor();
    await page.waitForLoadState("networkidle", { timeout: 60_000 });
  };
  const assertWidth = async () => {
    const width = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, page: document.documentElement.scrollWidth }));
    assert.ok(width.page <= width.viewport + 1, JSON.stringify({ ...width, overflow: await page.evaluate(() => [...document.querySelectorAll("body *")].filter(e => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1 && e.getBoundingClientRect().width > 0).slice(0, 8).map(e => ({ tag: e.tagName, className: String(e.className), right: e.getBoundingClientRect().right }))) }));
  };
  try {
    await navigate("/locations", "Locations");
    await page.getByRole("button", { name: /property scope/i }).waitFor();
    await page.getByRole("button", { name: "Open location Urban Cowboy Catskills" }).click();
    await page.getByRole("heading", { name: "Urban Cowboy Catskills", exact: true }).waitFor();
    await page.getByRole("tab", { name: "Booking Settings" }).click();
    await page.getByText("Location feature stories", { exact: true }).waitFor();
    await page.getByRole("tab", { name: "Overview" }).click();
    await page.getByRole("complementary", { name: "Property media" }).waitFor();
    assert.equal(await page.locator("[data-slot=record-layout]").count(), 1);
    assert.equal(await page.getByRole("button", { name: /property scope/i }).isDisabled(), false);
    await assertWidth();
    await page.setViewportSize({ width: 320, height: 700 });
    await assertWidth();
    const opener = page.getByRole("button", { name: "Open navigation menu" });
    await opener.click();
    const drawer = page.getByRole("dialog", { name: "Mobile Navigation Drawer" });
    await drawer.waitFor();
    const inside = () => drawer.evaluate(el => el.contains(document.activeElement));
    assert.equal(await inside(), true, "focus starts inside drawer");
    const tabbable = drawer.locator("button:visible, a[href]:visible");
    await tabbable.last().focus();
    await page.keyboard.press("Tab");
    assert.equal(await inside(), true, "forward Tab wraps inside drawer");
    await tabbable.first().focus();
    await page.keyboard.press("Shift+Tab");
    assert.equal(await inside(), true, "reverse Tab wraps inside drawer");
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "hidden" });
    assert.equal(await opener.evaluate(el => el === document.activeElement), true);
    await opener.click();
    await drawer.getByRole("link", { name: "Highlights", exact: false }).click();
    await page.waitForURL("**/highlights");
    await drawer.waitFor({ state: "hidden" });
    await page.getByRole("heading", { name: "Highlights", exact: true }).waitFor();

    await navigate("/buildings", "Buildings");
    await page.getByRole("button", { name: "Open building The Lodge" }).click();
    await page.getByRole("heading", { name: "The Lodge", exact: true }).waitFor();
    const buildingName = page.getByLabel("Building name", { exact: true });
    await buildingName.waitFor();
    assert.equal(await buildingName.inputValue(), "The Lodge");
    await page.getByRole("heading", { name: "Building gallery", exact: true }).waitFor();

    await navigate("/highlights", "Highlights");
    await page.getByRole("button", { name: "Fixture property", exact: false }).waitFor();
    for (const name of ["outlet", "location", "other"]) assert.equal(await page.getByRole("button", { name: "Fixture " + name, exact: false }).count(), 1);
    for (const name of ["rooms", "unknown", "unclassified"]) assert.equal(await page.getByRole("button", { name: "Fixture " + name, exact: false }).count(), 0);
    assert.equal(await page.getByRole("tab", { name: "Room assignments" }).count(), 0);
    assert.equal(assignmentReads, 0);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const category = page.getByLabel("Category", {exact:true});
    await category.waitFor();
    assert.deepEqual(await category.locator("option").evaluateAll(options => options.map(option => (option as HTMLOptionElement).value)), ["property", "outlet", "location", "other"]);
    await page.getByRole("textbox",{name:"Feature name",exact:true}).fill("New outlet feature");
    await category.selectOption("outlet");
    const group = page.getByRole("radiogroup",{name:"Type"});
    await group.getByRole("radio",{name:"Feature"}).focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await group.getByRole("radio",{name:"Amenity"}).getAttribute("aria-checked"),"true");
    const help = page.getByRole("button",{name:/Schema help for Feature name/i});
    await help.focus();
    await page.getByRole("tooltip").waitFor();
    await page.keyboard.press("Escape");
    await assertWidth();
    await page.getByRole("button", { name: "Create feature" }).click();
    await page.getByRole("button", { name: "Create feature" }).waitFor({ state: "hidden" });
    assert.equal(mutations.length, 1);
    assert.equal(mutations[0].body.categoryId, "outlet");
    assert.equal(mutations[0].body.typeId,"amenity");

    await navigate("/amenities", "The Benefits");
    // COW-151: an incomplete legacy draft is reconciled with the published
    // out-of-scope assignment, and Publish stays blocked until the merged
    // payload is saved — the worker publishes exactly the stored revision.
    await page.getByRole("heading", { name: "Assigned amenities" }).waitFor();
    const preserved = page.getByRole("list", { name: "Preserved assignments" });
    await preserved.waitFor();
    assert.equal(await preserved.innerText(), "Fixture property");
    await page.getByText(/Restored assignments from other collections that this draft omitted/).waitFor();
    await page.getByText(/You have unsaved edits. Save the draft before publishing/).waitFor();
    assert.equal(await page.getByRole("button", { name: "Publish", exact: true }).isDisabled(), true);
    assert.equal(await page.getByRole("button", { name: "Save draft", exact: true }).isDisabled(), false);
    // Non-room categories never enter the room-only picker.
    assert.equal(await page.getByRole("button", { name: /remove .* from this room/i }).count(), 1);
    assert.equal(await page.getByRole("button", { name: /Add Fixture/ }).count(), 0);
    // Regression (PR review): scoped rollback restores a complete historical
    // revision, so it must stay unavailable while preserved assignments exist.
    assert.equal(await page.getByRole("button", { name: "Roll back" }).count(), 0);
    await page.getByText(/Rollback is unavailable while this room has preserved assignments/).waitFor();
    // Regression (PR review): restrict/unrestrict feedback names the state
    // just applied, not the previous one.
    await page.getByRole("button", { name: "Restrict Fixture rooms" }).click();
    await page.getByText(/Restricted Fixture rooms to photo tags\./).waitFor();
    await page.getByRole("button", { name: "Unrestrict Fixture rooms" }).click();
    await page.getByText(/Fixture rooms is visible in the general list again\./).waitFor();
    // Saving persists the merged document: the in-scope assignment plus the
    // preserved out-of-scope one, untouched.
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await page.getByText(/Draft saved/).waitFor();
    const savedDraft = mutations[mutations.length - 1];
    assert.equal(savedDraft.path, "/api/content/editor/items/fixture-item");
    assert.deepEqual(
      savedDraft.body.payload.items.map(({ amenityId, displayOrder, excluded }: any) => ({ amenityId, displayOrder, excluded })),
      [
        { amenityId: "feature-0", displayOrder: 0, excluded: false },
        { amenityId: "feature-1", displayOrder: 1, excluded: false },
      ],
    );
    // The working revision now matches the UI: Publish is enabled and commits
    // exactly that revision.
    assert.equal(await page.getByRole("button", { name: "Publish", exact: true }).isDisabled(), false);
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await page.getByText(/Published. Room cards and details now use these values/).waitFor();
    const publishMutation = mutations[mutations.length - 1];
    assert.equal(publishMutation.path, "/api/content/editor/items/fixture-item/publish");
    assert.deepEqual(assignments, originalAssignments);
    await page.getByRole("tab", { name: "Amenity content" }).click();
    await page.getByRole("button", { name: "Fixture rooms", exact: false }).waitFor();
    for (const name of ["property", "outlet", "location", "other", "unknown", "unclassified"]) assert.equal(await page.getByRole("button", { name: "Fixture " + name, exact: false }).count(), 0);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const roomCategory = page.getByLabel("Category", {exact:true});
    await roomCategory.waitFor();
    assert.equal(await roomCategory.inputValue(), "Rooms");
    assert.equal(await roomCategory.getAttribute("readonly"), "");
    await page.getByRole("textbox",{name:"Feature name",exact:true}).fill("New room feature");
    await page.getByRole("button", { name: "Create feature" }).click();
    await page.getByRole("button", { name: "Create feature" }).waitFor({ state: "hidden" });
    // mutations: [0] Highlights create, [1] scoped draft save, [2] publish,
    // [3] Benefits create.
    assert.equal(mutations.length, 4);
    assert.equal(mutations[3].body.categoryId, "rooms");
    assert.deepEqual(assignments, originalAssignments);
    await navigate("/rates", "Rates");
    await page.getByText("Catskills fixture rate", { exact: true }).waitFor();
    await page.getByText("Nashville fixture rate", { exact: true }).waitFor();
    const scopeButton = page.getByRole("button", { name: /property scope/i });
    await scopeButton.click();
    await page.getByRole("menuitem", { name: /Urban Cowboy Catskills/i }).click();
    await page.getByText("Catskills fixture rate", { exact: true }).waitFor();
    await page.getByText("Nashville fixture rate", { exact: true }).waitFor({ state: "hidden" });
    assert.ok(observedRateScopes.includes("catskills"));
    await scopeButton.click();
    await page.getByRole("menuitem", { name: /Urban Cowboy Nashville/i }).click();
    await page.getByText("Nashville fixture rate", { exact: true }).waitFor();
    await page.getByText("Catskills fixture rate", { exact: true }).waitFor({ state: "hidden" });
    assert.ok(observedRateScopes.includes("nashville"));
    // Property-scoped editing of a shared collection is explicitly unavailable.
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await page.getByRole("dialog").getByRole("link", { name: "Highlights", exact: false }).click();
    await page.waitForURL("**/highlights");
    await page.getByText(/This workflow is unavailable in the selected property scope/).waitFor();
    assert.equal(await page.getByRole("button", { name: "Add", exact: true }).count(), 0);
    await scopeButton.click();
    await page.getByRole("menuitem", { name: /All Properties/ }).click();
    await page.getByRole("button", { name: "Fixture property", exact: false }).waitFor();
    await navigate("/rate-cards", "Rate Cards");
    assert.equal(await page.getByRole("button", { name: /save draft/i }).count(), 0);
    assert.equal(await page.getByRole("button", { name: /publish/i }).count(), 0);
    await page.getByRole("region", { name: "Workflow action bar" }).getByText(/Durable workflow/).waitFor();

    // COW-152: browser regression: child unit selector in Space & components populates property-wide units across room types
    await navigate("/rooms", "Rooms");
    await page.getByRole("button", { name: "Open room Fixture Room" }).waitFor();
    assert.equal(await page.locator("[data-slot=collection-layout]").count(), 1);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole("button", { name: "List", exact: true }).click();
    assert.equal(await page.getByRole("button", { name: "List", exact: true }).getAttribute("aria-pressed"), "true");
    await page.getByRole("button", { name: "Cards", exact: true }).click();
    const geometry = await page.getByRole("region", { name: "Room collection" }).evaluate(el => {
      const controls = [...el.querySelectorAll("input, select, [data-slot=button]")].map(node => node.getBoundingClientRect());
      const card = el.querySelector('button[aria-label^="Open room"]');
      return { heights: controls.map(r => Math.round(r.height)), tops: controls.map(r => Math.round(r.top)), imageOffset: card?.firstElementChild ? Math.round(card.firstElementChild.getBoundingClientRect().top - card.getBoundingClientRect().top) : null };
    });
    assert.ok(geometry.heights.length >= 6 && geometry.heights.every(height => height === 36), "collection controls use the same shadcn height");
    assert.equal(new Set(geometry.tops).size, 1, "collection controls share a top edge");
    assert.equal(geometry.imageOffset, 1, "card image is aligned to the top border");
    if (process.env.ADMIN_LAYOUT_SCREENSHOT_DIR) await page.screenshot({ path: resolve(process.env.ADMIN_LAYOUT_SCREENSHOT_DIR, "urban-cowboy-rooms-collection.png") });
    await page.getByRole("button", { name: "Open room Fixture Room" }).click();
    await page.getByRole("heading", { name: "Room details", exact: true }).waitFor();
    const fieldGeometry = await page.locator("main input:not([type=checkbox]), main select").evaluateAll(nodes =>
      nodes.filter(node => node.getBoundingClientRect().width > 0).map(node => ({ height: Math.round(node.getBoundingClientRect().height), slot: node.getAttribute("data-slot") })),
    );
    assert.ok(fieldGeometry.length > 0 && fieldGeometry.every(field => field.height === 36 && ["input", "native-select"].includes(field.slot ?? "")), "editor text inputs and selects use consistent shadcn primitives");
    const nav = page.getByRole("navigation", { name: "Desktop Blueprint Navigation" });
    await nav.waitFor();
    const navOrder = await nav.getByRole("button").allTextContents();
    assert.deepEqual(navOrder.filter(text => ["The Collection", "Stay", "Commercial Engine", "Eat & Drink", "Content Studio", "Experiences", "Signals", "Controls"].includes(text.trim())).map(text => text.trim()), ["The Collection", "Stay", "Commercial Engine", "Eat & Drink", "Content Studio", "Experiences", "Signals", "Controls"]);
    const shellWidth = await nav.locator("xpath=ancestor::aside").evaluate(el => el.getBoundingClientRect().width);
    assert.equal(Math.round(shellWidth), 222);
    const context = page.getByRole("complementary", { name: "Room context" });
    const editor = page.getByRole("heading", { name: "Room details", exact: true });
    const editorBounds = await editor.boundingBox();
    const contextBounds = await context.boundingBox();
    assert.ok(editorBounds && contextBounds && contextBounds.x > editorBounds.x && Math.abs(contextBounds.y - editorBounds.y) < 40, "desktop editor and record context must sit side by side");
    assert.equal(await page.getByRole("tab").count(), 6);
    await assertWidth();
    if (process.env.ADMIN_LAYOUT_SCREENSHOT_DIR) await page.screenshot({ path: resolve(process.env.ADMIN_LAYOUT_SCREENSHOT_DIR, "urban-cowboy-rooms-layout-desktop.png") });
    await page.setViewportSize({ width: 375, height: 812 });
    await assertWidth();
    if (process.env.ADMIN_LAYOUT_SCREENSHOT_DIR) await page.screenshot({ path: resolve(process.env.ADMIN_LAYOUT_SCREENSHOT_DIR, "urban-cowboy-rooms-layout-mobile.png") });
    const childSelect = page.locator("select").filter({ hasText: "Select child unit (property-wide)..." });
    await childSelect.waitFor();
    const childOptions = await childSelect.locator("option").evaluateAll(opts => opts.map(o => (o as HTMLOptionElement).text));
    assert.ok(
      childOptions.some(text => text.includes("101 (unit-cab-101)") && text.includes("Cabin")),
      "Child unit selector must include unit-cab-101 from Cabin room type across the property",
    );

    // COW-152: browser round-trips for Photos (caption editing + MediaAssetPicker), Amenities (exclusion + reorder), and Policies (reorder)
    // 1. Photos Tab
    await page.getByRole("tab", { name: /photos/i }).click();
    await page.getByText("Gallery Photo Placements").waitFor();
    const captionInput = page.getByPlaceholder("Caption override").first();
    await captionInput.waitFor();
    await captionInput.fill("Living Room Sunset Overlook");

    // Open MediaAssetPicker and select library photo
    await page.getByRole("button", { name: /Select from Media Library/i }).click();
    const mediaDialog = page.getByRole("dialog");
    await mediaDialog.waitFor();
    await mediaDialog.getByText("copper-tub.jpg").click();
    await mediaDialog.getByRole("button", { name: "Use Selected Asset" }).click();
    await page.getByText("copper-tub.jpg", { exact: true }).waitFor();

    // Save Gallery Order
    await page.getByRole("button", { name: "Save Gallery Order" }).click();
    await page.getByText(/Photo gallery updated successfully/i).waitFor();

    assert.ok(lastSavedPhotosPayload, "Photos payload must be submitted");
    assert.equal(lastSavedPhotosPayload.items.length, 2);
    assert.equal(lastSavedPhotosPayload.items[0].id, "place-ph-1", "Placement ID must be preserved");
    assert.equal(lastSavedPhotosPayload.items[0].caption, "Living Room Sunset Overlook", "Caption must be updated");
    assert.equal(lastSavedPhotosPayload.items[0].altText, "Living Room", "Alt text must be preserved");
    assert.equal(lastSavedPhotosPayload.items[0].excluded, false, "Excluded flag must be preserved");
    assert.equal(lastSavedPhotosPayload.items[1].mediaAssetId, "media-copper-tub");
    assert.equal(lastSavedPhotosPayload.items[1].displayOrder, 2);

    // 2. Amenities Tab
    await page.getByRole("tab", { name: "Amenities" }).click();
    await page.getByText("Assigned Room Amenities").waitFor();

    // Toggle exclusion on first amenity (Clawfoot Tub)
    const tubExcludeLabel = page.locator("label").filter({ hasText: "Exclude from room" }).first();
    await tubExcludeLabel.locator("input[type='checkbox']").check();

    // Reorder amenities: move Clawfoot Tub down
    await page.getByRole("button", { name: "Move amenity down" }).first().click();

    // Save Amenities
    await page.getByRole("button", { name: "Save Amenities" }).click();
    await page.getByText(/Amenities assignments saved successfully/i).waitFor();

    assert.ok(lastSavedAmenitiesPayload, "Amenities payload must be submitted");
    assert.equal(lastSavedAmenitiesPayload.items.length, 2);
    assert.equal(lastSavedAmenitiesPayload.items[0].amenityId, "amen-fire", "Fireplace moved to position 1");
    assert.equal(lastSavedAmenitiesPayload.items[0].displayOrder, 1);
    assert.equal(lastSavedAmenitiesPayload.items[0].excluded, false);
    assert.equal(lastSavedAmenitiesPayload.items[1].amenityId, "amen-tub", "Tub moved to position 2");
    assert.equal(lastSavedAmenitiesPayload.items[1].displayOrder, 2);
    assert.equal(lastSavedAmenitiesPayload.items[1].excluded, true, "Exclusion toggle persisted");

    // 3. Policies Tab
    await page.getByRole("tab", { name: "Policies" }).click();
    await page.getByText("Room Policies & House Rules").waitFor();

    // Reorder policies: move Standard Cancellation down
    await page.getByRole("button", { name: "Move policy down" }).first().click();

    // Save Policies
    await page.getByRole("button", { name: "Save Policies" }).click();
    await page.getByText(/Policies saved successfully/i).waitFor();

    assert.ok(lastSavedPoliciesPayload, "Policies payload must be submitted");
    assert.equal(lastSavedPoliciesPayload.items.length, 2);
    assert.equal(lastSavedPoliciesPayload.items[0].policyId, "pol-pets", "Pet policy moved to position 1");
    assert.equal(lastSavedPoliciesPayload.items[0].displayOrder, 1);
    assert.equal(lastSavedPoliciesPayload.items[1].policyId, "pol-cancel", "Cancellation policy moved to position 2");
    assert.equal(lastSavedPoliciesPayload.items[1].displayOrder, 2);
    const missing = await page.goto(base + "/not-a-blueprint-route");
    // The App Router can stream its shell with HTTP 200 before rendering the
    // notFound boundary. Require the visible not-found result in either case.
    assert.ok([200, 404].includes(missing?.status() ?? 0));
    await page.getByText(/404|This page could not be found|Not Found/i).first().waitFor();
    assert.equal(await page.getByRole("heading", { name: "Rate Cards", exact: true }).count(), 0);
  } catch (error) {
    throw new Error(String(error) + "\nPage: " + (await page.locator("body").innerText().catch(() => "")).slice(0, 3000) + "\nBrowser errors: " + browserErrors.join("\n") + "\nServer: " + logs.slice(-4000));
  }
});
