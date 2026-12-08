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
});

test("delivered routes match active dashboard panels and route capabilities", () => {
  const deliveredPages = BLUEPRINT_PAGES.filter((p) => p.isDelivered);
  assert.ok(deliveredPages.length >= 10);

  for (const page of deliveredPages) {
    assert.ok(page.repoRoute, `${page.name} delivered must have repoRoute`);
    if (page.deliveredRouteId) {
      assert.ok(ADMIN_ROUTE_IDS.includes(page.deliveredRouteId));
      assert.ok(ROUTE_CAPABILITY[page.deliveredRouteId]);
    }
  }

  // Highlights maps to amenities panel
  const highlights = getBlueprintPageBySlug("highlights");
  assert.ok(highlights);
  assert.equal(highlights.deliveredRouteId, "amenities");

  // Every blueprint slug has a defined capability
  for (const page of BLUEPRINT_PAGES) {
    const cap = getRouteCapability(page.slug);
    assert.ok(cap, `Capability for ${page.slug} must be defined`);
    assert.ok(["read", "edit", "recovery", "settings"].includes(cap));
  }
});

test("portfolio property switcher supports multi-property scope", () => {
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

  // PropertySelector
  const propertySelector = read("admin-app/components/ui/property-selector.tsx");
  assert.match(propertySelector, /role="combobox"/);
  assert.match(propertySelector, /PORTFOLIO_PROPERTIES/);
  assert.match(propertySelector, /aria-label="Select property scope"/);

  // BottomActionBar
  const bottomActionBar = read("admin-app/components/ui/bottom-action-bar.tsx");
  assert.match(bottomActionBar, /role="region"/);
  assert.match(bottomActionBar, /aria-label="Workflow action bar"/);
  assert.match(bottomActionBar, /aria-live="polite"/);
  assert.match(bottomActionBar, /isDirty/);
  assert.match(bottomActionBar, /onSave/);
  assert.match(bottomActionBar, /onPublish/);
  assert.match(bottomActionBar, /onDiscard/);

  // ResponsiveCollection
  const collectionSource = read("admin-app/components/ui/responsive-collection.tsx");
  assert.match(collectionSource, /CollectionViewMode/);
  assert.match(collectionSource, /aria-label="View layout toggle"/);
  assert.match(collectionSource, /searchFilter/);
  assert.match(collectionSource, /renderCard/);
  assert.match(collectionSource, /renderListItem/);
});

test("admin shell wires skip link, persistent sidebar, mobile drawer, breadcrumbs, and property selector", () => {
  const shell = read("admin-app/components/admin-shell/admin-shell.tsx");
  assert.match(shell, /href="#admin-main"/);
  assert.match(shell, /Skip to main content/);
  assert.match(shell, /AdminSidebar/);
  assert.match(shell, /PropertySelector/);
  assert.match(shell, /Breadcrumb/);
  assert.match(shell, /SignOutButton/);
  assert.match(shell, /id="admin-main"/);

  const sidebar = read("admin-app/components/admin-shell/sidebar.tsx");
  assert.match(sidebar, /aria-label="Blueprint Navigation"/);
  assert.match(sidebar, /aria-label="Mobile Navigation"/);
  assert.match(sidebar, /aria-expanded/);
  assert.match(sidebar, /aria-current=\{isActive \? "page" : undefined\}/);
  assert.match(sidebar, /BLUEPRINT_GROUPS/);
  assert.match(sidebar, /design-layout-subgroup/);
  assert.match(sidebar, /Escape/);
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
