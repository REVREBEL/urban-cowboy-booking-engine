// COW-143: Admin shell and component primitives acceptance suite.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  BLUEPRINT_GROUPS,
  BLUEPRINT_PAGES,
  PORTFOLIO_PROPERTIES,
  getBlueprintPageByName,
  getBlueprintPageBySlug,
  isBlueprintSlug,
} from "../admin-app/lib/blueprint-nav.ts";
import {
  ADMIN_ROUTE_IDS,
  ROUTE_CAPABILITY,
  blueprintRouteFromSegment,
  getRouteCapability,
  routeIdFromSegment,
  routePath,
} from "../admin-app/lib/routes.ts";
import { DASHBOARD_NAV } from "../src/dashboard/navigation.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

test("all 8 blueprint groups and 30 blueprint pages are registered", () => {
  assert.equal(BLUEPRINT_GROUPS.length, 8);
  const expectedGroups = [
    "The Collection",
    "Stay",
    "Eat & Drink",
    "Experiences",
    "Commercial Engine",
    "Content Studio",
    "Signals",
    "Controls",
  ];
  assert.deepEqual(
    BLUEPRINT_GROUPS.map((g) => g.title),
    expectedGroups,
  );

  // Exactly 30 pages as specified in Master Blueprint v2.9 control matrix
  assert.equal(BLUEPRINT_PAGES.length, 30);

  const slugs = new Set<string>();
  for (const page of BLUEPRINT_PAGES) {
    assert.ok(page.slug, `${page.name} must have a slug`);
    assert.ok(!slugs.has(page.slug), `Duplicate slug: ${page.slug}`);
    slugs.add(page.slug);
    assert.equal(page.path, `/${page.slug}`);
    assert.ok(isBlueprintSlug(page.slug));
    assert.ok(getBlueprintPageBySlug(page.slug));
    assert.ok(getBlueprintPageByName(page.name));
  }
});

test("Content Studio features nested Design + Layout subgroup with Rate Cards and Themes", () => {
  const contentStudio = BLUEPRINT_GROUPS.find((g) => g.title === "Content Studio");
  assert.ok(contentStudio);
  assert.ok(contentStudio.subgroups);
  assert.equal(contentStudio.subgroups.length, 1);

  const designLayout = contentStudio.subgroups[0];
  assert.equal(designLayout.title, "Design + Layout");
  assert.equal(designLayout.pages.length, 2);

  const rateCards = designLayout.pages.find((p) => p.name === "Rate Cards");
  const themes = designLayout.pages.find((p) => p.name === "Themes");
  assert.ok(rateCards, "Rate Cards must be under Design + Layout");
  assert.ok(themes, "Themes must be under Design + Layout");
  assert.equal(rateCards.subgroup, "Design + Layout");
  assert.equal(themes.subgroup, "Design + Layout");

  // Blueprint alignment: Rate Cards and Themes respect feature flag and COW-146 integration
  assert.equal(rateCards.featureFlag, "configurable-rate-cards");
  assert.equal(rateCards.integrationIssue, "COW-146");
  assert.equal(themes.featureFlag, "configurable-rate-cards");
  assert.equal(themes.integrationIssue, "COW-146");
});

test("all 30 blueprint slugs declare exact capabilities without fallback", () => {
  // Ensure every single one of the 30 pages is explicitly defined in ROUTE_CAPABILITY
  for (const page of BLUEPRINT_PAGES) {
    assert.ok(
      Object.prototype.hasOwnProperty.call(ROUTE_CAPABILITY, page.slug),
      `ROUTE_CAPABILITY must explicitly define ${page.slug} without relying on a fallback`,
    );
  }

  // Exact capability expectations per blueprint and Worker API security requirements
  const expectedEditRoutes = ["rooms", "hotspots", "amenities", "icons", "highlights", "themes", "wordsmith"];
  for (const route of expectedEditRoutes) {
    assert.equal(ROUTE_CAPABILITY[route], "edit", `${route} must require edit capability`);
  }

  assert.equal(ROUTE_CAPABILITY["recovery"], "recovery", "recovery must require recovery capability");

  const expectedSettingsRoutes = ["settings", "users-access", "data-sync", "audit-log"];
  for (const route of expectedSettingsRoutes) {
    assert.equal(ROUTE_CAPABILITY[route], "settings", `${route} must require settings capability`);
  }

  const expectedReadRoutes = [
    "media",
    "rates",
    "policies",
    "events",
    "add-ons",
    "upgrades",
    "analytics",
    "outlets",
    "menu-builder",
    "local-insights",
    "targeting",
    "social-feed",
    "messaging",
    "design-layout",
    "rate-cards",
    "guest-behavior",
  ];
  for (const route of expectedReadRoutes) {
    assert.equal(ROUTE_CAPABILITY[route], "read", `${route} must have read capability`);
  }
});

test("delivered routes map to active panels with scoped category filters", () => {
  const deliveredPages = BLUEPRINT_PAGES.filter((p) => p.isDelivered);
  assert.equal(deliveredPages.length, 22);

  // Exact route-to-panel mapping dictionary for all 22 delivered pages
  const EXPECTED_DELIVERED_MAPPINGS: Record<
    string,
    { name: string; deliveredRouteId: string; repoRoute: string; expectedCapability: string }
  > = {
    locations: {
      name: "Locations",
      deliveredRouteId: "locations",
      repoRoute: "/locations",
      expectedCapability: "edit",
    },
    buildings: {
      name: "Buildings",
      deliveredRouteId: "buildings",
      repoRoute: "/buildings",
      expectedCapability: "edit",
    },
    highlights: {
      name: "Highlights",
      deliveredRouteId: "amenities",
      repoRoute: "/amenities",
      expectedCapability: "edit",
    },
    rooms: {
      name: "Rooms",
      deliveredRouteId: "rooms",
      repoRoute: "/rooms",
      expectedCapability: "edit",
    },
    hotspots: {
      name: "Hotspots",
      deliveredRouteId: "hotspots",
      repoRoute: "/hotspots",
      expectedCapability: "edit",
    },
    amenities: {
      name: "Amenities",
      deliveredRouteId: "amenities",
      repoRoute: "/amenities",
      expectedCapability: "edit",
    },
    events: {
      name: "Events",
      deliveredRouteId: "events",
      repoRoute: "/events",
      expectedCapability: "read",
    },
    rates: {
      name: "Rates",
      deliveredRouteId: "rates",
      repoRoute: "/rates",
      expectedCapability: "read",
    },
    "add-ons": {
      name: "Add-ons",
      deliveredRouteId: "add-ons",
      repoRoute: "/add-ons",
      expectedCapability: "read",
    },
    upgrades: {
      name: "Upgrades",
      deliveredRouteId: "upgrades",
      repoRoute: "/upgrades",
      expectedCapability: "read",
    },
    policies: {
      name: "Policies",
      deliveredRouteId: "policies",
      repoRoute: "/policies",
      expectedCapability: "read",
    },
    recovery: {
      name: "Booking Recovery",
      deliveredRouteId: "recovery",
      repoRoute: "/recovery",
      expectedCapability: "recovery",
    },
    media: {
      name: "Media",
      deliveredRouteId: "media",
      repoRoute: "/media",
      expectedCapability: "read",
    },
    icons: {
      name: "Icon Library",
      deliveredRouteId: "icons",
      repoRoute: "/icons",
      expectedCapability: "edit",
    },
    wordsmith: {
      name: "Wordsmith",
      deliveredRouteId: "wordsmith",
      repoRoute: "/wordsmith",
      expectedCapability: "edit",
    },
    analytics: {
      name: "Performance Insights",
      deliveredRouteId: "analytics",
      repoRoute: "/analytics",
      expectedCapability: "read",
    },
    settings: {
      name: "Engine Options",
      deliveredRouteId: "settings",
      repoRoute: "/settings",
      expectedCapability: "settings",
    },
    themes: {
      name: "Themes",
      deliveredRouteId: "themes",
      repoRoute: "/themes",
      expectedCapability: "edit",
    },
    "users-access": {
      name: "Users & Access",
      deliveredRouteId: "users-access",
      repoRoute: "/users-access",
      expectedCapability: "settings",
    },
    "social-feed": {
      name: "Social Feed",
      deliveredRouteId: "social-feed",
      repoRoute: "/social-feed",
      expectedCapability: "read",
    },
    "data-sync": {
      name: "Data Sync",
      deliveredRouteId: "data-sync",
      repoRoute: "/data-sync",
      expectedCapability: "settings",
    },
    "audit-log": {
      name: "Audit Log",
      deliveredRouteId: "audit-log",
      repoRoute: "/audit-log",
      expectedCapability: "settings",
    },
  };

  for (const page of deliveredPages) {
    const expected = EXPECTED_DELIVERED_MAPPINGS[page.slug];
    assert.ok(expected, `Delivered page ${page.slug} must be registered in EXPECTED_DELIVERED_MAPPINGS`);
    assert.equal(page.name, expected.name, `${page.slug} name must match expected`);
    const deliveredRoute = page.deliveredRouteId ?? page.deliveredBlueprintRouteId;
    assert.equal(deliveredRoute, expected.deliveredRouteId, `${page.slug} must map to ${expected.deliveredRouteId}`);
    assert.equal(page.repoRoute, expected.repoRoute, `${page.slug} repoRoute must match`);
    assert.equal(ROUTE_CAPABILITY[deliveredRoute!], expected.expectedCapability, `${page.slug} capability mismatch`);
  }

  assert.equal(
    Object.keys(EXPECTED_DELIVERED_MAPPINGS).length,
    deliveredPages.length,
    "EXPECTED_DELIVERED_MAPPINGS must cover every delivered page",
  );

  // Highlights maps to amenities panel with distinct category scope
  const highlights = getBlueprintPageBySlug("highlights");
  assert.ok(highlights);
  assert.equal(highlights.deliveredRouteId, "amenities");
  assert.equal(highlights.repoRoute, "/amenities");
  assert.deepEqual(highlights.filterCategories, [
    "Property",
    "Outlet",
    "Location",
    "Other",
  ]);

  // The Benefits (amenities) maps to amenities panel with Rooms category scope & COW-151
  const amenities = getBlueprintPageBySlug("amenities");
  assert.ok(amenities);
  assert.equal(amenities.deliveredRouteId, "amenities");
  assert.equal(amenities.repoRoute, "/amenities");
  assert.deepEqual(amenities.filterCategories, ["Rooms"]);
  assert.equal(amenities.issue, "COW-151");
  assert.notEqual(amenities.issue, "COW-153");

  // Route resolution in section page verifies distinct scoping for Highlights and Amenities
  const sectionPage = read("admin-app/app/(admin)/[section]/page.tsx");
  assert.match(sectionPage, /collectionScope=\{highlightsScope\}/);
  assert.match(sectionPage, /collectionScope=\{benefitsScope\}/);
  assert.match(sectionPage, /filterCategories:\s*\["Property", "Outlet", "Location", "Other"\]/);
  assert.match(sectionPage, /filterCategories:\s*\["Rooms"\]/);
});

test("Worker amenities API returns canonical category metadata and DashboardPanelHost strictly enforces distinct collection filtering and creation inheritance", () => {
  const workerAmenities = read("worker/room-amenities.ts");
  // COW-151: the catalog read joins the real category/type lookup records and
  // carries the source auto-inclusion flag alongside the availability scope.
  assert.match(
    workerAmenities,
    /FROM amenities_features af\s+LEFT JOIN amenity_feature_categories c\s+ON c\.tenant_id = af\.tenant_id AND c\.id = af\.category_id\s+LEFT JOIN amenity_feature_types t\s+ON t\.tenant_id = af\.tenant_id AND t\.id = af\.type_id\s+WHERE af\.tenant_id = \?1/,
    "Worker must join category and type lookup records for the tenant",
  );
  assert.match(
    workerAmenities,
    /af\.category_id, af\.type_id, af\.auto_include_in_rooms/,
    "Worker must select category, type and auto-include columns",
  );
  assert.match(
    workerAmenities,
    /categoryId:\s*\(scopeById\.get\(amenity\.id\)\?\.category_id/,
    "Worker must return categoryId",
  );
  assert.match(
    workerAmenities,
    /category:\s*\(scopeById\.get\(amenity\.id\)\?\.category_id/,
    "Worker must return category",
  );
  assert.match(
    workerAmenities,
    /categoryCode:\s*\(scopeById\.get\(amenity\.id\)\?\.category_id/,
    "Worker must return categoryCode",
  );
  assert.match(
    workerAmenities,
    /categoryName:\s*\(scopeById\.get\(amenity\.id\)\?\.category_name/,
    "Worker must return the lookup category name",
  );
  assert.match(
    workerAmenities,
    /typeName:\s*\(scopeById\.get\(amenity\.id\)\?\.type_name/,
    "Worker must return the lookup type name",
  );
  assert.match(
    workerAmenities,
    /autoIncludeInRooms:/,
    "Worker must return the source auto-inclusion flag without conflating it with is_global",
  );

  const panelHost = read("admin-app/lib/amenity-collection.ts");
  // Fail closed on missing/whitespace category metadata
  assert.match(
    panelHost,
    /if \(typeof category !== "string" \|\| !category\.trim\(\)\) return false;/,
    "DashboardPanelHost must fail closed when category metadata is missing or whitespace",
  );
  assert.match(
    panelHost,
    /allowedCategories\.includes\(category\.trim\(\)\.toLowerCase\(\)\)/,
    "DashboardPanelHost must match categories case-insensitively against allowed collection scope",
  );
  // Enforce permitted category on feature creation without silent conversion
  assert.match(
    panelHost,
    /path\.startsWith\("\/api\/admin\/amenities-features"\)/,
    "DashboardPanelHost must intercept feature creation on amenities-features",
  );
  assert.match(
    panelHost,
    /if \(!rawCat \|\| !allowedCategories\.includes\(rawCat\)\)/,
    "DashboardPanelHost must reject invalid category selections",
  );
  assert.match(
    panelHost,
    /throw new Error\(\s*`Invalid category/,
    "DashboardPanelHost must throw descriptive error on invalid category rather than silently converting",
  );

  // COW-151: category/type codes are validated against the tenant's lookup
  // records — the lookup tables, not a hardcoded enum, are authoritative.
  const iconRegistry = read("worker/icon-registry.ts");
  assert.match(
    iconRegistry,
    /FROM amenity_feature_categories WHERE tenant_id=\?1 AND id=\?2 AND active=1/,
    "Feature creation must verify the category against tenant lookup records",
  );
  assert.match(
    iconRegistry,
    /FROM amenity_feature_types WHERE tenant_id=\?1 AND id=\?2 AND active=1/,
    "Feature creation must verify the type against tenant lookup records",
  );
  assert.doesNotMatch(
    iconRegistry,
    /categoryId: z\.enum\(/,
    "Category must not be a hardcoded enum; the lookup table is authoritative",
  );
});

test("production shell derives property choices from the verified Worker response", () => {
  const layout = read("admin-app/app/(admin)/layout.tsx");
  assert.match(layout, /await getAdminPropertyOptions\(session\)/);
  assert.match(layout, /properties=\{properties\}/);
  const session = read("admin-app/lib/session.ts");
  assert.match(session, /api\/admin\/property-scope/);
});

test("AdminShell connects mobile menu trigger to Radix dialog with focus restoration", () => {
  const shellSource = read("admin-app/components/admin-shell/admin-shell.tsx");
  assert.match(
    shellSource,
    /const menuTriggerRef = React\.useRef<HTMLButtonElement \| null>\(null\);/,
    "AdminShell must create a ref for the mobile menu trigger button",
  );
  assert.match(
    shellSource,
    /triggerRef=\{menuTriggerRef\}/,
    "AdminShell must pass triggerRef to AdminSidebar",
  );
  assert.match(
    shellSource,
    /ref=\{menuTriggerRef\}/,
    "AdminShell must attach ref to the mobile menu button",
  );
  assert.match(
    shellSource,
    /aria-controls="mobile-navigation-drawer"/,
    "AdminShell must declare aria-controls on the mobile menu button",
  );

  const sidebarSource = read("admin-app/components/admin-shell/sidebar.tsx");
  assert.match(
    sidebarSource,
    /triggerRef\?: React\.RefObject<HTMLButtonElement \| null>;/,
    "AdminSidebar must accept triggerRef",
  );
  assert.match(
    sidebarSource,
    /onCloseAutoFocus=\{\(e\) => \{/,
    "AdminSidebar must handle onCloseAutoFocus on DialogPrimitive.Content",
  );
  assert.match(
    sidebarSource,
    /triggerRef\?\.current\?\.focus\(\);/,
    "AdminSidebar must restore focus to triggerRef on drawer dismissal",
  );
});

test("shadcn UI primitives expose accessible semantics and styling tokens", () => {
  // Button
  const buttonSource = read("admin-app/components/ui/button.tsx");
  assert.match(buttonSource, /buttonVariants/);
  assert.match(buttonSource, /class-variance-authority/);
  assert.match(buttonSource, /asChild/);
  assert.match(buttonSource, /Slot/);
  assert.match(buttonSource, /bg-primary/);

  // Dialog
  const dialogSource = read("admin-app/components/ui/dialog.tsx");
  assert.match(dialogSource, /@radix-ui\/react-dialog/);
  assert.match(dialogSource, /DialogOverlay/);
  assert.match(dialogSource, /DialogContent/);
  assert.match(dialogSource, /DialogTitle/);
  assert.match(dialogSource, /DialogDescription/);
  assert.match(dialogSource, /DialogClose/);
  assert.match(dialogSource, /Close/);

  // Tabs
  const tabsSource = read("admin-app/components/ui/tabs.tsx");
  assert.match(tabsSource, /@radix-ui\/react-tabs/);
  assert.match(tabsSource, /TabsList/);
  assert.match(tabsSource, /TabsTrigger/);
  assert.match(tabsSource, /TabsContent/);

  // Card
  const cardSource = read("admin-app/components/ui/card.tsx");
  assert.match(cardSource, /CardHeader/);
  assert.match(cardSource, /CardTitle/);
  assert.match(cardSource, /CardDescription/);
  assert.match(cardSource, /CardContent/);
  assert.match(cardSource, /CardFooter/);

  // Breadcrumb
  const breadcrumbSource = read("admin-app/components/ui/breadcrumb.tsx");
  assert.match(breadcrumbSource, /aria-label="breadcrumb"/);
  assert.match(breadcrumbSource, /BreadcrumbList/);
  assert.match(breadcrumbSource, /BreadcrumbItem/);
  assert.match(breadcrumbSource, /BreadcrumbLink/);
  assert.match(breadcrumbSource, /BreadcrumbPage/);
  assert.match(breadcrumbSource, /BreadcrumbSeparator/);

  // PropertySelector: Menu-button semantics (not combobox), responsive sizing, locked state
  const propertySelector = read("admin-app/components/ui/property-selector.tsx");
  assert.doesNotMatch(propertySelector, /role="combobox"/, "Must not use combobox semantics");
  assert.match(propertySelector, /DropdownMenuTrigger/);
  assert.match(propertySelector, /useAdminProperty\(\)/);
  assert.match(propertySelector, /isSwitchingDisabled/);
  assert.match(propertySelector, /max-w-\[140px\] xs:max-w-\[180px\] sm:max-w-\[220px\]/);
  assert.match(propertySelector, /aria-label=\{`Property scope: \${currentProperty\.name}`\}/);

  // BottomActionBar: Region semantics, live polite status, disabled action props
  const bottomActionBar = read("admin-app/components/ui/bottom-action-bar.tsx");
  assert.match(bottomActionBar, /role="region"/);
  assert.match(bottomActionBar, /aria-label="Workflow action bar"/);
  assert.match(bottomActionBar, /aria-live="polite"/);
  assert.match(bottomActionBar, /saveDisabled/);
  assert.match(bottomActionBar, /publishDisabled/);
  assert.match(bottomActionBar, /disabledReason/);

  // ResponsiveCollection: keyExtractor, searchFilter, renderCard, renderListItem
  const collectionSource = read("admin-app/components/ui/responsive-collection.tsx");
  assert.match(collectionSource, /CollectionViewMode/);
  assert.match(collectionSource, /aria-label="View layout toggle"/);
  assert.match(collectionSource, /keyExtractor/);
  assert.match(collectionSource, /searchFilter/);
  assert.match(collectionSource, /renderCard/);
  assert.match(collectionSource, /renderListItem/);
});

test("admin shell wires skip link, persistent sidebar, Radix mobile drawer, and proper sticky positioning", () => {
  const shell = read("admin-app/components/admin-shell/admin-shell.tsx");
  assert.match(shell, /href="#admin-main"/);
  assert.match(shell, /Skip to main content/);
  assert.match(shell, /AdminSidebar/);
  assert.match(shell, /PropertySelector/);
  assert.match(shell, /Breadcrumb/);
  assert.match(shell, /SignOutButton/);
  assert.match(shell, /id="admin-main"/);
  assert.match(shell, /<AdminPropertyProvider/);

  // Sticky action bar ancestor overflow: admin-main must NOT have overflow-x-hidden which breaks sticky
  assert.doesNotMatch(shell, /id="admin-main"[^>]*overflow-x-hidden/);
  assert.doesNotMatch(shell, /id="admin-main"[^>]*overflow-hidden/);

  const sidebar = read("admin-app/components/admin-shell/sidebar.tsx");
  // Mobile drawer uses Radix Dialog primitives for focus trapping & restoration
  assert.match(sidebar, /@radix-ui\/react-dialog/);
  assert.match(sidebar, /DialogPrimitive\.Root/);
  assert.match(sidebar, /DialogPrimitive\.Portal/);
  assert.match(sidebar, /DialogPrimitive\.Overlay/);
  assert.match(sidebar, /DialogPrimitive\.Content/);
  assert.match(sidebar, /DialogPrimitive\.Title/);

  // Distinct navigation labels and unique IDs for desktop vs mobile
  assert.match(sidebar, /aria-label=\{\`\$\{idPrefix === "mobile" \? "Mobile" : "Desktop"\} Blueprint Navigation\`\}/);
  assert.match(sidebar, /\`\${idPrefix}-nav-group-\${group\.id}\`/);
  assert.match(sidebar, /\`\${idPrefix}-design-layout-subgroup\`/);
  assert.match(sidebar, /aria-current=\{isActive \? "page" : undefined\}/);
});

test("blueprint views enforce D06 publication contract and clean state lifecycle", () => {
  const blueprintView = read("admin-app/components/admin-shell/blueprint-section-view.tsx");

  // D06 contract: Save and Publish are disabled with explicit work order attribution
  assert.match(blueprintView, /saveDisabled=\{true\}/);
  assert.match(blueprintView, /publishDisabled=\{true\}/);
  assert.match(blueprintView, /disabledReason=\{`Durable workflow delivered under \${page\.issue}/);
  assert.match(blueprintView, /publication contract \(D06\)/);

  // Status message timers conflict: statusTimerRef cancels previous timers
  assert.match(blueprintView, /statusTimerRef/);
  assert.match(blueprintView, /clearTimeout\(statusTimerRef\.current\)/);

  // Cancel dialog: inspection is read-only, does not create phantom unsaved changes
  assert.match(blueprintView, /handleInspect/);
  assert.match(blueprintView, /setIsDialogOpen\(false\)/);
  assert.doesNotMatch(blueprintView, /setIsDirty\(true\)/);
});

test("layout uses AdminShell and section page supports delivered panels and blueprint views", () => {
  const layout = read("admin-app/app/(admin)/layout.tsx");
  assert.match(layout, /AdminShell/);
  assert.match(layout, /getAdminSession/);
  assert.match(layout, /redirect\("\/login/);

  const sectionPage = read("admin-app/app/(admin)/[section]/page.tsx");
  assert.match(sectionPage, /routeIdFromSegment/);
  assert.match(sectionPage, /blueprintRouteFromSegment/);
  assert.match(sectionPage, /can\(session, ROUTE_CAPABILITY\[route\]\)/);
  assert.match(sectionPage, /DashboardPanelHost/);
  assert.match(sectionPage, /BlueprintSectionView/);
  assert.match(sectionPage, /notFound\(\)/);

  // Verify blueprint route resolution
  assert.equal(blueprintRouteFromSegment("locations")?.name, "Locations");
  assert.equal(blueprintRouteFromSegment("rate-cards")?.name, "Rate Cards");
  assert.equal(blueprintRouteFromSegment("themes")?.name, "Themes");
  assert.equal(blueprintRouteFromSegment("not-a-slug"), null);
});

test("interactive component verification: PropertySelector, AdminShell mobile drawer, and BottomActionBar", async () => {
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
  const originalEventTarget = globalThis.EventTarget;
  globalThis.EventTarget = dom.window.EventTarget as any;
  globalThis.Event = dom.window.Event as any;
  globalThis.CustomEvent = dom.window.CustomEvent as any;
  globalThis.MouseEvent = dom.window.MouseEvent as any;
  globalThis.KeyboardEvent = dom.window.KeyboardEvent as any;
  globalThis.FocusEvent = dom.window.FocusEvent as any;
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window) as any;
  globalThis.MutationObserver = dom.window.MutationObserver as any;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as any;

  const esbuild = (await import("esbuild")).default;
  const path = (await import("node:path")).default;
  const { rmSync, mkdirSync, writeFileSync } = await import("node:fs");

  const tmpDir = "./tests/.tmp_test_admin_shell";
  mkdirSync(tmpDir, { recursive: true });

  writeFileSync(
    `${tmpDir}/next-link.js`,
    `import React from "react";
    export default function Link({ href, children, onClick, ...props }) {
      return React.createElement("a", { href, onClick, ...props }, children);
    }`,
  );
  writeFileSync(
    `${tmpDir}/next-nav.js`,
    `export function usePathname() { return "/"; }
    export function useRouter() { return { push() {}, replace() {} }; }`,
  );

  const entryFile = `${tmpDir}/entry.ts`;
  writeFileSync(
    entryFile,
    `
    export { AdminShell } from "../../admin-app/components/admin-shell/admin-shell.tsx";
    export { AdminSidebar } from "../../admin-app/components/admin-shell/sidebar.tsx";
    export { PropertySelector } from "../../admin-app/components/ui/property-selector.tsx";
    export { BottomActionBar } from "../../admin-app/components/ui/bottom-action-bar.tsx";
    export { AdminPropertyProvider, useAdminProperty } from "../../admin-app/lib/property-context.tsx";
    `,
  );

  esbuild.buildSync({
    entryPoints: [entryFile],
    outfile: `${tmpDir}/bundle.js`,
    bundle: true,
    format: "esm",
    packages: "external",
    jsx: "automatic",
    alias: {
      "next/link": path.resolve(`${tmpDir}/next-link.js`),
      "next/navigation": path.resolve(`${tmpDir}/next-nav.js`),
    },
  });

  try {
    const React = await import("react");
    const { render, screen, fireEvent, act } = await import("@testing-library/react");
    const {
      AdminShell,
      AdminSidebar,
      PropertySelector,
      AdminPropertyProvider,
      useAdminProperty,
      BottomActionBar,
    } = await import(
      new URL("./tests/.tmp_test_admin_shell/bundle.js", "file://" + process.cwd() + "/").href
    );

    // 1. BottomActionBar verification
    const { unmount: unmountBar } = render(
      React.createElement(BottomActionBar, {
        isDirty: true,
        saveDisabled: true,
        publishDisabled: true,
        disabledReason: "Durable editing delivered under COW-149",
      }),
    );

    const region = screen.getByRole("region", { name: /workflow action bar/i });
    assert.ok(region, "Action bar region must be present");
    const banner = screen.getByText(/Durable editing delivered under COW-149/i);
    assert.ok(banner, "Disabled reason banner must be displayed");
    unmountBar();

    // 2. PropertySelector verification: Production layout disabled state
    const { unmount: unmountSelectorDisabled } = render(
      React.createElement(
        AdminPropertyProvider,
        { properties: PORTFOLIO_PROPERTIES, initialPropertyId: "nashville", isSwitchingDelivered: false },
        React.createElement(PropertySelector),
      ),
    );

    const selectorDisabledBtn = screen.getByRole("button", {
      name: /Property scope: Urban Cowboy Nashville/i,
    });
    assert.ok(selectorDisabledBtn, "Property selector button must reflect active property scope");
    assert.equal(
      selectorDisabledBtn.hasAttribute("disabled"),
      true,
      "Button must be disabled in production layout until COW-144 is delivered",
    );
    assert.match(
      selectorDisabledBtn.getAttribute("title") || "",
      /COW-144/,
      "Button tooltip must reference COW-144 locking",
    );
    unmountSelectorDisabled();

    // 3. PropertySelector verification: Permitted interaction when switching is delivered
    let reportedProperty: any = null;
    const { unmount: unmountSelectorEnabled } = render(
      React.createElement(
        AdminPropertyProvider,
        {
          properties: PORTFOLIO_PROPERTIES,
          initialPropertyId: "all",
          isSwitchingDelivered: true,
          onPropertyChange: (p: any) => {
            reportedProperty = p;
          },
        },
        React.createElement(PropertySelector),
      ),
    );

    const selectorEnabledBtn = screen.getByRole("button", {
      name: /Property scope: All Properties \(Portfolio\)/i,
    });
    assert.ok(selectorEnabledBtn, "Enabled selector button must be present");
    assert.equal(
      selectorEnabledBtn.hasAttribute("disabled"),
      false,
      "Button must NOT be disabled when switching is delivered",
    );
    assert.equal(
      selectorEnabledBtn.getAttribute("title"),
      null,
      "Button tooltip must NOT lock when switching is delivered",
    );

    // Open dropdown menu via Radix pointerDown trigger
    await act(async () => {
      fireEvent.pointerDown(selectorEnabledBtn, { button: 0, ctrlKey: false });
    });

    const catskillsItem = screen.getByText("Urban Cowboy Catskills");
    assert.ok(catskillsItem, "Dropdown item for Catskills must be displayed");

    // Click Catskills item to switch property
    await act(async () => {
      fireEvent.click(catskillsItem);
    });

    assert.ok(reportedProperty, "onPropertyChange must be called when selecting property from menu");
    assert.equal(reportedProperty.id, "catskills");
    assert.equal(reportedProperty.name, "Urban Cowboy Catskills");

    const updatedSelectorBtn = screen.getByRole("button", {
      name: /Property scope: Urban Cowboy Catskills/i,
    });
    assert.ok(updatedSelectorBtn, "Selector button label must update to reflect new property scope");
    unmountSelectorEnabled();

    // Exercise the real provider setter and effective selection after grant changes.
    const cats = PORTFOLIO_PROPERTIES.find(p => p.id === "catskills")!;
    const nash = PORTFOLIO_PROPERTIES.find(p => p.id === "nashville")!;
    function ScopeProbe() {
      const scope = useAdminProperty();
      return React.createElement("div", null,
        React.createElement("output", { "data-testid": "actual-scope" }, scope.currentPropertyId),
        React.createElement("button", { onClick: () => scope.setPropertyId("nashville") }, "Choose Nashville"),
        React.createElement("button", { onClick: () => scope.setPropertyId("all") }, "Choose All"));
    }
    const provider = (properties: typeof PORTFOLIO_PROPERTIES) => React.createElement(AdminPropertyProvider,
      { properties, initialPropertyId: "catskills", isSwitchingDelivered: true }, React.createElement(ScopeProbe));
    const scoped = render(provider([cats, nash]));
    await act(async () => { fireEvent.click(screen.getByText("Choose All")); });
    assert.equal(screen.getByTestId("actual-scope").textContent, "catskills");
    await act(async () => { fireEvent.click(screen.getByText("Choose Nashville")); });
    assert.equal(screen.getByTestId("actual-scope").textContent, "nashville");
    scoped.rerender(provider([cats]));
    assert.equal(screen.getByTestId("actual-scope").textContent, "catskills");
    scoped.rerender(provider([]));
    assert.equal(screen.getByTestId("actual-scope").textContent, "");
    scoped.unmount();

    // 4. AdminShell mobile drawer accessibility: open, focus trap, escape dismissal, focus restoration, link closure
    const { unmount: unmountShell } = render(
      React.createElement(
        AdminShell,
        null,
        React.createElement("div", { id: "test-content" }, "Admin Content"),
      ),
    );

    const menuTrigger = screen.getByRole("button", { name: /open navigation menu/i });
    assert.ok(menuTrigger, "Mobile menu hamburger button must be present");
    menuTrigger.focus();
    assert.equal(dom.window.document.activeElement, menuTrigger, "Hamburger button must have initial focus");

    // Click hamburger button to open mobile drawer
    await act(async () => {
      fireEvent.click(menuTrigger);
    });

    let mobileDrawer = dom.window.document.getElementById("mobile-navigation-drawer");
    assert.ok(mobileDrawer, "Mobile navigation drawer must open in DOM");

    // Verify distinct navigation labels and unique IDs
    const desktopNav = dom.window.document.querySelector("nav[aria-label='Desktop Blueprint Navigation']");
    const mobileNav = dom.window.document.querySelector("nav[aria-label='Mobile Blueprint Navigation']");
    assert.ok(desktopNav, "Desktop navigation must have distinct aria-label");
    assert.ok(mobileNav, "Mobile navigation must have distinct aria-label");

    const desktopGroup = dom.window.document.getElementById("desktop-nav-group-the-collection");
    const mobileGroup = dom.window.document.getElementById("mobile-nav-group-the-collection");
    assert.ok(desktopGroup, "Desktop group must have desktop-prefixed ID");
    assert.ok(mobileGroup, "Mobile group must have mobile-prefixed ID");
    assert.notEqual(desktopGroup?.id, mobileGroup?.id, "Desktop and mobile group IDs must be unique");

    // Press Escape to dismiss drawer and verify focus restoration to hamburger button
    await act(async () => {
      fireEvent.keyDown(mobileDrawer!, { key: "Escape" });
    });

    mobileDrawer = dom.window.document.getElementById("mobile-navigation-drawer");
    assert.equal(mobileDrawer, null, "Mobile navigation drawer must close on Escape");
    assert.equal(
      dom.window.document.activeElement,
      menuTrigger,
      "Focus must be restored to opening hamburger button on drawer dismissal",
    );

    // Re-open mobile drawer and test closing when clicking a navigation link
    await act(async () => {
      fireEvent.click(menuTrigger);
    });

    mobileDrawer = dom.window.document.getElementById("mobile-navigation-drawer");
    assert.ok(mobileDrawer, "Mobile navigation drawer must re-open on hamburger click");

    const firstMobileLink = mobileDrawer.querySelector("a");
    assert.ok(firstMobileLink, "Mobile drawer must contain navigation links");

    await act(async () => {
      fireEvent.click(firstMobileLink);
    });

    mobileDrawer = dom.window.document.getElementById("mobile-navigation-drawer");
    assert.equal(mobileDrawer, null, "Mobile navigation drawer must close when activating any navigation link");

    unmountShell();
  } finally {
    globalThis.EventTarget = originalEventTarget;
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
