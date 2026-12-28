#!/usr/bin/env node
// COW-69 static docs smoke checks. Fails the build if required pages, assets,
// component markers, compatibility redirects or safety constraints are missing
// from the export.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { resolveDocsBasePath } from "./base-path.mjs";
import { LEGACY_DOC_REDIRECTS, canonicalUrl, docsUrl } from "./legacy-doc-redirects.mjs";

const out = process.argv[2] ?? "docs-app/out";
const pages = [
  "index.html",
  "components/design/color-swatch/index.html",
  "components/primitives/pill/index.html",
  "components/primitives/button/index.html",
  "components/primitives/switch/index.html",
  "components/primitives/conversion-badges/index.html",
  "components/primitives/preference-icon-button/index.html",
  "components/primitives/step-layout/index.html",
  "components/primitives/step-progress/index.html",
  "components/primitives/progress-bar/index.html",
  "components/primitives/progress-step/index.html",
  "components/primitives/phone-input/index.html",
  "components/primitives/empty-state/index.html",
  "components/primitives/error-state/index.html",
  "components/primitives/loading-state/index.html",
  "components/search/date-range-picker/index.html",
  "components/search/inline-date-range-picker/index.html",
  "components/search/date-search-dropdown/index.html",
  "components/search/search-button/index.html",
  "components/search/search-bar/index.html",
  "components/search/search-dropdowns/index.html",
  "components/match/help-me-choose-modal/index.html",
  "components/match/match-or-browse-screen/index.html",
  "components/match/room-matcher-page/index.html",
  "components/match/matcher-progress/index.html",
  "components/match/match-benefits-card/index.html",
  "components/match/travel-party-button/index.html",
  "components/match/building-experience-list/index.html",
  "components/booking/booking-chrome/index.html",
  "components/booking/booking-summary/index.html",
  "components/booking/booking-details/index.html",
  "components/booking/guest-review-quote-card/index.html",
  "components/visual-features/amenity-icons/index.html",
  "components/visual-features/focus-amenity-icon/index.html",
  "components/visual-features/focus-amenity-count/index.html",
  "components/visual-features/focus-amenity-card/index.html",
  "components/visual-features/focus-amenity-action/index.html",
  "components/visual-features/focus-amenity/index.html",
  "components/visual-features/cms-amenity-icon/index.html",
  "components/visual-features/side-bar-focus-amenity/index.html",
  "components/room-discovery/focus-amenity/index.html",
  "components/room-discovery/room-list-card/index.html",
  "components/room-discovery/multi-room-view/index.html",
  "components/room-discovery/building-icon/index.html",
  "components/room-discovery/amenity-icons/index.html",
  "components/room-discovery/room-detail/index.html",
  "components/room-discovery/multi-room-view-room-type-card/index.html",
  "components/room-discovery/multi-room-view-list-item/index.html",
  "components/room-discovery/multi-room-view-building/index.html",
  "components/room-discovery/rooms-list-card/index.html",
  "components/room-discovery/room-type-list/index.html",
  "components/room-discovery/rooms-list-building/index.html",
  "components/rates-offers/pillar-features/index.html",
  "components/rates-offers/rate-offers/index.html",
  "components/rates-offers/configurable-rate-card/index.html",
  "components/rates-offers/figma-rate-components/index.html",
  "components/journey-layout/photo/index.html",
  "components/journey-layout/photo-tour-arrow/index.html",
  "components/journey-layout/room-photo-tour/index.html",
  "components/journey-layout/arrival/index.html",
  "components/journey-layout/journey-extras/index.html",
  "components/journey-layout/stay-journal/index.html",
  "components/journey-layout/journey-rooms/index.html",
  "components/journey-layout/photo-rate-step/index.html",
  "components/journey-layout/photo-journal/index.html",
  "components/journey-layout/photo-extras-step/index.html",
  "components/journey-layout/photo-arrival/index.html",
  "components/journey-layout/event-merchandising/index.html",
  "components/extras/extras-upsell/index.html",
  "components/cowboy/dog-toggle-button/index.html",
  "design-tokens/typography/index.html",
  "design-tokens/colors/index.html",
  "design-tokens/general-tokens/index.html",
];
// Old component URLs stay live as generated static compatibility pages.
const legacyPages = LEGACY_DOC_REDIRECTS.map(([from]) => `${from.slice(1)}index.html`);
const forbidden = [
  /api\.mews\.com/i,
  /CLOUDFLARE_API_TOKEN/,
  /ADMIN_TOKEN/,
  /WEBFLOW_CMS_API_TOKEN/,
  /Bearer\s+[A-Za-z0-9._-]{16,}/,
];

function fail(message) {
  console.error(`docs smoke failed: ${message}`);
  process.exit(1);
}

if (!existsSync(out)) fail(`missing static output ${out}`);
for (const page of pages) {
  const path = join(out, page);
  if (!existsSync(path)) fail(`missing page ${page}`);
  if (statSync(path).size < 1000) fail(`page too small ${page}`);
}
for (const page of legacyPages) {
  const path = join(out, page);
  if (!existsSync(path)) fail(`missing legacy redirect page ${page}`);
  if (pages.includes(page)) fail(`legacy redirect overwrote a canonical page ${page}`);
}
const htmlByPage = new Map(pages.map((page) => [page, readFileSync(join(out, page), "utf8")]));
const legacyHtmlByPage = new Map(legacyPages.map((page) => [page, readFileSync(join(out, page), "utf8")]));
const html = [...htmlByPage.values()].join("\n");
const markersByPage = {
  "index.html": ["Urban Cowboy Component Library"],
  "components/design/color-swatch/index.html": [
    "Lake Forest",
    "--lake-forest",
    "Oxidized Teal",
    "--oxidized-teal",
    "Design reference",
  ],
  "components/primitives/pill/index.html": ["Dogs allowed"],
  "components/primitives/button/index.html": ["Book Your Stay"],
  "components/primitives/switch/index.html": ["Dog Friendly Room (+ $75)"],
  "components/primitives/preference-icon-button/index.html": ["Your Own Hideaway"],
  "components/cowboy/dog-toggle-button/index.html": ["Bringing the dog"],
  "components/match/travel-party-button/index.html": ["Just the two of us"],
  "components/search/search-button/index.html": ["icon-circle"],
  "components/search/search-bar/index.html": ["2026-11-21 — 2026-11-24", "Search accommodations"],
  "components/search/search-dropdowns/index.html": ["Guest, location and promo panels"],
  "components/booking/booking-chrome/index.html": ["Advance step"],
  "components/primitives/conversion-badges/index.html": ["Badges visible"],
  "components/extras/extras-upsell/index.html": ["Breakfast for two"],
  "components/room-discovery/room-list-card/index.html": ["Fireplace Studio"],
  "components/room-discovery/room-detail/index.html": ["Alpine Bathing Suite"],
  "components/room-discovery/focus-amenity/index.html": ["Pin states"],
  "components/rates-offers/rate-offers/index.html": ["Payment schedule"],
  "components/booking/booking-summary/index.html": ["Fireplace Studio"],
  "components/booking/booking-details/index.html": ["Find your stay"],
  "components/room-discovery/building-icon/index.html": ["MountianViewHaus"],
  "components/room-discovery/amenity-icons/index.html": ["outdoor-tub"],
  "components/rates-offers/configurable-rate-card/index.html": ["STAY AWHILE"],
  "components/journey-layout/photo/index.html": ["Missing source"],
  "components/journey-layout/photo-tour-arrow/index.html": ["Inline chevrons"],
  "components/journey-layout/room-photo-tour/index.html": ["Alpine Bathing Suite"],
  "components/journey-layout/arrival/index.html": ["Match me with a room", "assets/icons/icons-simple/hammock.svg"],
  "components/journey-layout/journey-extras/index.html": ["Estonian Sauna Session"],
  "components/journey-layout/stay-journal/index.html": ["No journal action"],
  "components/journey-layout/journey-rooms/index.html": ["No room action"],
  "components/match/help-me-choose-modal/index.html": ["Help"],
  "components/match/match-or-browse-screen/index.html": ["browse"],
  "components/match/room-matcher-page/index.html": ["Step 1"],
  "components/match/matcher-progress/index.html": ["Step 1"],
  "components/match/match-benefits-card/index.html": ["Private soaking tub"],
  "components/search/date-range-picker/index.html": ["Selected:"],
  "components/primitives/phone-input/index.html": ["valid E.164"],
  "components/primitives/empty-state/index.html": ["Nothing available for these dates"],
  "components/primitives/error-state/index.html": ["Something went wrong"],
  "components/primitives/loading-state/index.html": ["Finding your stay"],
  "components/primitives/step-layout/index.html": ["Select Accommodations"],
  "components/primitives/step-progress/index.html": ["Rooms"],
  "components/primitives/progress-bar/index.html": ["Room"],
  "components/primitives/progress-step/index.html": ["Stepper"],
  "components/search/date-search-dropdown/index.html": ["Selected:"],
  "components/search/inline-date-range-picker/index.html": ["Selected:"],
  "components/match/building-experience-list/index.html": ["Building"],
  "components/booking/guest-review-quote-card/index.html": ["guest review"],
  "components/rates-offers/pillar-features/index.html": ["Pillar"],
  "components/rates-offers/figma-rate-components/index.html": ["BasicRateComponent"],
  "components/journey-layout/photo-rate-step/index.html": ["PhotoRateStep"],
  "components/journey-layout/photo-journal/index.html": ["PhotoJournal"],
  "components/journey-layout/photo-extras-step/index.html": ["PhotoExtrasStep"],
  "components/journey-layout/photo-arrival/index.html": ["PhotoArrival"],
  "components/journey-layout/event-merchandising/index.html": ["EventMerchandising"],
  "components/visual-features/amenity-icons/index.html": ["outdoor-tub"],
  "components/visual-features/focus-amenity-icon/index.html": ["AmenityIcon"],
  "components/visual-features/focus-amenity-count/index.html": ["FocusAmenityCount"],
  "components/visual-features/focus-amenity-card/index.html": ["FocusAmenityCard"],
  "components/visual-features/focus-amenity-action/index.html": ["FocusAmenityAction"],
  "components/visual-features/focus-amenity/index.html": ["Outdoor soaking tub"],
  "components/visual-features/cms-amenity-icon/index.html": ["CmsAmenityIcon"],
  "components/visual-features/side-bar-focus-amenity/index.html": ["SideBarFocusAmenity"],
  "components/room-discovery/multi-room-view-room-type-card/index.html": ["MultiRoomViewRoomTypeCard"],
  "components/room-discovery/multi-room-view-list-item/index.html": ["MultiRoomViewListItem"],
  "components/room-discovery/multi-room-view-building/index.html": ["MultiRoomViewBuilding"],
  "components/room-discovery/rooms-list-card/index.html": ["RoomsListCard"],
  "components/room-discovery/room-type-list/index.html": ["RoomTypeList"],
  "components/room-discovery/rooms-list-building/index.html": ["RoomsListBuilding"],
  "design-tokens/typography/index.html": ["Font families", "--font-heading", "DesertRain", "Aa Bb Cc 0123456789"],
  "design-tokens/colors/index.html": [
    "Main colors", "—lake-forest", "Oxidized Teal", 'data-name="color--swatch"', "#0e301a",
  ],
  "design-tokens/general-tokens/index.html": ["Radii", "--radius-control", "--shadow-card", "--border-width-medium", "Gaps in the current theme"],
};
for (const [page, markers] of Object.entries(markersByPage)) {
  for (const marker of markers) {
    if (!htmlByPage.get(page).includes(marker)) fail(`missing rendered marker "${marker}" on ${page}`);
  }
}
const basePath = resolveDocsBasePath();
for (const [from, to] of LEGACY_DOC_REDIRECTS) {
  const page = `${from.slice(1)}index.html`;
  const legacyHtml = legacyHtmlByPage.get(page);
  const target = docsUrl(to, basePath);
  for (const marker of [
    'http-equiv="refresh"',
    `content="0; url=${target}"`,
    'rel="canonical"',
    `href="${canonicalUrl(to)}"`,
    `<a href="${target}">`,
  ]) {
    if (!legacyHtml.includes(marker)) fail(`missing "${marker}" on legacy redirect ${page}`);
  }
}
if (!html.includes("View source")) fail("missing rendered marker: View source");
// The typography page documents component-library faces only. Keep the
// rate-card-only families out of the static export even though the booking
// engine still declares them.
const typographyHtml = htmlByPage.get("design-tokens/typography/index.html");
const hiddenFonts = JSON.parse(readFileSync(join(process.cwd(), "docs-app", "lib", "hidden-font-families.json"), "utf8"));
for (const family of hiddenFonts) {
  if (typographyHtml.includes(family)) fail(`rate-card-only font family rendered on typography page: ${family}`);
}
const searchIndex = join(out, "search-index.json");
if (!existsSync(searchIndex)) fail("missing static search index");
const searchData = JSON.parse(readFileSync(searchIndex, "utf8"));
const contentRoot = join(process.cwd(), "docs-app", "content", "docs");
const countMdx = (directory) => readdirSync(directory, { withFileTypes: true })
  .reduce((total, entry) => {
    const path = join(directory, entry.name);
    return total + (entry.isDirectory() ? countMdx(path) : Number(entry.name.endsWith(".mdx")));
  }, 0);
const expectedPages = countMdx(contentRoot);
if (searchData.type !== "simple" || searchData.docs?.count !== expectedPages) {
  fail(`static search index covers ${searchData.docs?.count} pages, expected ${expectedPages}`);
}
if (!html.includes(`${resolveDocsBasePath()}/search-index.json`)) {
  fail("static search index is not referenced under the base path");
}
for (const pattern of forbidden) {
  if (pattern.test(html)) fail(`forbidden content in static HTML: ${pattern}`);
}
const staticRoot = join(out, "_next", "static");
if (!existsSync(staticRoot) || readdirSync(staticRoot).length === 0) fail("missing static assets");
if (basePath && !html.includes(`${basePath}/_next/static/`)) {
  fail(`static assets are missing base path ${basePath}`);
}
// Verify canonical API contract & self-hosted Scalar reference are bundled.
for (const apiFile of ["api/reference.html", "api/openapi.yaml", "api/route-inventory.json", "api/route-matrix.md"]) {
  if (!existsSync(join(out, apiFile))) fail(`missing bundled API artifact ${apiFile}`);
}
const referenceHtml = readFileSync(join(out, "api/reference.html"), "utf8");
for (const marker of ['data-url="./openapi.yaml"', "@scalar/api-reference@", 'integrity="sha384-']) {
  if (!referenceHtml.includes(marker)) fail(`bundled api/reference.html missing marker ${marker}`);
}
const canonicalSpec = readFileSync(join(process.cwd(), "docs", "api", "openapi.yaml"), "utf8");
const bundledSpec = readFileSync(join(out, "api/openapi.yaml"), "utf8");
if (bundledSpec !== canonicalSpec) {
  fail("bundled api/openapi.yaml does not match canonical docs/api/openapi.yaml");
}
console.log(`docs smoke passed: ${pages.length} pages, ${legacyPages.length} legacy redirects, static assets present`);
