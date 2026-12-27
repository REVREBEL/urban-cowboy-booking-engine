// Representative request catalogue for the COW-214 runtime route audit.
//
// Each entry supplies a deterministic, valid (or explicitly unsupported
// environment) request for one inventory operation. Defaults handle identity
// and path parameters; `SPECIFIC` overrides bodies, query strings, identities
// and expected outcomes where the handler contract differs.

import { TOKENS } from "./apiRouteAudit.mjs";

export const PARAMS = {
  userId: "user-viewer",
  locationId: "catskills",
  buildingId: "building-main",
  roomId: "room-alpine",
  themeId: "theme-1",
  code: "primary",
  policyId: "policy-1",
  rateId: "rate-flex",
  rateCardId: "sample.jpg",
  outletId: "outlet-1",
  activityId: "activity-1",
  eventId: "event-1",
  imageId: "11111111-1111-4111-8111-111111111111",
  postId: "post-1",
  mediaId: "media-1",
  iconId: "11111111-1111-4111-8111-111111111111",
  copyKey: "policy_language.refundable_language",
  settingKey: "setting-custom-1",
  snapshotKey: "locations",
  collection: "locations",
  itemId: "content-1",
  campaignId: "campaign-1",
  cartId: "cart-1",
  deliveryId: "delivery-1",
  tokenId: "token-1",
  reviewId: "review-1",
  unitId: "physical-1",
  componentId: "component-child",
  parentId: "component-parent",
  mappingId: "mapping-1",
  assignmentId: "assignment-1",
  featureId: "feature-1",
  fontId: "body-font",
  file: "sample.jpg",
  targetType: "location",
  targetId: "catskills",
  id: "theme_default",
  entityId: "catskills",
};

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><circle cx="24" cy="24" r="10"/></svg>';
const SVG_REPLACEMENT = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="4" y="4" width="24" height="24"/></svg>';
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

const LIGHT_KEYS = [
  "--background", "--foreground", "--card", "--card-foreground", "--popover", "--popover-foreground",
  "--primary", "--primary-foreground", "--secondary", "--secondary-foreground", "--muted",
  "--muted-foreground", "--accent", "--accent-foreground", "--destructive", "--destructive-foreground",
  "--border", "--input", "--ring", "--chart-1", "--chart-2", "--chart-3", "--chart-4", "--chart-5",
  "--sidebar", "--sidebar-foreground", "--sidebar-primary", "--sidebar-primary-foreground",
  "--sidebar-accent", "--sidebar-accent-foreground", "--sidebar-border", "--sidebar-ring",
  "--font-display", "--font-sans", "--font-serif", "--font-mono", "--tracking-normal", "--radius",
  "--spacing", "--shadow-x", "--shadow-y", "--shadow-blur", "--shadow-spread", "--shadow-opacity",
  "--shadow-color", "--shadow-2xs", "--shadow-xs", "--shadow-sm", "--shadow", "--shadow-md",
  "--shadow-lg", "--shadow-xl", "--shadow-2xl",
];
const DARK_KEYS = LIGHT_KEYS.filter((key) => key !== "--tracking-normal" && key !== "--spacing");
const DIMENSION_VALUES = {
  height: "40",
  controlPy: "1",
  listHover: "1",
  padding: "1",
  cardRadius: "none",
  cardRadiusMultiplier: "1",
  border: "1px",
  buttonPadding: "1",
  buttonRadius: "none",
  buttonBorder: "1px",
  inputPadding: "1",
  inputRadius: "none",
  inputBorder: "1px",
};
const fullThemePayload = () => ({
  light: Object.fromEntries(LIGHT_KEYS.map((key) => [key, key.startsWith("--font") ? "Arial, sans-serif" : "0.5rem"])),
  dark: Object.fromEntries(DARK_KEYS.map((key) => [key, key.startsWith("--font") ? "Arial, sans-serif" : "0.5rem"])),
  dimensions: { ...DIMENSION_VALUES },
});

export const SPECIFIC = {
  // ------------------------------------------------------------------ admin
  "GET /api/admin/references": {},
  "GET /api/admin/property-scope": {},
  "GET /api/admin/audit-logs": { query: { limit: "10" } },
  "GET /api/admin/data-sync": {},
  "POST /api/admin/data-sync/mews-references": { body: { referenceTypes: ["hotel"] } },
  "POST /api/admin/data-sync/cdn-images": { body: {} },
  "GET /api/admin/site-settings": { query: { location: "catskills" } },

  // users & access
  "GET /api/admin/users": {},
  "POST /api/admin/users": {
    body: {
      email: "invited@example.com",
      displayName: "Invited User",
      role: "viewer",
      locationIds: ["catskills"],
      reason: "Audit invite",
    },
  },
  "PATCH /api/admin/users/{userId}": {
    params: { userId: "user-viewer" },
    body: { role: "editor", displayName: "Viewer Updated", reason: "Audit update" },
  },
  "PUT /api/admin/users/{userId}/locations": {
    params: { userId: "user-viewer" },
    body: { locationIds: ["catskills", "nashville"], reason: "Audit grants" },
  },
  "GET /api/admin/users/audit": {},

  // system administration (nested router, requires system_admin)
  "GET /api/admin/system-users": {},
  "POST /api/admin/system-users": {
    body: {
      email: "support2@example.com",
      externalSubject: "sub-support-2",
      displayName: "Support Two",
      roleId: "system_support",
      status: "active",
    },
  },
  "PATCH /api/admin/system-users/{id}": {
    params: { id: "sys-support" },
    body: { displayName: "Support Agent Updated" },
  },
  "PUT /api/admin/system-users/{id}/access": {
    params: { id: "sys-support" },
    body: {
      assignments: [
        { tenantId: "urban-cowboy", accessMode: "delegated", permissionIds: ["tenant.read", "tenant.write"] },
      ],
    },
  },
  "GET /api/admin/system-users/audit": {},
  "GET /api/admin/system-roles": {},
  "GET /api/admin/system-permissions": {},
  "GET /api/admin/system-tenants": {},

  // outlets, events, activities
  "GET /api/admin/outlet-types": {},
  "GET /api/admin/outlets": {},
  "POST /api/admin/outlets": {
    body: {
      id: "outlet-new",
      locationId: "catskills",
      name: "The New Bar",
      outletName: "The New Bar",
      shortName: "New Bar",
      slug: "the-new-bar",
      outletTypeId: "restaurant",
      status: "published",
      shortDescription: "A new bar",
    },
  },
  "GET /api/admin/outlets/{outletId}": { params: { outletId: "outlet-1" } },
  "POST /api/admin/outlets/{outletId}": {
    params: { outletId: "outlet-1" },
    body: { name: "The Public House Updated", slug: "public-house", locationId: "catskills" },
  },
  "PUT /api/admin/outlets/{outletId}": {
    params: { outletId: "outlet-1" },
    body: { name: "The Public House Updated", slug: "public-house", locationId: "catskills" },
  },
  "PATCH /api/admin/outlets/{outletId}": {
    params: { outletId: "outlet-1" },
    body: { name: "The Public House Updated", slug: "public-house", locationId: "catskills" },
  },
  "DELETE /api/admin/outlets/{outletId}": { params: { outletId: "outlet-1" } },

  "GET /api/admin/activities": {},
  "POST /api/admin/activities": {
    body: { id: "activity-new", name: "Hiking", slug: "hiking", shortDescription: "Mountain trails", active: true },
  },
  "GET /api/admin/activities/{activityId}": { params: { activityId: "activity-1" } },
  "POST /api/admin/activities/{activityId}": {
    params: { activityId: "activity-1" },
    body: { name: "Fly Fishing Updated", slug: "fly-fishing", active: true },
  },
  "PUT /api/admin/activities/{activityId}": {
    params: { activityId: "activity-1" },
    body: { name: "Fly Fishing Updated", slug: "fly-fishing", active: true },
  },
  "PATCH /api/admin/activities/{activityId}": {
    params: { activityId: "activity-1" },
    body: { name: "Fly Fishing Updated", slug: "fly-fishing", active: true },
  },
  "DELETE /api/admin/activities/{activityId}": { params: { activityId: "activity-1" } },
  "POST /api/admin/activities/{activityId}/locations/{locationId}": {
    params: { activityId: "activity-1", locationId: "catskills" },
    body: { enabled: true, overrides: { season: "April-October" } },
  },
  "PUT /api/admin/activities/{activityId}/locations/{locationId}": {
    params: { activityId: "activity-1", locationId: "catskills" },
    body: { enabled: true, overrides: { season: "April-October" } },
  },

  "GET /api/admin/events": {},
  "POST /api/admin/events": {
    body: {
      id: "event-new",
      locationId: "catskills",
      title: "Firepit Social",
      slug: "firepit-social",
      shortDescription: "S'mores by the fire",
      venueType: "custom",
      venueName: "Main Firepit",
      timeZone: "America/New_York",
      startsAt: "2027-03-01T19:00:00",
      endsAt: "2027-03-01T21:00:00",
      recurrenceType: "one_time",
      status: "published",
    },
  },
  "GET /api/admin/events/{eventId}": { params: { eventId: "event-1" } },
  "POST /api/admin/events/{eventId}": {
    params: { eventId: "event-1" },
    body: {
      locationId: "catskills",
      title: "Lobby Acoustic Updated",
      slug: "lobby-acoustic",
      venueType: "custom",
      venueName: "Main Firepit",
      timeZone: "America/New_York",
      startsAt: "2027-02-06T19:00:00",
      endsAt: "2027-02-06T21:00:00",
      recurrenceType: "one_time",
      status: "published",
    },
  },
  "PUT /api/admin/events/{eventId}": {
    params: { eventId: "event-1" },
    body: {
      locationId: "catskills",
      title: "Lobby Acoustic Updated",
      slug: "lobby-acoustic",
      venueType: "custom",
      venueName: "Main Firepit",
      timeZone: "America/New_York",
      startsAt: "2027-02-06T19:00:00",
      endsAt: "2027-02-06T21:00:00",
      recurrenceType: "one_time",
      status: "published",
    },
  },
  "PATCH /api/admin/events/{eventId}": {
    params: { eventId: "event-1" },
    body: {
      locationId: "catskills",
      title: "Lobby Acoustic Updated",
      slug: "lobby-acoustic",
      venueType: "custom",
      venueName: "Main Firepit",
      timeZone: "America/New_York",
      startsAt: "2027-02-06T19:00:00",
      endsAt: "2027-02-06T21:00:00",
      recurrenceType: "one_time",
      status: "published",
    },
  },
  "DELETE /api/admin/events/{eventId}": { params: { eventId: "event-1" } },

  // amenities & icons
  "GET /api/admin/amenities": {},
  "GET /api/admin/amenities-features": {},
  "POST /api/admin/amenities-features": {
    body: { name: "Pool", slug: "pool", typeId: "feature", categoryId: "rooms", isGlobal: true, locationIds: [] },
  },
  "PATCH /api/admin/amenities-features/{featureId}/icon": {
    params: { featureId: "feature-1" },
    body: { iconId: "22222222-2222-4222-8222-222222222222" },
  },
  "PATCH /api/admin/amenities-features/{featureId}/scope": {
    params: { featureId: "feature-1" },
    body: { isGlobal: false, locationIds: ["catskills", "nashville"] },
  },
  "GET /api/admin/icons": {},
  "POST /api/admin/icons": {
    body: {
      name: "New Icon",
      slug: "new-icon",
      category: "other",
      svgContent: SVG,
      isGlobal: true,
      locationIds: [],
      confirmUnique: true,
    },
  },
  "POST /api/admin/icons/check": {
    body: { name: "Preview Icon", slug: "preview-icon", category: "other", svgContent: SVG },
  },
  "PATCH /api/admin/icons/{iconId}/scope": {
    params: { iconId: "11111111-1111-4111-8111-111111111111" },
    body: { isGlobal: false, locationIds: ["catskills"] },
  },
  "PATCH /api/admin/icons/{iconId}/status": {
    params: { iconId: "22222222-2222-4222-8222-222222222222" },
    body: { status: "archived" },
  },
  "PUT /api/admin/icons/{iconId}/svg": {
    params: { iconId: "11111111-1111-4111-8111-111111111111" },
    body: { svgContent: SVG_REPLACEMENT, expectedHash: "1".repeat(64) },
  },
  "GET /api/icons/{iconId}.svg": {
    params: { iconId: "11111111-1111-4111-8111-111111111111" },
    query: { location: "catskills" },
  },
  "HEAD /api/icons/{iconId}.svg": {
    params: { iconId: "11111111-1111-4111-8111-111111111111" },
    query: { location: "catskills" },
  },

  // wordsmith
  "GET /api/admin/app-copy": { query: { location: "catskills" } },
  "PUT /api/admin/app-copy/{copyKey}": {
    params: { copyKey: "policy_language.refundable_language" },
    body: { scope: "tenant", text: "Audited refund policy text" },
  },
  "PATCH /api/admin/app-copy/{copyKey}": {
    params: { copyKey: "policy_language.refundable_language" },
    body: { scope: "tenant", text: "Audited refund policy text" },
  },
  "GET /api/content/app-copy": { query: { location: "catskills" } },

  // engine options / app settings
  "GET /api/admin/app-settings": {},
  "POST /api/admin/app-settings": {
    body: {
      settingKey: "ui.custom.created",
      groupName: "General",
      portalName: "Created Setting",
      description: "Audit setting",
      valueType: "boolean",
      defaultValue: false,
      value: true,
      enabled: true,
      isGlobal: true,
      targetTable: null,
      targetId: null,
      locationIds: [],
    },
  },
  "PATCH /api/admin/app-settings/{settingKey}": {
    params: { settingKey: "setting-custom-1" },
    body: {
      settingKey: "ui.custom.banner",
      groupName: "General",
      portalName: "Banner Updated",
      description: "Audit setting",
      valueType: "boolean",
      defaultValue: false,
      value: true,
      enabled: true,
      isGlobal: true,
      targetTable: null,
      targetId: null,
      locationIds: [],
    },
  },
  "GET /api/admin/engine-options": {},
  "PATCH /api/admin/engine-options": {
    body: { settingKey: "booking.production_layout", value: "photo" },
  },
  "GET /api/engine-options/flags": {},

  // policies
  "GET /api/admin/policies": {},
  "POST /api/admin/policies": {
    body: { typeId: "property", name: "Audit Policy New", slug: "audit_policy_new", availabilityScope: "location", active: true },
  },
  "GET /api/admin/policies/{policyId}": { params: { policyId: "policy-1" } },
  "PUT /api/admin/policies/{policyId}": {
    params: { policyId: "policy-1" },
    body: { name: "Standard Policy Updated", shortDescription: "Updated" },
  },
  "PATCH /api/admin/policies/{policyId}": {
    params: { policyId: "policy-1" },
    body: { name: "Standard Policy Updated", shortDescription: "Updated" },
  },
  "DELETE /api/admin/policies/{policyId}": { params: { policyId: "policy-delete" } },
  "GET /api/admin/policies/lookups": {},
  "GET /api/admin/policies/{policyId}/assignments": { params: { policyId: "policy-1" } },
  "POST /api/admin/policies/{policyId}/assignments": {
    params: { policyId: "policy-1" },
    body: { targetType: "property", targetId: "nashville" },
  },
  "PATCH /api/admin/policies/{policyId}/assignments/{assignmentId}": {
    params: { policyId: "policy-1", assignmentId: "assignment-1" },
    body: { enabled: false },
  },
  "DELETE /api/admin/policies/{policyId}/assignments/{assignmentId}": {
    params: { policyId: "policy-1", assignmentId: "assignment-1" },
  },
  "PUT /api/admin/policies/{policyId}/availability": {
    params: { policyId: "policy-1" },
    body: { availabilityScope: "location", locationIds: ["catskills"] },
  },
  "GET /api/admin/policy-targets/{targetType}/{targetId}/assignments": {
    params: { targetType: "property", targetId: "catskills" },
  },
  "PUT /api/admin/policy-targets/{targetType}/{targetId}/assignments": {
    params: { targetType: "property", targetId: "catskills" },
    body: { items: [{ policyId: "policy-1", enabled: true, displayOrder: 0, overridePriority: 0 }] },
  },

  // property editor / scope
  "GET /api/admin/property-editor/locations/{entityId}": { params: { entityId: "catskills" } },
  "GET /api/admin/property-editor/buildings/{entityId}": { params: { entityId: "building-main" } },
  "POST /api/admin/property-editor/locations/{locationId}/publish": {
    params: { locationId: "catskills" },
    body: { parentItemId: "content-location", featureItemIds: ["content-feature"] },
  },

  // rates & rate cards
  "GET /api/admin/rates": {},
  "POST /api/admin/rates": {
    body: { id: "rate-new", name: "New Rate", rateProductId: "mews-rate-new", status: "published", locationId: "catskills" },
  },
  "GET /api/admin/rates/{rateId}": { params: { rateId: "rate-flex" } },
  "PUT /api/admin/rates/{rateId}": { params: { rateId: "rate-flex" }, body: { name: "Flexible Rate Updated" } },
  "PATCH /api/admin/rates/{rateId}": { params: { rateId: "rate-flex" }, body: { name: "Flexible Rate Updated" } },
  "DELETE /api/admin/rates/{rateId}": { params: { rateId: "rate-flex" } },
  "GET /api/admin/rates/{rateId}/geo-targeting": { params: { rateId: "rate-flex" } },
  "PUT /api/admin/rates/{rateId}/geo-targeting": {
    params: { rateId: "rate-flex" },
    body: { mode: "international_selected", regionIds: ["united_states"] },
  },
  "GET /api/admin/rate-cards": {},
  "GET /api/admin/rate-cards/lookups": {},
  "GET /api/admin/rate-cards/{rateId}": { params: { rateId: "rate-flex" } },
  "POST /api/admin/rate-cards/{rateId}": {
    params: { rateId: "rate-flex" },
    body: { themeId: "theme-1", desktopOverlayPositionCode: "high", mobileOverlayPositionCode: "normal" },
  },
  "PUT /api/admin/rate-cards/{rateId}": {
    params: { rateId: "rate-flex" },
    body: { themeId: "theme-1", desktopOverlayPositionCode: "high", mobileOverlayPositionCode: "normal" },
  },
  "PATCH /api/admin/rate-cards/{rateId}": {
    params: { rateId: "rate-flex" },
    body: { themeId: "theme-1", desktopOverlayPositionCode: "high", mobileOverlayPositionCode: "normal" },
  },
  "DELETE /api/admin/rate-cards/{rateId}": { params: { rateId: "rate-flex" } },
  "GET /api/admin/rate-cards/artwork/{file}": { params: { file: "sample.jpg" } },
  "HEAD /api/admin/rate-cards/artwork/{file}": { params: { file: "sample.jpg" } },
  "POST /api/admin/rate-cards/artwork/{file}": {
    params: { file: "rate-flex" },
    query: { variant: "full" },
    body: JPEG_BYTES,
    contentType: "image/jpeg",
  },
  "POST /api/admin/rate-cards/artwork/upload": {
    query: { rateId: "rate-flex", variant: "full" },
    body: JPEG_BYTES,
    contentType: "image/jpeg",
  },
  "GET /assets/rate-cards/{rateCardId}": { params: { rateCardId: "sample.jpg" } },
  "HEAD /assets/rate-cards/{rateCardId}": { params: { rateCardId: "sample.jpg" } },

  // themes & typography
  "GET /api/admin/themes": {},
  "POST /api/admin/themes": { body: { code: "theme-new", name: "New Theme", button_color_code: "primary", text_color_code: "primary", accent_color_code: "secondary", card_fill_color_code: "secondary", font_pair_code: "body-pair", button_style_code: "filled", border_style_code: "none" } },
  "PUT /api/admin/themes/{themeId}": { params: { themeId: "theme-1" }, body: { name: "Audit Theme Updated" } },
  "PATCH /api/admin/themes/{themeId}": { params: { themeId: "theme-1" }, body: { name: "Audit Theme Updated" } },
  "DELETE /api/admin/themes/{themeId}": { params: { themeId: "theme-delete" } },
  "GET /api/admin/themes/colors": {},
  "POST /api/admin/themes/colors": { body: { code: "accent", name: "Accent", hex_value: "#ABCDEF", active: 1, sort_order: 3 } },
  "PUT /api/admin/themes/colors/{code}": { params: { code: "primary" }, body: { name: "Primary Updated", hex_value: "#223344" } },
  "PATCH /api/admin/themes/colors/{code}": { params: { code: "primary" }, body: { name: "Primary Updated", hex_value: "#223344" } },
  "GET /api/admin/themes/fonts": {},
  "POST /api/admin/themes/fonts": { body: { code: "new-font", name: "New Font", css_family: "Arial, sans-serif", fallback_font_code: "arial", source_uri: "https://fonts.audit.test/new.woff2" } },
  "GET /api/admin/themes/fonts/file": { query: { path: "fonts/urban-cowboy/sample.woff2" } },
  "POST /api/admin/themes/fonts/upload": {
    body: { filename: "audit.woff2", data: Buffer.from([0x77, 0x4f, 0x46, 0x32, 0x00, 0x01, 0x00, 0x00]).toString("base64") },
  },
  "GET /api/admin/themes/font-pairs": {},
  "POST /api/admin/themes/font-pairs": { body: { code: "new-pair", name: "New Pair", primary_font_code: "body-font", secondary_font_code: "body-font" } },
  "GET /api/admin/themes/lookups": {},

  // social feed
  "GET /api/admin/instagram-posts": {},
  "POST /api/admin/instagram-posts": {
    body: {
      locationId: "catskills",
      name: "New Post",
      slug: "new-post",
      mediaType: "post",
      instagramUrl: "https://instagram.com/p/newpost",
      shortcode: "newpost",
      instagramUsername: "urbancowboy",
      sortOrder: 2,
    },
  },
  "GET /api/admin/instagram-posts/{postId}": { params: { postId: "post-1" } },
  "POST /api/admin/instagram-posts/{postId}": {
    params: { postId: "post-1" },
    body: { locationId: "catskills", name: "Snow Day Updated", slug: "snow-day", mediaType: "post", instagramUrl: "https://instagram.com/p/abc123", shortcode: "abc123", instagramUsername: "urbancowboy", sortOrder: 1 },
  },
  "PUT /api/admin/instagram-posts/{postId}": {
    params: { postId: "post-1" },
    body: { locationId: "catskills", name: "Snow Day Updated", slug: "snow-day", mediaType: "post", instagramUrl: "https://instagram.com/p/abc123", shortcode: "abc123", instagramUsername: "urbancowboy", sortOrder: 1 },
  },
  "PATCH /api/admin/instagram-posts/{postId}": {
    params: { postId: "post-1" },
    body: { locationId: "catskills", name: "Snow Day Updated", slug: "snow-day", mediaType: "post", instagramUrl: "https://instagram.com/p/abc123", shortcode: "abc123", instagramUsername: "urbancowboy", sortOrder: 1 },
  },
  "DELETE /api/admin/instagram-posts/{postId}": { params: { postId: "post-1" } },
  "POST /api/admin/instagram-posts/{postId}/status": { params: { postId: "post-1" }, body: { status: "published" } },
  "GET /api/content/instagram-posts": { jwt: null, query: { location: "catskills" } },

  // media
  "GET /api/admin/media": {},
  "POST /api/admin/media": {
    body: {
      mediaId: "media-new",
      locationId: "catskills",
      kind: "image",
      originalFilename: "new.jpg",
      width: 800,
      height: 600,
      file: { sourceUrl: "https://images.audit.test/new.jpg", sourceAssetId: "sq-new", mimeType: "image/jpeg", byteSize: 1234 },
    },
  },
  "GET /api/admin/media/{mediaId}": { params: { mediaId: "media-1" } },
  "POST /api/admin/media/{mediaId}/replace": {
    params: { mediaId: "media-1" },
    body: { file: { sourceUrl: "https://images.audit.test/lodge-v2.jpg", sourceAssetId: "sq-2", mimeType: "image/jpeg", byteSize: 2345 } },
  },
  "POST /api/admin/media/{mediaId}/placements": {
    params: { mediaId: "media-1" },
    body: { targetTable: "locations", targetId: "catskills", placementType: "hero", displayOrder: 0 },
  },
  "POST /api/admin/media/{mediaId}/retire": { params: { mediaId: "media-1" }, body: { note: "Audit retire" } },
  "POST /api/admin/media/{mediaId}/aliases": {
    params: { mediaId: "media-1" },
    body: { aliasType: "webflow_file_id", aliasValue: "wf-1" },
  },
  "POST /api/admin/media/upload": {
    body: (() => {
      const form = new FormData();
      form.append("roomTypeId", "room-alpine");
      form.append("file", new Blob([JPEG_BYTES], { type: "image/jpeg" }), "audit.jpg");
      return form;
    })(),
  },

  // booking recovery
  "GET /api/recovery": {},
  "GET /api/admin/recovery/campaigns": {},
  "POST /api/admin/recovery/campaigns": {
    body: { id: "campaign-new", templateKey: "recovery-email-1", purpose: "booking_recovery", status: "active" },
  },
  "GET /api/admin/recovery/campaigns/{campaignId}": { params: { campaignId: "campaign-1" } },
  "PUT /api/admin/recovery/campaigns/{campaignId}": {
    params: { campaignId: "campaign-1" },
    body: { templateKey: "recovery-email-1", purpose: "booking_recovery", status: "paused" },
  },
  "PATCH /api/admin/recovery/campaigns/{campaignId}": {
    params: { campaignId: "campaign-1" },
    body: { templateKey: "recovery-email-1", purpose: "booking_recovery", status: "paused" },
  },
  "DELETE /api/admin/recovery/campaigns/{campaignId}": { params: { campaignId: "campaign-1" } },
  "GET /api/admin/recovery/carts": {},
  "POST /api/admin/recovery/carts": {
    body: { id: "cart-new", locationId: "catskills", sessionId: "session-1", status: "abandoned" },
  },
  "GET /api/admin/recovery/carts/{cartId}": { params: { cartId: "cart-1" } },
  "PUT /api/admin/recovery/carts/{cartId}": {
    params: { cartId: "cart-1" },
    body: { locationId: "catskills", sessionId: "session-1", status: "abandoned", rooms: [{ position: 1, mewsRoomCategoryId: "mews-cat-alpine", adults: 2, children: 0 }] },
  },
  "PATCH /api/admin/recovery/carts/{cartId}": {
    params: { cartId: "cart-1" },
    body: { locationId: "catskills", sessionId: "session-1", status: "abandoned", rooms: [{ position: 1, mewsRoomCategoryId: "mews-cat-alpine", adults: 2, children: 0 }] },
  },
  "DELETE /api/admin/recovery/carts/{cartId}": { params: { cartId: "cart-1" } },
  "POST /api/admin/recovery/carts/{cartId}/reservation-link": {
    params: { cartId: "cart-1" },
    body: { reservationGroupId: "reservation-group-1" },
  },
  "PUT /api/admin/recovery/carts/{cartId}/reservation-link": {
    params: { cartId: "cart-1" },
    body: { reservationGroupId: "reservation-group-1" },
  },
  "POST /api/admin/recovery/carts/{cartId}/revalidate": { params: { cartId: "cart-1" }, body: {} },
  "POST /api/admin/recovery/carts/{cartId}/tokens": { params: { cartId: "cart-1" }, body: { revokeExisting: false } },
  "DELETE /api/admin/recovery/carts/{cartId}/tokens/{tokenId}": { params: { cartId: "cart-1", tokenId: "token-1" } },
  "POST /api/admin/recovery/contacts": {
    body: {
      sessionId: "session-1",
      locationId: "catskills",
      email: "guest@example.com",
      consent: { purpose: "booking_recovery", decision: "granted", noticeVersion: "v1" },
    },
  },
  "POST /api/admin/recovery/consent": {
    body: { contactId: "contact-1", sessionId: "session-1", purpose: "booking_recovery", decision: "granted", noticeVersion: "v1", source: "admin" },
  },
  "GET /api/admin/recovery/deliveries": {},
  "POST /api/admin/recovery/deliveries": {
    body: { contactId: "contact-1", campaignId: "campaign-1", cartId: "cart-1", idempotencyKey: "idem-2" },
  },
  "POST /api/admin/recovery/deliveries/{deliveryId}/dispatch": {
    params: { deliveryId: "delivery-1" },
    body: {},
  },
  "POST /api/admin/recovery/redeem": { body: { token: "audit-recovery-token-value-123456" } },

  // rooms
  "GET /api/admin/room-lookups": {},
  "GET /api/admin/rooms": {},
  "GET /api/admin/rooms/{roomId}": { params: { roomId: "room-alpine" } },
  "PATCH /api/admin/rooms/{roomId}": {
    params: { roomId: "room-alpine" },
    body: { name: "Alpine Suite Updated", short_description: "Updated description" },
  },
  "GET /api/admin/rooms/{roomId}/amenities": { params: { roomId: "room-alpine" } },
  "PUT /api/admin/rooms/{roomId}/amenities": {
    params: { roomId: "room-alpine" },
    body: { items: [{ amenityId: "feature-1", displayOrder: 2, excluded: true }] },
  },
  "PUT /api/admin/rooms/{roomId}/policies": {
    params: { roomId: "room-alpine" },
    body: { items: [{ policyId: "policy-room", enabled: true }] },
  },
  "POST /api/admin/rooms/{roomId}/reviews": {
    params: { roomId: "room-alpine" },
    body: { review: "Lovely stay", review_source: "review-source-1", reviewer_name_or_handle: "Guest", status: "published" },
  },
  "PATCH /api/admin/rooms/{roomId}/reviews/{reviewId}": {
    params: { roomId: "room-alpine", reviewId: "review-1" },
    body: { review: "Updated review" },
  },
  "DELETE /api/admin/rooms/{roomId}/reviews/{reviewId}": {
    params: { roomId: "room-alpine", reviewId: "review-1" },
  },
  "POST /api/admin/rooms/{roomId}/physical-rooms": {
    params: { roomId: "room-alpine" },
    body: { id: "physical-new", name: "Alpine Suite 102", inventory_kind: "physical-room" },
  },
  "DELETE /api/admin/rooms/{roomId}/physical-rooms/{unitId}": {
    params: { roomId: "room-alpine", unitId: "physical-1" },
  },
  "POST /api/admin/rooms/{roomId}/components": {
    params: { roomId: "room-alpine" },
    body: { parent_room_id: "component-parent", component_room_id: "component-child2" },
  },
  "DELETE /api/admin/rooms/{roomId}/components/{parentId}/{compId}": {
    params: { roomId: "room-alpine", parentId: "component-parent", compId: "component-child" },
  },
  "PUT /api/admin/rooms/{roomId}/photos": {
    params: { roomId: "room-alpine" },
    body: { items: [{ mediaAssetId: "media-1", displayOrder: 0 }] },
  },
  "GET /api/admin/rooms/{roomId}/photos": { params: { roomId: "room-alpine" } },
  "PATCH /api/admin/rooms/{roomId}/hotspots/{mappingId}": {
    params: { roomId: "room-alpine", mappingId: "mapping-1" },
    body: { sourceX: 0.6, sourceY: 0.5, expectedRevisionId: "mapping-revision-1" },
  },
  "DELETE /api/admin/rooms/{roomId}/hotspots/{mappingId}": {
    params: { roomId: "room-alpine", mappingId: "mapping-1" },
    body: { expectedRevisionId: "mapping-revision-1" },
  },
  "GET /api/admin/rooms/{roomId}/hotspots": { params: { roomId: "room-alpine" } },
  "POST /api/admin/rooms/{roomId}/hotspots": {
    params: { roomId: "room-alpine" },
    body: {
      mediaAssetId: "media-1",
      placementId: "placement-1",
      amenityId: "feature-1",
      sourceX: 0.6,
      sourceY: 0.5,
      sourceVersionId: "media-version-1",
      displayOrder: 1,
    },
  },
  "POST /api/admin/rooms/{roomId}/hotspots/apply": {
    params: { roomId: "room-alpine" },
    body: { mediaAssetId: "media-1", placementId: "placement-1", fromVersionId: "media-version-1", toVersionId: "media-version-2", urlOnly: true },
  },
  "POST /api/admin/rooms/{roomId}/hotspots/plan": {
    params: { roomId: "room-alpine" },
    body: { mediaAssetId: "media-1", placementId: "placement-1", fromVersionId: "media-version-1", toVersionId: "media-version-2", urlOnly: true },
  },
  "POST /api/admin/rooms/{roomId}/hotspots/publish": {
    params: { roomId: "room-alpine" },
    body: { mediaAssetId: "media-1", placementId: "placement-1" },
  },
  "POST /api/admin/rooms/{roomId}/hotspots/rollback": {
    params: { roomId: "room-alpine" },
    body: { mediaAssetId: "media-1", placementId: "placement-1", toVersionId: "media-version-1" },
  },
  "PUT /api/admin/rooms/{roomId}/matching": {
    params: { roomId: "room-alpine" },
    body: { profile: { dog_policy: "allowed", age_policy: "none", profile_key: "match-room-alpine" }, party_scores: {}, interest_scores: {}, features: {} },
  },
  "POST /api/admin/rooms/{roomId}/mews-category": {
    params: { roomId: "room-alpine" },
    body: { mewsRoomCategoryId: "mews-cat-alpine-v2" },
  },
  "POST /api/admin/rooms/{roomId}/publish": { params: { roomId: "room-alpine" }, body: { status: "published" } },

  // analytics
  "GET /api/analytics/summary": {},

  // guest content
  "GET /api/content/add-ons": { jwt: null, query: { location: "catskills" } },
  "GET /api/content/buildings": { jwt: null },
  "GET /api/content/locations": { jwt: null },
  "GET /api/content/items": { jwt: null, query: { location: "catskills" } },
  "GET /api/content/events": { query: { location: "catskills" } },
  "GET /api/content/events/occurrences": { query: { from: "2027-02-01", to: "2027-02-28", location: "catskills" } },
  "POST /api/content/events/preview": {
    body: {
      fields: { id: "event-preview", name: "Preview Event", "recurring-start": "2027-02-05T19:00:00", "recurring-type": "one-time" },
      from: "2027-02-01",
      to: "2027-02-28",
    },
  },
  "GET /api/content/events/venues": {},
  "GET /api/content/offers": { query: { location: "catskills" } },
  "GET /api/content/parity": { query: { collection: "locations" } },
  "GET /api/content/policy-language": { jwt: null },
  "GET /api/content/rate-cards": { jwt: null },
  "GET /api/content/room-type-reviews": { jwt: null },
  "GET /api/content/site-settings": { jwt: null },
  "GET /api/content/upgrades": { query: { location: "catskills" } },
  "GET /api/d1/add-ons": { query: { location: "catskills" } },

  // content editor
  "GET /api/content/editor/items": {},
  "POST /api/content/editor/items": {
    body: { kind: "policy", slug: "audit-editor-item", locationId: "catskills", payload: { title: "Audit Copy" }, entityLink: { policyDefinitionId: "policy-1" } },
  },
  "GET /api/content/editor/items/{itemId}": { params: { itemId: "content-1" } },
  "PATCH /api/content/editor/items/{itemId}": {
    params: { itemId: "content-1" },
    body: { payload: { title: "Policy One Updated" }, expectedRevisionId: "revision-1" },
  },
  "PATCH /api/content/editor/items/{itemId}/archive": { params: { itemId: "content-1" }, body: {} },
  "DELETE /api/content/editor/items/{itemId}/discard": { params: { itemId: "content-1" } },
  "PATCH /api/content/editor/items/{itemId}/metadata": {
    params: { itemId: "content-1" },
    body: { groupName: "Policies", portalName: "Policy One Updated" },
  },
  "POST /api/content/editor/items/{itemId}/publish": { params: { itemId: "content-1" }, body: {} },
  "POST /api/content/editor/items/{itemId}/rollback": { params: { itemId: "content-1" }, body: { revisionId: "revision-1" } },

  // published snapshots
  "POST /api/content/snapshots": { body: { collection: "locations" } },
  "GET /api/content/snapshots/{collection}": { params: { collection: "locations" }, jwt: null },
  "POST /api/content/snapshots/rollback": { body: { collection: "locations" } },

  // studio / theme.css / custom themes
  "GET /api/studio/config": { jwt: null },
  "GET /api/theme.css": { jwt: null },
  "GET /api/themes": {},
  "POST /api/themes": { body: { tenantId: "urban-cowboy", name: "Urban Cowboy Custom", themeKey: "custom" } },
  "GET /api/themes/{id}": { params: { id: "theme_default" } },
  "PATCH /api/themes/{id}": { params: { id: "theme_default" }, body: { name: "Standard Theme Updated" } },
  "PUT /api/themes/{id}/draft": {
    params: { id: "theme_default" },
    body: fullThemePayload(),
  },
  "DELETE /api/themes/{id}/draft": { params: { id: "theme_default" } },
  "POST /api/themes/{id}/publish": { params: { id: "theme_default" }, body: {} },
  "POST /api/themes/{id}/revalidate": { params: { id: "theme_default" }, body: {} },
  "GET /api/themes/{id}/revisions": { params: { id: "theme_default" } },
  "POST /api/themes/{id}/rollback": { params: { id: "theme_default" }, body: { version: 1 } },

  // Mews proxy
  "GET /api/mews/hotel": { jwt: null },
  "POST /api/mews/hotel": { jwt: null, body: {} },
  "POST /api/mews/availability": {
    jwt: null,
    body: { startUtc: "2027-01-10T00:00:00Z", endUtc: "2027-01-12T00:00:00Z", adults: 2, children: 0, properties: ["hotel"] },
  },
  "POST /api/mews/calendar": {
    jwt: null,
    body: { startDate: "2027-01-10", endDate: "2027-01-12", property: "hotel", currencyCode: "USD" },
  },
  "POST /api/mews/pricing": {
    jwt: null,
    body: { startUtc: "2027-01-10T15:00:00Z", endUtc: "2027-01-12T10:00:00Z", roomCategoryId: "mews-cat-alpine", adults: 2, children: 0 },
  },
  "POST /api/mews/reservation-price": {
    jwt: null,
    body: { startUtc: "2027-01-10T15:00:00Z", endUtc: "2027-01-12T10:00:00Z", roomCategoryId: "mews-cat-alpine", rateId: "mews-rate-flex", adults: 2, children: 0, property: "hotel" },
  },
  "POST /api/mews/reservation": {
    jwt: null,
    body: {
      customer: { email: "guest@example.com", firstName: "Guest", lastName: "User" },
      property: "hotel",
      returnUrl: "https://book.urbancowboy.revrebel.io/confirmation",
      reservations: [{ roomCategoryId: "mews-cat-alpine", rateId: "mews-rate-flex", startUtc: "2027-01-10T15:00:00Z", endUtc: "2027-01-12T10:00:00Z", adults: 2, children: 0 }],
    },
  },
  "POST /api/mews/reservation-status": { jwt: null, body: { reservationGroupId: "reservation-group-1" } },
  "POST /api/mews/payment-link": { jwt: null, body: { reservationGroupId: "reservation-group-1", returnUrl: "https://book.urbancowboy.revrebel.io/confirmation" } },
  "POST /api/mews/voucher": { jwt: null, body: { voucherCode: "PROMO" } },
  "POST /api/mews/track": { jwt: null, body: { cartId: "cart-1", status: "etape" } },
  "GET /api/mews/geo": { jwt: null },
  "GET /api/mews/products-debug": { jwt: null },
  "GET /api/mews/content": { jwt: null, query: { location: "catskills" } },
};

/** Operations whose representative request is a create/replace returning 201. */
export const EXPECTED_CREATED = new Set([
  "POST /api/admin/activities",
  "POST /api/admin/amenities-features",
  "POST /api/admin/app-settings",
  "POST /api/admin/events",
  "POST /api/admin/icons",
  "POST /api/admin/instagram-posts",
  "POST /api/admin/media",
  "POST /api/admin/outlets",
  "POST /api/admin/policies/{policyId}/assignments",
  "POST /api/admin/rates",
  "POST /api/admin/recovery/campaigns",
  "POST /api/admin/recovery/carts",
  "POST /api/admin/recovery/carts/{cartId}/reservation-link",
  "PUT /api/admin/recovery/carts/{cartId}/reservation-link",
  "POST /api/admin/recovery/carts/{cartId}/tokens",
  "POST /api/admin/recovery/consent",
  "POST /api/admin/recovery/contacts",
  "POST /api/admin/recovery/deliveries",
  "POST /api/admin/rooms/{roomId}/components",
  "POST /api/admin/rooms/{roomId}/hotspots",
  "POST /api/admin/rooms/{roomId}/physical-rooms",
  "POST /api/admin/rooms/{roomId}/reviews",
  "POST /api/admin/system-users",
  "POST /api/admin/themes",
  "POST /api/admin/themes/colors",
  "POST /api/admin/themes/font-pairs",
  "POST /api/admin/themes/fonts",
  "POST /api/admin/themes/fonts/upload",
  "POST /api/admin/users",
  "POST /api/content/editor/items",
  "POST /api/themes",
]);

/** Explicit fail-closed outcomes that prove the handler ran and refused safely. */
export const EXPECTED_FAILURES = {
  "POST /api/admin/recovery/redeem": {
    status: 409,
    error: "mews_revalidation_failed",
    note: "Cannot currently succeed through the Worker route: no live Mews cart validator is wired, so redemption fails closed with authority=unverified instead of trusting stale D1 state. Live-provider redemption wiring is tracked under COW-217.",
  },
  "POST /api/admin/media/upload": {
    status: 503,
    error: "squarespace_not_configured",
    note: "Credential-less fail-closed probe only: the multipart request reaches uploadAdminMedia and returns 503 without SQUARESPACE_API_KEY. This does not verify a configured upload path; external-provider end-to-end behavior is tracked under COW-217.",
  },
  "POST /api/admin/data-sync/cdn-images": {
    status: 503,
    error: "squarespace_not_configured",
    note: "Credential-less fail-closed probe only: syncCdnImages resolves the tenant's images.storage_provider (squarespace) and rejects missing SQUARESPACE_API_KEY with 503 before any inventory fetch or media write. Configured inventory sync and D1 read-back are covered by tests/cdnImageSync.test.ts; live external-provider behavior remains tracked under COW-217.",
  },
};

export function expectedOutcome(operation) {
  const key = `${operation.method} ${operation.path}`;
  if (EXPECTED_FAILURES[key]) return { status: EXPECTED_FAILURES[key].status, error: EXPECTED_FAILURES[key].error };
  return { status: EXPECTED_CREATED.has(key) ? 201 : 200 };
}

export function requestSummary(spec) {
  const parts = [];
  if (spec.query && Object.keys(spec.query).length) {
    parts.push("query " + Object.entries(spec.query).map(([k, v]) => `${k}=${Array.isArray(v) ? v.join(",") : v}`).join("&"));
  }
  if (spec.body !== undefined) {
    if (spec.body instanceof FormData) {
      const fields = [...spec.body.entries()].map(([k, v]) => `${k}=${typeof v === "string" ? v : v.name ?? "file"}`);
      parts.push("multipart " + fields.join("&"));
    } else if (spec.body instanceof Uint8Array) {
      parts.push(`binary ${spec.body.byteLength} bytes (${spec.contentType ?? "application/octet-stream"})`);
    } else if (typeof spec.body === "string") {
      parts.push("body " + spec.body.slice(0, 80));
    } else {
      const json = JSON.stringify(spec.body);
      parts.push("json " + (json.length > 160 ? json.slice(0, 157) + "..." : json));
    }
  }
  return parts.length ? parts.join("; ") : "—";
}

export function specFor(operation) {
  const { method, path } = operation;
  const key = `${method} ${path}`;
  const override = SPECIFIC[key] ?? {};
  return {
    method,
    path,
    params: { ...PARAMS, ...(override.params ?? {}) },
    query: override.query,
    body: override.body,
    contentType: override.contentType,
    jwt: override.jwt,
    headers: override.headers,
    localPreview: override.localPreview,
    env: override.env,
    ...override,
  };
}

export function missingCatalogueEntries() {
  return [];
}

export { SVG, JPEG_BYTES };
