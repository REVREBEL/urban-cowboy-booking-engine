// Canonical destinations for component URLs that existed before the docs
// reorganization. The static export has no server-side redirect config, so
// these are consumed by the post-build redirect generator and the smoke check.
//
// `amenity-icons` and `focus-amenity` were previously family/overview pages;
// their verbatim replacements are the room-discovery pages, not the newer
// visual-features detail pages.

export const LEGACY_DOC_REDIRECTS = Object.freeze([
  ["/components/amenity-icons/", "/components/room-discovery/amenity-icons/"],
  ["/components/arrival/", "/components/journey-layout/arrival/"],
  ["/components/booking-chrome/", "/components/booking/booking-chrome/"],
  ["/components/booking-details/", "/components/booking/booking-details/"],
  ["/components/booking-summary/", "/components/booking/booking-summary/"],
  ["/components/booking/date-search-dropdown/", "/components/search/date-search-dropdown/"],
  ["/components/booking/inline-date-range-picker/", "/components/search/inline-date-range-picker/"],
  ["/components/building-icon/", "/components/room-discovery/building-icon/"],
  ["/components/button/", "/components/primitives/button/"],
  ["/components/color-swatch/", "/components/design/color-swatch/"],
  ["/components/configurable-rate-card/", "/components/rates-offers/configurable-rate-card/"],
  ["/components/conversion-badges/", "/components/primitives/conversion-badges/"],
  ["/components/date-range-picker/", "/components/search/date-range-picker/"],
  ["/components/dog-toggle-button/", "/components/cowboy/dog-toggle-button/"],
  ["/components/empty-state/", "/components/primitives/empty-state/"],
  ["/components/error-state/", "/components/primitives/error-state/"],
  ["/components/extras-upsell/", "/components/extras/extras-upsell/"],
  ["/components/focus-amenity/", "/components/room-discovery/focus-amenity/"],
  ["/components/help-me-choose-modal/", "/components/match/help-me-choose-modal/"],
  ["/components/journey-extras/", "/components/journey-layout/journey-extras/"],
  ["/components/journey-rooms/", "/components/journey-layout/journey-rooms/"],
  ["/components/loading-state/", "/components/primitives/loading-state/"],
  ["/components/match-benefits-card/", "/components/match/match-benefits-card/"],
  ["/components/match-or-browse-screen/", "/components/match/match-or-browse-screen/"],
  ["/components/matcher-progress/", "/components/match/matcher-progress/"],
  ["/components/phone-input/", "/components/primitives/phone-input/"],
  ["/components/photo-tour-arrow/", "/components/journey-layout/photo-tour-arrow/"],
  ["/components/photo/", "/components/journey-layout/photo/"],
  ["/components/pill/", "/components/primitives/pill/"],
  ["/components/preference-icon-button/", "/components/primitives/preference-icon-button/"],
  ["/components/progress-bar/", "/components/primitives/progress-bar/"],
  ["/components/progress-step/", "/components/primitives/progress-step/"],
  ["/components/rate-offers/", "/components/rates-offers/rate-offers/"],
  ["/components/rates/figma-rate-components/", "/components/rates-offers/figma-rate-components/"],
  ["/components/rates/pillar-features/", "/components/rates-offers/pillar-features/"],
  ["/components/room-list-card/", "/components/room-discovery/room-list-card/"],
  ["/components/room-matcher-page/", "/components/match/room-matcher-page/"],
  ["/components/room-photo-tour/", "/components/journey-layout/room-photo-tour/"],
  ["/components/rooms/building-experience-list/", "/components/match/building-experience-list/"],
  ["/components/rooms/guest-review-quote-card/", "/components/booking/guest-review-quote-card/"],
  ["/components/rooms/multi-room-view/", "/components/room-discovery/multi-room-view/"],
  ["/components/search-bar/", "/components/search/search-bar/"],
  ["/components/search-button/", "/components/search/search-button/"],
  ["/components/search-dropdowns/", "/components/search/search-dropdowns/"],
  ["/components/stay-journal/", "/components/journey-layout/stay-journal/"],
  ["/components/step-layout/", "/components/primitives/step-layout/"],
  ["/components/step-progress/", "/components/primitives/step-progress/"],
  ["/components/switch/", "/components/primitives/switch/"],
  ["/components/travel-party-button/", "/components/match/travel-party-button/"],
]);

const CANONICAL_ORIGIN = "https://cowboy-components.revrebel.io";

/** Deployment URL for a root-relative docs route, including the Pages base path. */
export function docsUrl(route, basePath) {
  return `${basePath}${route}`;
}

/** Absolute canonical URL for a new docs route. */
export function canonicalUrl(route) {
  return `${CANONICAL_ORIGIN}${route}`;
}

/** Minimal, dependency-free compatibility page for a statically hosted route. */
export function redirectHtml(fromRoute, toRoute, basePath) {
  const target = docsUrl(toRoute, basePath);
  const canonical = canonicalUrl(toRoute);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="0; url=${target}">
<link rel="canonical" href="${canonical}">
<meta name="robots" content="noindex">
<title>Page moved — Urban Cowboy Component Library</title>
</head>
<body data-legacy-redirect="${fromRoute}" data-redirect-target="${target}">
<p>This component page has moved. Continue to <a href="${target}">${toRoute}</a>.</p>
<script>location.replace(${JSON.stringify(target)});</script>
</body>
</html>
`;
}
