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
  const expectedEditRoutes = ["rooms", "hotspots", "amenities", "icons", "highlights"];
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
    "locations",
    "buildings",
    "outlets",
    "menu-builder",
    "local-insights",
    "targeting",
    "wordsmith",
    "social-feed",
    "messaging",
    "design-layout",
    "rate-cards",
    "themes",
    "guest-behavior",
  ];
  for (const route of expectedReadRoutes) {
    assert.equal(ROUTE_CAPABILITY[route], "read", `${route} must have read capability`);
  }
});

test("delivered routes map to active panels with scoped category filters", () => {
  const deliveredPages = BLUEPRINT_PAGES.filter((p) => p.isDelivered);
  assert.equal(deliveredPages.length, 14);

  for (const page of deliveredPages) {
    assert.ok(page.repoRoute, `${page.name} delivered must have repoRoute`);
    if (page.deliveredRouteId) {
      assert.ok(ADMIN_ROUTE_IDS.includes(page.deliveredRouteId));
      assert.ok(ROUTE_CAPABILITY[page.deliveredRouteId]);
    }
  }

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

test("portfolio property switcher supports multi-property scope and authorized context", () => {
  assert.equal(PORTFOLIO_PROPERTIES.length, 5);
  const ids = PORTFOLIO_PROPERTIES.map((p) => p.id);
  assert.deepEqual(ids, ["all", "catskills", "nashville", "dive-motel", "denver"]);

  const portfolio = PORTFOLIO_PROPERTIES.find((p) => p.id === "all");
  assert.ok(portfolio?.isPortfolio);

  for (const property of PORTFOLIO_PROPERTIES) {
    assert.ok(property.name);
    assert.ok(property.shortName);
    assert.ok(property.location);
  }

  // Property context source verification
  const contextSource = read("admin-app/lib/property-context.tsx");
  assert.match(contextSource, /AdminPropertyContext/);
  assert.match(contextSource, /AdminPropertyProvider/);
  assert.match(contextSource, /useAdminProperty/);
  assert.match(contextSource, /authorizedPropertyId/);
  assert.match(contextSource, /isSwitchingDelivered/);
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

test("interactive component verification: PropertySelector and BottomActionBar render and handle states", async () => {
  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost" });
  globalThis.window = dom.window as any;
  globalThis.document = dom.window.document as any;
  Object.defineProperty(globalThis, "navigator", {
    value: dom.window.navigator,
    configurable: true,
    writable: true,
  });
  globalThis.HTMLElement = dom.window.HTMLElement as any;

  const esbuild = (await import("esbuild")).default;
  const { rmSync, mkdirSync, writeFileSync } = await import("node:fs");

  const tmpDir = "./tests/.tmp_test_admin_shell";
  mkdirSync(tmpDir, { recursive: true });
  const entryFile = `${tmpDir}/entry.ts`;
  writeFileSync(
    entryFile,
    `
    export { PropertySelector } from "../../admin-app/components/ui/property-selector.tsx";
    export { BottomActionBar } from "../../admin-app/components/ui/bottom-action-bar.tsx";
    export { AdminPropertyProvider, useAdminProperty } from "../../admin-app/lib/property-context.tsx";
    `
  );

  esbuild.buildSync({
    entryPoints: [entryFile],
    outfile: `${tmpDir}/bundle.js`,
    bundle: true,
    format: "esm",
    packages: "external",
  });

  try {
    const React = await import("react");
    const { render, screen } = await import("@testing-library/react");
    const { PropertySelector, AdminPropertyProvider, BottomActionBar } = await import(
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

    // 2. PropertySelector verification
    const { unmount: unmountSelector } = render(
      React.createElement(
        AdminPropertyProvider,
        { initialPropertyId: "nashville", isSwitchingDelivered: false },
        React.createElement(PropertySelector),
      ),
    );

    const selectorBtn = screen.getByRole("button", {
      name: /Property scope: Urban Cowboy Nashville/i,
    });
    assert.ok(selectorBtn, "Property selector button must reflect active property scope");
    assert.equal(
      selectorBtn.hasAttribute("disabled"),
      true,
      "Button must be disabled when switching not delivered",
    );
    assert.match(
      selectorBtn.getAttribute("title") || "",
      /COW-144/,
      "Button tooltip must reference COW-144 locking",
    );
    unmountSelector();
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
