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
  await page.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET") {
      mutations.push({ path, body: request.postDataJSON() });
      if (path === "/api/admin/amenities-features") {
        await route.fulfill({ status: 201, json: { id: "created" } });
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
      return route.fulfill({json:{tenantId,domains:{locations:rows([["catskills","Urban Cowboy Catskills"],["nashville","Urban Cowboy Nashville"]].filter(r=>!loc || r[0]===loc)),room_types:[],...(loc?{}:{amenity_feature_categories:rows([["rooms","Rooms"],["property","Property"],["outlet","Outlet"],["location","Location"],["other","Other"]]),amenity_feature_types:rows([["feature","Feature"],["amenity","Amenity"]])})}}});
    }
    if (path === "/api/content/offers") {
      const scope = new URL(request.url()).searchParams.get("location") ?? "all";
      observedRateScopes.push(scope);
      const rates = [{ id: "rate-cat", name: "Catskills fixture rate", locationId: "catskills", status: "published" },
        { id: "rate-nash", name: "Nashville fixture rate", locationId: "nashville", status: "published" }];
      return route.fulfill({ json: { items: rates.filter(rate => scope === "all" || rate.locationId === scope) } });
    }
    if (path === "/api/admin/room-lookups" || path === "/api/admin/rooms/lookups") {
      return route.fulfill({
        json: {
          properties: [{ id: "catskills", name: "Urban Cowboy Catskills" }, { id: "nashville", name: "Urban Cowboy Nashville" }],
          buildings: [{ id: "b-main", name: "Main Lodge" }],
          roomClasses: [{ id: "rc-suite", name: "Suite" }],
          bedTypes: [{ id: "bt-king", name: "King" }],
          roomTypeGroups: [{ id: "grp-suites", name: "Suites" }],
          reviewSources: [{ id: "rs-google", name: "Google" }],
          matchInterests: [{ id: "mi-romantic", name: "Romantic" }],
          amenities: [],
          policies: [],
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
          photos: [],
          amenities: [],
          policies: [],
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
    const childSelect = page.locator("select").filter({ hasText: "Select child unit (property-wide)..." });
    await childSelect.waitFor();
    const childOptions = await childSelect.locator("option").evaluateAll(opts => opts.map(o => (o as HTMLOptionElement).text));
    assert.ok(
      childOptions.some(text => text.includes("101 (unit-cab-101)") && text.includes("Cabin")),
      "Child unit selector must include unit-cab-101 from Cabin room type across the property",
    );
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
