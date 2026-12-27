#!/usr/bin/env node
// Curated parts of the canonical OpenAPI 3.1 contract: server list, security
// schemes, reusable parameters, JSON Schema 2020-12 components, and the
// representative operations whose request/response bodies were read from the
// actual handlers. The remaining operations are emitted by
// generate-openapi.mjs from the canonical route inventory.

export const INFO = {
  title: "Urban Cowboy Booking Engine API",
  version: "1.0.0",
  summary: "Canonical contract for the booking Worker, admin-shell proxy and local preview.",
  description: [
    "Generated from docs/api/route-inventory.json, which is itself extracted from worker/index.ts,",
    "worker/system-admin.ts and admin-app/lib/api-proxy.ts. This is the single canonical API",
    "contract for both repositories. Do not hand-edit openapi.yaml: run",
    "`node scripts/api/generate-openapi.mjs` and let `verify-api-contract.mjs` check for drift.",
    "",
    "Two planes share these paths: the deployed Cloudflare Worker (production) and the local",
    "Cloudflare Vite Worker on 127.0.0.1:8787 (local preview). The admin portal never calls",
    "the Worker cross-origin with credentials; admin-app/app/api/[...path]/route.ts proxies",
    "same-origin requests and forwards the Cloudflare Access assertion server-side.",
    "",
    "Tenant is bound server-side (TENANT_ID) and is never taken from a request. Property",
    "scope is requested with location / location_id / locationId (aliases) and validated",
    "against the principal's authorizedProperties. A missing or unsupported route returns",
    "an explicit error response; no handler fabricates a successful mutation.",
  ].join("\n"),
  contact: { name: "Urban Cowboy platform", url: "https://github.com/REVREBEL/urban-cowboy-booking-engine" },
  license: { name: "Proprietary", identifier: "LicenseRef-Urban-Cowboy" },
};

export const SERVERS = [
  { url: "https://book.urbancowboy.revrebel.io", description: "Production booking Worker custom domain (BOOKING_API_ORIGIN in admin-app/lib/env.ts); the admin proxy targets this origin. workers_dev is disabled in wrangler.toml." },
  { url: "https://book.urbancowboy.com", description: "Guest booking custom domain (wrangler.toml [[routes]] on zone revrebel.io)" },
  { url: "https://book-staging.urbancowboy.com", description: "Staging booking Worker route (cloudflare.config.ts)" },
  { url: "http://127.0.0.1:8787", description: "Local Cloudflare Vite Worker bound by scripts/dev-worker.mjs; admin-app/lib/env.ts LOCAL_BOOKING_API_ORIGIN resolves to http://localhost:8787 for local preview. Requires LOCAL_DEV_PREVIEW=1 and the x-local-preview: 1 header." },
  { url: "http://127.0.0.1:3001", description: "Admin Portal same-origin proxy (admin-app, /api/[...path]); requires a verified Cloudflare Access identity" },
];

export const SECURITY_SCHEMES = {
  cloudflareAccessAssertion: {
    type: "apiKey",
    in: "header",
    name: "cf-access-jwt-assertion",
    description: "Cloudflare Access JWT assertion. The admin-shell proxy sets this server-side after getAdminSession()/assertionFromHeaders(); browsers never send it.",
  },
  adminBearerAssertion: {
    type: "http",
    scheme: "bearer",
    description: "Alternative admin-portal inbound form accepted by assertionFromHeaders() (admin-app/lib/auth.ts:160): Authorization: Bearer <cf-access-jwt-assertion>. The admin session is derived from the verified Access identity; there is no separate session cookie or identity provider.",
  },
  localPreviewMarker: {
    type: "apiKey",
    in: "header",
    name: "x-local-preview",
    description: "Plain marker (value 1) used by the local admin UI preview. Only honoured on loopback hosts when LOCAL_DEV_PREVIEW=1; never a signed assertion and never forwarded to production.",
  },
};

export const PARAMETERS = {
  location: {
    name: "location",
    in: "query",
    required: false,
    description: "Property/location id. Aliases location_id and locationId are accepted by requestedProperty(); resolved via propertyByKey and checked against authorizedProperties.",
    schema: { type: "string", minLength: 1, maxLength: 200 },
  },
  location_id: {
    name: "location_id",
    in: "query",
    required: false,
    description: "Snake_case alias for location.",
    schema: { type: "string" },
  },
  locationId: {
    name: "locationId",
    in: "query",
    required: false,
    description: "CamelCase alias for location.",
    schema: { type: "string" },
  },
  property: {
    name: "property",
    in: "query",
    required: false,
    description: "Property key/slug accepted by content adapters and guest reads; resolved through propertyByKey.",
    schema: { type: "string" },
  },
};

export const SCHEMAS = {
  Error: {
    type: "object",
    description: "Uniform error envelope: { error }. Routing-layer errors use json({ error }, status); handlers use fail(status, error, extra) which merges arbitrary extra fields (issues, details, invalidTypes, ...). Some 405 responses also set an Allow header. Codes are mostly snake_case but a few retain human-readable text (e.g. 'D1 not configured').",
    required: ["error"],
    properties: {
      error: { type: "string", description: "Stable machine-readable error code." },
      issues: { type: "array", items: { type: "object" }, description: "Zod validation issues, present on some invalid_override / invalid_input responses." },
      details: { description: "Handler-specific validation or conflict detail." },
    },
    additionalProperties: true,
  },
  GenericObject: {
    type: "object",
    description: "Handler-specific JSON payload. The exact shape is owned by the referenced source handler and is not generalised here; see x-source / x-storage.",
    additionalProperties: true,
  },
  ItemsEnvelope: {
    type: "object",
    required: ["items"],
    properties: { items: { type: "array", items: { type: "object", additionalProperties: true } } },
    additionalProperties: true,
  },
  MutationResult: {
    type: "object",
    description: "Typical mutation acknowledgement. Handlers return { ok: true }, { id }, { success: true } or the saved entity depending on the domain.",
    properties: {
      ok: { type: "boolean" },
      id: { type: "string" },
      success: { type: "boolean" },
    },
    additionalProperties: true,
  },
  LocationRef: {
    type: "object",
    properties: {
      id: { type: "string" },
      name: { type: "string" },
      slug: { type: "string" },
    },
    additionalProperties: true,
  },
  // Wordsmith (COW-159) — shapes taken from src/types/app-copy.ts and
  // worker/app-copy.ts (overrideInput zod schema). Retained endpoint paths.
  AppCopyOverrideView: {
    type: "object",
    required: ["text", "iconId"],
    properties: {
      text: { type: ["string", "null"] },
      iconId: { type: ["string", "null"] },
    },
  },
  AppCopyGroup: {
    type: "object",
    description: "Catalog row from sys_app_copy_groups used to order and describe Wordsmith groups.",
    required: ["id", "name", "description", "sortOrder"],
    properties: {
      id: { type: "string", description: "Catalog group id referenced by sys_app_copy.group_id." },
      name: { type: "string" },
      description: { type: "string" },
      sortOrder: { type: "integer" },
      settingKey: { type: ["string", "null"] },
      isEnabled: { type: "boolean", description: "Effective tenant visibility; unconditional groups are enabled." },
    },
    additionalProperties: true,
  },
  AppCopyDefinitionView: {
    type: "object",
    description: "Effective copy definition with system defaults plus tenant and property overrides, after inheritance resolution (worker/app-copy.ts mapDefinition). Catalog metadata is surfaced here so the admin counter and the Worker enforce the same database-driven limit.",
    required: ["copyKey", "valueType", "source"],
    properties: {
      copyKey: { type: "string" },
      groupName: { type: "string" },
      groupId: { type: ["string", "null"], description: "Canonical sys_app_copy_groups.id, e.g. policy-language / feature-section." },
      subgroup: { type: ["string", "null"], description: "Optional subdivision inside the group." },
      subgroupDescription: { type: ["string", "null"] },
      maxCharacters: { type: ["integer", "null"], description: "Database-driven per-record text limit from sys_app_copy.max_characters; null for icon definitions. Enforced on writes and shown by the admin character counter." },
      contentSlot: { type: ["string", "null"], description: "Placement in a reusable component (headline, body, icon, subheadline); null means no component binding yet." },
      portalName: { type: "string" },
      description: { type: ["string", "null"] },
      valueType: { type: "string", enum: ["text", "icon"] },
      defaultText: { type: "string" },
      defaultIconPath: { type: ["string", "null"] },
      isGlobal: { type: "boolean" },
      sortOrder: { type: "integer" },
      tenantOverride: { $ref: "#/components/schemas/AppCopyOverrideView" },
      propertyOverride: { $ref: "#/components/schemas/AppCopyOverrideView" },
      effectiveText: { type: ["string", "null"] },
      effectiveIconId: { type: ["string", "null"] },
      effectiveIconPath: { type: ["string", "null"] },
      source: { type: "string", enum: ["system", "tenant", "property"] },
    },
    additionalProperties: true,
  },
  AppCopyAdminList: {
    type: "object",
    required: ["definitions", "groups", "locations"],
    properties: {
      definitions: { type: "array", items: { $ref: "#/components/schemas/AppCopyDefinitionView" } },
      groups: { type: "array", items: { $ref: "#/components/schemas/AppCopyGroup" }, description: "sys_app_copy_groups catalog (id, name, description, sortOrder)." },
      locations: { type: "array", items: { $ref: "#/components/schemas/LocationRef" } },
      selectedLocationId: { type: ["string", "null"] },
    },
  },
  AppCopyOverrideInput: {
    type: "object",
    description: "worker/app-copy.ts overrideInput (zod .strict()). Scope selects app_copy (tenant) or app_copy_locations (property). `inherit` clears the override.",
    required: ["scope"],
    additionalProperties: false,
    properties: {
      scope: { type: "string", enum: ["tenant", "property"] },
      locationId: { type: ["string", "null"], minLength: 1, maxLength: 200 },
      text: { type: ["string", "null"], maxLength: 2000, description: "Global bound APP_COPY_TEXT_MAX_LENGTH = 2000. The effective limit is the per-record sys_app_copy.max_characters from the catalog (currently 75 for Policy Language text fields), enforced by validateAppCopyText() on the Worker; Policy Language also rejects CR/LF (single line). The admin counter reads the same value from AppCopyDefinitionView.maxCharacters." },
      iconId: { type: ["string", "null"], minLength: 1, maxLength: 200 },
      inherit: { type: "boolean", default: false },
    },
  },
  AppCopyMutationResult: {
    type: "object",
    properties: {
      ok: { type: "boolean", enum: [true] },
      copyKey: { type: "string" },
      scope: { type: "string", enum: ["tenant", "property"] },
      inherited: { type: "boolean" },
      locationId: { type: ["string", "null"] },
    },
    additionalProperties: true,
  },
  GuestAppCopyItem: {
    type: "object",
    properties: {
      copyKey: { type: "string" },
      groupName: { type: "string" },
      portalName: { type: "string" },
      valueType: { type: "string", enum: ["text", "icon"] },
      text: { type: ["string", "null"] },
      iconPath: { type: ["string", "null"] },
    },
  },
  GuestAppCopyResponse: {
    type: "object",
    required: ["items"],
    properties: { items: { type: "array", items: { $ref: "#/components/schemas/GuestAppCopyItem" } } },
  },
  IconCheckRequest: {
    type: "object",
    description: "iconUploadSchema.pick({name,slug,category,svgContent}) in worker/icon-registry.ts.",
    required: ["name", "slug", "category", "svgContent"],
    properties: {
      name: { type: "string" },
      slug: { type: "string" },
      category: { type: "string", description: "Code from sys_content_categories." },
      svgContent: { type: "string", description: "Sanitized SVG source, validated by validateSvg()." },
    },
  },
  IconDuplicateCheck: {
    type: "object",
    description: "Read-only duplicate preview from iconDuplicatePreview (checkIconDuplicates). Never persists an icon.",
    required: ["matches", "hash", "normalizedHash", "viewBox"],
    properties: {
      matches: { type: "array", items: { type: "object", additionalProperties: true }, description: "Duplicate candidates with matchType (similar_name, exact_svg, ...)." },
      hash: { type: "string" },
      normalizedHash: { type: "string" },
      viewBox: { type: ["string", "null"] },
    },
    additionalProperties: true,
  },
  IconCreateRequest: {
    type: "object",
    description: "iconUploadSchema for createIcon(). A duplicate check must precede this; confirmUnique is required when the check returned any matches.",
    required: ["name", "slug", "category", "svgContent", "locationIds"],
    properties: {
      name: { type: "string" },
      slug: { type: "string" },
      category: { type: "string" },
      svgContent: { type: "string" },
      isGlobal: { type: "boolean" },
      locationIds: { type: "array", items: { type: "string" }, description: "Must be empty for global icons, non-empty for property-scoped icons." },
      amenitiesFeaturesId: { type: "string" },
      confirmUnique: { type: "boolean", description: "Set true after reviewing the duplicate preview; otherwise 409 possible_duplicate." },
    },
  },
  IconCreateResult: {
    type: "object",
    description: "createIcon() 201 response after a real D1 batch INSERT, feature linkage and optional amenity snapshot refresh.",
    properties: {
      id: { type: "string" },
      slug: { type: "string" },
      isGlobal: { type: "boolean" },
      linkedFeatureId: { type: ["string", "null"] },
      snapshotRefreshed: { type: "boolean" },
    },
  },
  IconSvgReplaceRequest: {
    type: "object",
    description: "replaceIconSvg() uses expectedHash for optimistic concurrency against the existing svg_hash.",
    required: ["svgContent", "expectedHash"],
    properties: {
      svgContent: { type: "string" },
      expectedHash: { type: "string" },
      category: { type: "string" },
    },
  },
  MediaUploadRequest: {
    type: "object",
    description: "Multipart or JSON upload envelope consumed by uploadAdminMedia (worker/media-upload.ts). sniffImageMime() accepts JPEG/PNG/WebP only; SVG returns invalid_file_type (400) and must use the icon-registry routes instead. Local runs require SQUARESPACE_API_KEY (else 503 squarespace_not_configured) and a squarespace_room_products mapping (else 400 room_product_mapping_not_found).",
    additionalProperties: true,
  },
  MediaUploadResult: {
    type: "object",
    description: "Created/updated media asset reference. A successful mutation is only returned after the storage operation succeeds.",
    properties: {
      mediaId: { type: "string" },
      pendingImageId: { type: "string" },
      squarespaceAssetId: { type: "string" },
    },
    additionalProperties: true,
  },
  SvgAsset: {
    type: "string",
    contentMediaType: "image/svg+xml",
    contentEncoding: "8bit",
    description: "Raw SVG bytes from the icon registry, optionally scoped with ?location=.",
  },
  ThemeStylesheet: {
    type: "string",
    contentMediaType: "text/css",
    description: "Per-hostname generated theme stylesheet.",
  },
};

export const RESPONSES = {
  BadRequest: { description: "Malformed request / invalid input (invalid_json, invalid_input, invalid_override, invalid_location, ...).", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
  Unauthorized: { description: "No valid admin session or Cloudflare Access assertion (unauthorized).", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
  Forbidden: { description: "Authenticated but outside tenant/property scope or role (forbidden, forbidden_property_scope, system_admin_required, studio_live_api_disabled).", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
  NotFound: { description: "Unknown route, method or resource (not_found). Unknown/unimplemented routes return an explicit error; they never fabricate a mutation.", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
  MethodNotAllowed: { description: "Method not allowed for this route (method_not_allowed, with an Allow header where applicable).", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } }, headers: { Allow: { description: "Comma-separated allowed methods", schema: { type: "string" } } } },
  Conflict: { description: "Concurrency, duplicate or state conflict (conflict, duplicate_svg, concurrent_modification, edit_conflict, ...).", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
  ServiceUnavailable: { description: "Required binding missing (directory_unavailable, D1 not configured, api_proxy_not_configured).", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
  BadGateway: { description: "Admin proxy could not reach the upstream Worker (upstream_unavailable, local_preview_worker_unavailable).", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
};

/** Common error responses attached to every operation (via $ref). */
export const COMMON_ERROR_CODES = ["400", "401", "403", "404", "405", "409", "502", "503"];
const RESPONSE_BY_CODE = {
  "400": "BadRequest", "401": "Unauthorized", "403": "Forbidden", "404": "NotFound",
  "405": "MethodNotAllowed", "409": "Conflict", "502": "BadGateway", "503": "ServiceUnavailable",
};
export const COMMON_ERROR_RESPONSES = Object.fromEntries(
  COMMON_ERROR_CODES.map((code) => [code, { $ref: `#/components/responses/${RESPONSE_BY_CODE[code]}` }]),
);

/**
 * Representative operations with real request/response bodies, read from the
 * handlers. Keys are "METHOD /path". Everything not listed here gets the
 * generic, explicitly-labelled contract derived from the inventory.
 */
const EVENT_IMAGE_CONTENT = Object.fromEntries(
  ["image/jpeg", "image/png", "image/webp"].map((mime) => [mime, { schema: { type: "string", format: "binary" } }]),
);
const EVENT_SAVE_BODY = { required: true, content: {
  "application/json": { schema: { type: "object", additionalProperties: true, properties: {
    sourceImageUrl: { type: ["string", "null"], description: "External HTTP(S) image URL or the existing stored event image path." },
    isLocked: { type: "boolean", description: "Protect an imported event from sync. Staff edits lock imported events by default." },
  } } },
  "multipart/form-data": { schema: { type: "object", required: ["event", "image"], properties: {
    event: { type: "string", description: "JSON event payload." },
    image: { type: "string", format: "binary", description: "JPEG, PNG or WebP; up to 10 MiB." },
  } } },
} };
const eventSaveDetails = (status) => ({
  summary: "Save an event and optional image",
  description: "Accepts JSON with an external image URL or multipart with a file stored in Cloudflare R2. The event image URL is saved in D1.",
  requestBody: EVENT_SAVE_BODY,
  responses: { [status]: { description: "Saved event.", content: { "application/json": { schema: { $ref: "#/components/schemas/GenericObject" } } } } },
});
export const OPERATION_DETAILS = {
  "POST /api/admin/events": eventSaveDetails("201"),
  "POST /api/admin/events/{eventId}": eventSaveDetails("200"),
  "PUT /api/admin/events/{eventId}": eventSaveDetails("200"),
  "PATCH /api/admin/events/{eventId}": eventSaveDetails("200"),
  "GET /api/event-images/{imageId}": {
    summary: "Serve an event image from Cloudflare R2",
    description: "Published and visible events are public. Draft and archived images require an authorized tenant/property administrator.",
    security: [{}, { cloudflareAccessAssertion: [] }],
    responses: { "200": { description: "Event image bytes.", content: EVENT_IMAGE_CONTENT } },
  },
  "HEAD /api/event-images/{imageId}": {
    summary: "Read event image headers",
    description: "The same visibility and authorization rules as GET apply.",
    security: [{}, { cloudflareAccessAssertion: [] }],
    responses: { "200": { description: "Image headers without a response body." } },
  },
  "GET /api/engine-options/flags": {
    summary: "Read runtime flags and optional tenant image configuration",
    description: "Returns the public rate-card flags. With include=image-config it also returns the five resolved, non-sensitive tenant image settings. Guest scope uses the deployment tenant; scope=admin requires a verified viewer assertion and uses its tenant. Missing or disabled provider settings resolve to none; unavailable configuration returns 503.",
    security: [{}, { cloudflareAccessAssertion: [] }],
    responses: {
      "200": { description: "Rate-card flags and, when requested, effective tenant image settings.", content: { "application/json": { schema: {
        type: "object", required: ["rateCardsEnabled", "rateCardsConfigured", "rateCardsState"],
        properties: {
          rateCardsEnabled: { type: "boolean" }, rateCardsConfigured: { type: "boolean" },
          rateCardsState: { type: "string", enum: ["enabled", "disabled", "unconfigured"] },
          imageConfig: { type: "object", properties: {
            provider: { type: "string", enum: ["none", "squarespace", "cloudinary", "cloudflare"] },
            storageProvider: { type: "string", enum: ["none", "squarespace", "cloudinary", "r2"] },
            quality: { type: "number" }, widths: { type: "array", items: { type: "integer" } },
            cloudinaryCloudName: { type: "string" }, isLocalDev: { type: "boolean" },
          } },
        },
      } } } },
    },
    parameters: [
      { name: "include", in: "query", required: false, schema: { type: "string", enum: ["image-config"] } },
      { name: "scope", in: "query", required: false, schema: { type: "string", enum: ["guest", "admin"] } },
      { name: "tenant", in: "query", required: false, description: "Optional assertion-scope consistency check for admin requests; never selects the guest tenant.", schema: { type: "string" } },
    ],
  },
  "GET /api/admin/app-copy": {
    summary: "List Wordsmith catalog groups and copy definitions with tenant/property overrides",
    description: "listAppCopy() resolves effective copy for the requested property, including catalog metadata (groupId, subgroup, subgroupDescription, maxCharacters, contentSlot), the sys_app_copy_groups catalog (groups), sparse tenant/property overrides and icon availability. Requires viewer tier and an authorized location.",
    security: [{ cloudflareAccessAssertion: [] }],
    parameters: [{ $ref: "#/components/parameters/location" }, { $ref: "#/components/parameters/location_id" }, { $ref: "#/components/parameters/locationId" }],
    responses: { "200": { description: "Effective definitions, sys_app_copy_groups catalog, visible locations and the selected location.", content: { "application/json": { schema: { $ref: "#/components/schemas/AppCopyAdminList" } } } } },
  },
  "PUT /api/admin/app-copy/{copyKey}": {
    summary: "Write or clear one Wordsmith copy override",
    description: "saveAppCopyOverride() validates overrideInput (zod .strict()), checks definition scope, icon availability and property authorization, then writes app_copy or app_copy_locations. `inherit: true` clears the override. Read back with GET /api/admin/app-copy and GET /api/content/app-copy.",
    security: [{ cloudflareAccessAssertion: [] }],
    parameters: [{ $ref: "#/components/parameters/location" }],
    requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/AppCopyOverrideInput" } } } },
    responses: { "200": { description: "Override written or inheritance restored.", content: { "application/json": { schema: { $ref: "#/components/schemas/AppCopyMutationResult" } } } } },
  },
  "PATCH /api/admin/app-copy/{copyKey}": {
    summary: "Write or clear one Wordsmith copy override (PATCH alias)",
    description: "Same handler as PUT: saveAppCopyOverride().",
    security: [{ cloudflareAccessAssertion: [] }],
    parameters: [{ $ref: "#/components/parameters/location" }],
    requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/AppCopyOverrideInput" } } } },
    responses: { "200": { description: "Override written or inheritance restored.", content: { "application/json": { schema: { $ref: "#/components/schemas/AppCopyMutationResult" } } } } },
  },
  "GET /api/content/app-copy": {
    summary: "Published guest copy for a property",
    description: "guestAppCopy() resolves system/tenant/property inheritance and returns guest-safe copy items. Public, cacheable (public, max-age=60, s-maxage=300). Use this for read-back verification of an admin override.",
    security: [],
    parameters: [{ $ref: "#/components/parameters/location" }, { $ref: "#/components/parameters/property" }],
    responses: { "200": { description: "Effective guest copy items.", content: { "application/json": { schema: { $ref: "#/components/schemas/GuestAppCopyResponse" } } } } },
  },
  "GET /api/content/events": {
    summary: "List published events for the tenant/property",
    description: "eventsList() = makeList('events') in worker/d1-modules.ts. Requires a viewer-tier principal, resolves requestedProperty() aliases, verifies location authorization, then returns { items } of published event rows.",
    security: [{ cloudflareAccessAssertion: [] }],
    parameters: [{ $ref: "#/components/parameters/location" }, { $ref: "#/components/parameters/locationId" }],
    responses: { "200": { description: "Published event rows.", content: { "application/json": { schema: { $ref: "#/components/schemas/ItemsEnvelope" } } } } },
  },
  "POST /api/admin/icons/check": {
    summary: "Check an SVG for duplicates before upload (read-only)",
    description: "iconDuplicatePreview() returns { matches, hash, normalizedHash, viewBox } and does NOT persist anything. This is the 'check' half of the SVG upload/check pair; create the icon with POST /api/admin/icons (confirmUnique: true) only after inspecting the preview, or replace with PUT /api/admin/icons/{iconId}/svg (expectedHash).",
    security: [{ cloudflareAccessAssertion: [] }],
    requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/IconCheckRequest" } } } },
    responses: { "200": { description: "Duplicate preview (no mutation).", content: { "application/json": { schema: { $ref: "#/components/schemas/IconDuplicateCheck" } } } } },
  },
  "POST /api/admin/media/upload": {
    summary: "Upload an image (COW-186 Squarespace image upload)",
    description: "uploadAdminMedia() performs the real Squarespace storage operation (JPEG/PNG/WebP only — SVG is rejected with invalid_file_type). Registered before the media item route so 'upload' is never captured as a media id. If credentials or local handlers are missing the route returns an explicit error (503 squarespace_not_configured, 400 room_product_mapping_not_found), never a fabricated success.",
    security: [{ cloudflareAccessAssertion: [] }],
    requestBody: { required: true, content: { "multipart/form-data": { schema: { $ref: "#/components/schemas/MediaUploadRequest" } }, "application/json": { schema: { $ref: "#/components/schemas/MediaUploadRequest" } } } },
    responses: { "200": { description: "Media asset created/updated after successful storage.", content: { "application/json": { schema: { $ref: "#/components/schemas/MediaUploadResult" } } } } },
  },
  "PUT /api/admin/icons/{iconId}/svg": {
    summary: "Replace the SVG bytes for an existing icon",
    description: "replaceIconSvg() replaces registry SVG bytes with optimistic concurrency (expectedHash against svg_hash). This is the SVG replace path, not the Squarespace image intake endpoint; POST /api/admin/media/upload accepts only JPEG/PNG/WebP.",
    security: [{ cloudflareAccessAssertion: [] }],
    requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/IconSvgReplaceRequest" } } } },
    responses: { "200": { description: "SVG replaced (or unchanged when bytes match).", content: { "application/json": { schema: { $ref: "#/components/schemas/MutationResult" } } } } },
  },
  "POST /api/admin/icons": {
    summary: "Create an icon after reviewing the duplicate check",
    description: "createIcon() validates iconUploadSchema, sanitizes the SVG, checks category/location/feature scope, then performs a real D1 batch INSERT with audit-safe duplicate detection. Requires confirmUnique when the check returned matches; otherwise 409 possible_duplicate. Returns 201.",
    security: [{ cloudflareAccessAssertion: [] }],
    requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/IconCreateRequest" } } } },
    responses: { "201": { description: "Icon created.", content: { "application/json": { schema: { $ref: "#/components/schemas/IconCreateResult" } } } } },
  },
  "GET /api/icons/{iconId}.svg": {
    summary: "Serve public SVG bytes for an icon",
    description: "serveIcon() resolves the tenant/location-scoped icon registry entry. GET and HEAD only; admin proxy rejects other methods with 405.",
    security: [],
    parameters: [{ $ref: "#/components/parameters/location" }],
    responses: { "200": { description: "SVG bytes.", content: { "image/svg+xml": { schema: { $ref: "#/components/schemas/SvgAsset" } } } } },
  },
  "HEAD /api/icons/{iconId}.svg": {
    summary: "Headers for the public SVG asset",
    description: "The Worker replies with the GET response's status and headers and a null body.",
    security: [],
    responses: { "200": { description: "SVG headers only." } },
  },
  "POST /api/admin/data-sync/cdn-images": {
    summary: "Sync CDN Images into the D1 media registry (COW-212)",
    description: "syncCdnImages() resolves images.storage_provider for the authenticated tenant and reads the configured provider's inventory API server-side (Squarespace Products v2, Cloudinary Admin Resources, or R2 MEDIA_BUCKET). Matches stable provider identifiers and URLs, registers new images, reconciles changed URLs and technical metadata while preserving editorial metadata, publication state and assignments, reports missing external assets without deleting D1 rows, and records cdn_images_synced / cdn_images_sync_failed in audit_logs. Admin tier and property authorization required; " +
      "missing or unsupported providers and failed inventory requests return explicit errors, never fabricated successes.",
    security: [{ cloudflareAccessAssertion: [] }],
    parameters: [{ $ref: "#/components/parameters/location" }],
    requestBody: { required: false, content: { "application/json": { schema: {
      type: "object", additionalProperties: false,
      properties: {
        locationId: { type: ["string", "null"], minLength: 1, maxLength: 120 },
        expectedProvider: { type: "string", enum: ["squarespace", "cloudinary", "r2"] },
      },
    } } } },
    responses: {
      "200": { description: "Reconciliation summary with added/updated/unchanged/missing/failed counts and item details.", content: { "application/json": { schema: {
        type: "object", required: ["ok", "provider", "syncedAt", "counts", "items"],
        properties: {
          ok: { type: "boolean" },
          provider: { type: "string", enum: ["squarespace", "cloudinary", "r2"] },
          locationId: { type: ["string", "null"] },
          storageProviderSetting: { type: "string" },
          syncedAt: { type: "string", format: "date-time" },
          auditId: { type: ["string", "null"] },
          auditError: { type: "string" },
          counts: {
            type: "object",
            required: ["totalProviderImages", "added", "updated", "unchanged", "missing", "failed"],
            properties: {
              totalProviderImages: { type: "integer", minimum: 0 },
              added: { type: "integer", minimum: 0 },
              updated: { type: "integer", minimum: 0 },
              unchanged: { type: "integer", minimum: 0 },
              missing: { type: "integer", minimum: 0 },
              failed: { type: "integer", minimum: 0 },
            },
          },
          items: {
            type: "object",
            required: ["added", "updated", "unchanged", "missing", "failed"],
            properties: {
              added: { type: "array", items: { $ref: "#/components/schemas/GenericObject" } },
              updated: { type: "array", items: { $ref: "#/components/schemas/GenericObject" } },
              unchanged: { type: "array", items: { $ref: "#/components/schemas/GenericObject" } },
              missing: { type: "array", items: { $ref: "#/components/schemas/GenericObject" } },
              failed: { type: "array", items: { $ref: "#/components/schemas/GenericObject" } },
            },
          },
        },
      } } } },
    },
  },
  "GET /api/theme.css": {
    summary: "Public per-hostname theme stylesheet (COW-189 M2)",
    description: "getThemeCss() resolves the stylesheet from the trusted request hostname. Non-GET returns method_not_allowed (405).",
    security: [],
    responses: { "200": { description: "Generated stylesheet.", content: { "text/css": { schema: { $ref: "#/components/schemas/ThemeStylesheet" } } } } },
  },
};

/** Tags derived from inventory groups. */
export const TAGS = [
  ["admin", "General admin endpoints"],
  ["wordsmith", "Wordsmith copy catalog and tenant/property overrides (COW-159 pilot)"],
  ["social-feed", "Curated property-scoped Instagram feed"],
  ["outlets-events", "Outlets, events and local insights"],
  ["property-scope", "Property-scope references, property editor and publication bundles"],
  ["property-settings", "Site settings"],
  ["amenities", "Amenity features and editorial overlays"],
  ["system-administration", "Platform directory, roles, permissions, tenants (system_admin only)"],
  ["users-access", "Users & Access administration"],
  ["audit-sync", "Audit log and Mews reference data sync"],
  ["icons-svg", "Icon registry, SVG assets and duplicate checks"],
  ["media", "Media asset catalog, versions and uploads"],
  ["themes-typography", "Themes, colors, fonts and font pairs"],
  ["custom-themes", "Custom theme editor (COW-188) and public theme.css"],
  ["rooms", "Room administration, galleries, reviews, hotspots and matching"],
  ["rates-rate-cards", "Rates, rate cards, artwork and geo targeting"],
  ["policies", "Policy definitions, assignments, availability and targeting"],
  ["content-editor", "Editorial drafts, publication and rollback"],
  ["guest-content", "Guest-facing published content read models"],
  ["published-snapshots", "Published snapshots, parity and refresh"],
  ["booking-recovery", "Cart recovery, campaigns, contacts, consent and deliveries"],
  ["mews-proxy", "Server-side Mews API proxy (booking ARI authority)"],
  ["d1-preview", "D1 read-model preview endpoints"],
  ["analytics", "Reporting read model"],
  ["engine-options", "Engine option flags and typed overrides"],
  ["studio", "Studio configuration"],
  ["static-assets", "Static assets served by the Worker"],
  ["other", "Unclassified routes"],
];
