/** Contracts for the editorial draft/publish API (COW-38). */
import { z } from "zod";

export const EDITOR_KINDS = [
  "rate_card", "add_on", "event", "offer", "upgrade", "policy", "instagram", "outlet", "site_settings",
  // COW-73: amenity editorial and per-room assignment documents.
  "amenity_content", "room_amenities",
  // COW-84: ordered room gallery document (link/unlink, order, metadata, flags).
  "room_gallery",
  // COW-150: versioned property profile and building editorial documents;
  // published payloads materialize the structured `locations` / `buildings`
  // columns (and publication state) via write-through.
  "location_profile", "building_content", "location_feature",
] as const;
export type EditorKind = (typeof EDITOR_KINDS)[number];

export const ROOM_GALLERY_KIND = "room_gallery" as const;

/** One ordered room gallery document. Squarespace URLs are registry facts, not payload. */
export const roomGalleryPayloadSchema = z.object({
  items: z.array(z.object({
    mediaAssetId: z.string().min(1),
    displayOrder: z.number().int().min(1).max(999_999),
    excluded: z.boolean().default(false),
    altText: z.string().trim().max(500).nullable().default(null),
    caption: z.string().trim().max(1000).nullable().default(null),
    description: z.string().trim().max(4000).nullable().default(null),
  })).max(500).refine(
    (items) => new Set(items.map((item) => item.mediaAssetId)).size === items.length,
    "a photo can only appear once per room",
  ),
});
export type RoomGalleryPayload = z.infer<typeof roomGalleryPayloadSchema>;

export const AMENITY_CONTENT_KIND = "amenity_content" as const;
export const ROOM_AMENITIES_KIND = "room_amenities" as const;

/** Site-local SVG path only: the same rule the guest icon resolver enforces. */
const amenityIconPath = z.string().trim().max(300)
  .refine((value) => value === "" || /^assets\/icons\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*\.svg$/i.test(value),
    "icon path must be a site-local assets/icons/*.svg path")
  .nullable();
const amenityIconName = z.string().trim().max(200)
  .refine((value) => value === "" || /^[a-z0-9_-]+\.svg$/i.test(value),
    "icon name must be a *.svg filename")
  .nullable();

/** Editorial values for one Amenity; slug is the canonical Webflow amenity id. */
export const amenityContentPayloadSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  shortName: z.string().trim().min(1).max(200),
  shortDescription: z.string().trim().max(1000).nullable().default(null),
  longDescription: z.string().trim().max(4000).nullable().default(null),
  imagePath: amenityIconPath.default(null),
  imageName: amenityIconName.default(null),
  active: z.boolean().default(true),
});
export type AmenityContentPayload = z.infer<typeof amenityContentPayloadSchema>;

/** Ordered per-room assignment document; slug is the canonical room type id. */
export const roomAmenitiesPayloadSchema = z.object({
  items: z.array(z.object({
    amenityId: z.string().min(1),
    displayOrder: z.number().int().min(0).max(10_000),
    excluded: z.boolean().default(false),
  })).max(500).refine(
    (items) => new Set(items.map((item) => item.amenityId)).size === items.length,
    "an amenity can only be assigned once per room",
  ),
});
export type RoomAmenitiesPayload = z.infer<typeof roomAmenitiesPayloadSchema>;

export const LOCATION_PROFILE_KIND = "location_profile" as const;
export const BUILDING_CONTENT_KIND = "building_content" as const;
export const LOCATION_FEATURE_KIND = "location_feature" as const;
export const OUTLET_KIND = "outlet" as const;
export const EVENT_KIND = "event" as const;

/** Public business contact is not guest PII (source-system-audit §4); it is
 * exposed only through the property's published state. Text fields are trimmed
 * and bounded; URL/link fields must be http(s) when present (mirrors the
 * Webflow `safeUrl` rule) — source values are preserved verbatim, never
 * normalised beyond trimming. */
const profileText = (max: number) => z.string().trim().max(max).nullable().optional();
const profileUrl = z.string().trim().max(2000)
  .refine((value) => value === "" || /^https?:\/\//i.test(value), "url must be http(s)")
  .nullable().optional();
const profileEmail = z.string().trim().max(254)
  .refine((value) => value === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), "must be an email address")
  .nullable().optional();

/** Outlet editorial document (COW-161). Canonical write-through targets `outlets`. */
export const outletContentPayloadSchema = z.object({
  name: z.string().trim().min(1).max(300),
  outletName: profileText(300),
  shortName: profileText(300),
  slug: z.string().trim().min(1).max(300),
  status: z.enum(["draft", "published", "archived"]).default("draft"),
  outletTypeId: z.string().trim().min(1).max(100).nullable().optional(),
  shortDescription: profileText(4000),
  longDescription: profileText(20000),
  hoursOfOperation: profileText(1000),
  addressLine1: profileText(300),
  addressLine2: profileText(300),
  city: profileText(200),
  state: profileText(100),
  postalCode: profileText(50),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  phone: profileText(100),
  email: profileEmail,
  website: profileUrl,
  instagram: profileUrl,
  facebook: profileUrl,
  yelp: profileUrl,
  reservationsUrl: profileUrl,
  googleMapsUrl: profileUrl,
  imageMediaAssetId: z.string().trim().min(1).max(200).nullable().optional(),
});
export type OutletContentPayload = z.infer<typeof outletContentPayloadSchema>;

/** Event editorial document (COW-161). Canonical write-through targets `events` and `event_recurrence_weekdays`. */
export const eventContentPayloadSchema = z.object({
  title: z.string().trim().min(1).max(300),
  slug: z.string().trim().min(1).max(300).nullable().optional(),
  shortDescription: profileText(4000),
  longDescription: profileText(20000),
  readMoreUrl: profileUrl,
  adultsOnly21: z.boolean().default(false),
  venueType: z.enum(["onsite", "offsite", "custom", "unknown"]).default("unknown"),
  venueOutletId: z.string().trim().min(1).max(200).nullable().optional(),
  venueBuildingId: z.string().trim().min(1).max(200).nullable().optional(),
  venueName: profileText(300),
  venueAddress: profileText(500),
  timeZone: z.string().trim().min(1).max(100).default("America/New_York"),
  startsAt: z.string().trim().refine((val) => !Number.isNaN(Date.parse(val)), "startsAt must be a valid ISO date-time"),
  endsAt: z.string().trim().refine((val) => !val || !Number.isNaN(Date.parse(val)), "endsAt must be a valid ISO date-time").nullable().optional(),
  recurrenceType: z.enum(["one_time", "daily", "weekly", "monthly"]).default("one_time"),
  repeatEvery: z.number().int().min(1).max(365).default(1),
  recurrenceEndAt: z.string().trim().refine((val) => !val || !Number.isNaN(Date.parse(val)), "recurrenceEndAt must be a valid ISO date-time").nullable().optional(),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional().default([]),
  capacity: z.number().int().min(0).nullable().optional(),
  displayFlag: z.boolean().default(true),
  status: z.enum(["draft", "published", "archived"]).default("draft"),
  mediaAssetId: z.string().trim().min(1).max(200).nullable().optional(),
}).superRefine((data, ctx) => {
  if (data.endsAt && data.startsAt && Date.parse(data.endsAt) < Date.parse(data.startsAt)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["endsAt"], message: "endsAt cannot be before startsAt" });
  }
  if (data.recurrenceEndAt && data.startsAt && Date.parse(data.recurrenceEndAt) < Date.parse(data.startsAt)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["recurrenceEndAt"], message: "recurrenceEndAt cannot be before startsAt" });
  }
  if (data.venueType === "onsite") {
    const hasOutlet = !!data.venueOutletId;
    const hasBuilding = !!data.venueBuildingId;
    if ((hasOutlet ? 1 : 0) + (hasBuilding ? 1 : 0) !== 1 || data.venueName) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["venueType"], message: "onsite venue requires exactly one of venueOutletId or venueBuildingId, and no venueName" });
    }
  } else if (data.venueType === "offsite") {
    if (data.venueBuildingId || ((data.venueOutletId ? 1 : 0) + (data.venueName ? 1 : 0) !== 1)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["venueType"], message: "offsite venue requires venueBuildingId to be null and exactly one of venueOutletId or venueName" });
    }
  } else if (data.venueType === "custom") {
    if (!data.venueName || data.venueOutletId || data.venueBuildingId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["venueType"], message: "custom venue requires venueName and no outlet or building ID" });
    }
  } else if (data.venueType === "unknown") {
    if (data.venueName || data.venueOutletId || data.venueBuildingId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["venueType"], message: "unknown venue must not specify venueName, outlet or building ID" });
    }
  }
});
export type EventContentPayload = z.infer<typeof eventContentPayloadSchema>;

/** Local Insights / Activities payload (COW-161). */
export const activityPayloadSchema = z.object({
  name: z.string().trim().min(1).max(300),
  slug: z.string().trim().min(1).max(300),
  fullName: profileText(300),
  shortName: profileText(300),
  shortDescription: profileText(4000),
  longDescription: profileText(20000),
  benefitHeadline: profileText(300),
  benefitBody: profileText(4000),
  marketingHeadline: profileText(300),
  marketingSubheadline: profileText(1000),
  imageName: profileText(200),
  imagePath: profileText(300),
  active: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
});
export type ActivityPayload = z.infer<typeof activityPayloadSchema>;

export const activityLocationAssignmentSchema = z.object({
  enabled: z.boolean().default(true),
  overrides: z.record(z.string(), z.unknown()).default({}),
});
export type ActivityLocationAssignment = z.infer<typeof activityLocationAssignmentSchema>;

// ---------------------------------------------------------------------------
// COW-160 — Curated property-scoped Instagram feed (`instagram_posts`).
// ---------------------------------------------------------------------------

export const INSTAGRAM_POST_KIND = "instagram_post" as const;
export const INSTAGRAM_MEDIA_TYPES = ["post", "reel", "unknown"] as const;
export const INSTAGRAM_POST_STATUSES = ["draft", "published", "archived"] as const;

/** Instagram permalink. Source URLs are preserved verbatim apart from trimming. */
const instagramPermalink = z.string().trim().max(2000)
  .refine((value) => {
    try {
      const url = new URL(value);
      return (url.protocol === "https:" || url.protocol === "http:")
        && /(^|\.)instagram\.com$/i.test(url.hostname)
        && /\/(?:p|reel|tv|stories)\/[A-Za-z0-9_-]+(?:\/|$)/i.test(url.pathname);
    } catch {
      return false;
    }
  }, "must be an Instagram post, reel or TV permalink");

const instagramSlug = z.string().trim().min(1).max(300)
  .regex(/^[a-z0-9][a-z0-9_-]*$/, "slug must be lowercase letters, digits, hyphens or underscores");
const instagramShortcode = z.string().trim().min(1).max(100)
  .regex(/^[A-Za-z0-9_-]+$/, "shortcode may only contain letters, digits, hyphens and underscores");

/** Canonical write payload for one curated Instagram post. The location is a
 * separate, required scope supplied by the caller and validated against the
 * caller's authorized properties; duplicate slug/shortcode checks are scoped
 * to (tenant_id, location_id) both in the write layer and the D1 unique keys. */
export const instagramPostSchema = z.object({
  name: z.string().trim().min(1).max(300),
  slug: instagramSlug,
  mediaType: z.enum(INSTAGRAM_MEDIA_TYPES).default("unknown"),
  caption: profileText(10_000),
  /** Allowlisted rich text; sanitized before storage and again on guest read. */
  captionRichText: z.string().max(20_000).nullable().optional(),
  instagramUrl: instagramPermalink,
  shortcode: instagramShortcode,
  instagramUsername: z.string().trim().min(1).max(200),
  /** Same-tenant media asset reference. Never fabricated from a source URL. */
  imageAssetId: z.string().trim().min(1).max(200).nullable().optional(),
  /** Original external Instagram Image URL — distinct provenance, not a hosted asset. */
  imageUrl: profileUrl,
  sortOrder: z.number().int().min(0).max(100_000).default(0),
  status: z.enum(INSTAGRAM_POST_STATUSES).default("draft"),
});
export type InstagramPostPayload = z.infer<typeof instagramPostSchema>;

/** A property-specific feature story; membership in the enabled site-settings section is a separate link. */
export const locationFeaturePayloadSchema = z.object({
  headline: z.string().trim().max(200),
  paragraph: z.string().trim().max(2000),
  displayOrder: z.number().int().min(1).max(3),
});
export type LocationFeaturePayload = z.infer<typeof locationFeaturePayloadSchema>;

/** Stable media identity plus a typed editorial placement. Source URLs and
 * aliases remain registry facts and are never copied into the content payload. */
export const editorialMediaPlacementSchema = z.object({
  mediaAssetId: z.string().trim().min(1).max(200),
  placementType: z.enum(["hero", "gallery", "icon"]),
  displayOrder: z.number().int().min(0).max(10_000),
  altTextOverride: z.string().trim().max(500).nullable().optional(),
  captionOverride: z.string().trim().max(1000).nullable().optional(),
  descriptionOverride: z.string().trim().max(4000).nullable().optional(),
});
export type EditorialMediaPlacement = z.infer<typeof editorialMediaPlacementSchema>;

const editorialMediaPlacements = z.array(editorialMediaPlacementSchema).max(100).refine(
  (items) => new Set(items.map((item) => `${item.placementType}:${item.mediaAssetId}`)).size === items.length,
  "a media asset can only be placed once per role",
).refine(
  (items) => new Set(items.map((item) => `${item.placementType}:${item.displayOrder}`)).size === items.length,
  "media display order must be unique within each role",
);

/** Property profile document (COW-150 §1.1); slug is the canonical location id
 * via the entity link. Direct `locations` columns (migration 0006). Legal links
 * are external URLs only — page contents are never copied into D1. */
export const locationProfilePayloadSchema = z.object({
  fullName: profileText(300),
  shortName: profileText(300),
  addressLine1: profileText(300),
  addressLine2: profileText(300),
  city: profileText(200),
  state: profileText(100),
  postalCode: profileText(50),
  primaryPhone: profileText(100),
  frontDeskOperationsEmails: profileEmail,
  reservationsEmail: profileEmail,
  salesEmail: profileEmail,
  generalEmail: profileEmail,
  website: profileUrl,
  instagram: profileUrl,
  instagramHandle: profileText(200),
  facebook: profileUrl,
  tripadvisorUrl: profileUrl,
  youtube: profileUrl,
  googleMapsUrl: profileUrl,
  privacyPolicy: profileUrl,
  termsConditions: profileUrl,
  accessibility: profileUrl,
  shortDescription: profileText(4000),
  longDescription: profileText(20000),
  locationDetails: profileText(20000),
  // Omitted by legacy revisions; when present this is the complete hero/icon set.
  // Location media intentionally excludes gallery: the location placement
  // trigger permits only hero/icon, and the Location editor renders no gallery.
  mediaPlacements: editorialMediaPlacements.optional().refine(
    (items) => !items || (items.filter((item) => item.placementType === "hero").length <= 1
      && items.filter((item) => item.placementType === "icon").length <= 3
      && items.filter((item) => item.placementType === "icon").every((item) => item.displayOrder <= 2)
      && items.every((item) => item.placementType !== "gallery")),
    "location media supports one hero and up to three ordered icons",
  ),
});
export type LocationProfilePayload = z.infer<typeof locationProfilePayloadSchema>;

/** Building editorial document (COW-150 §1.2, BUILD-01 approved fields).
 * Deliberately excludes building-level policy assignments: source `policy-2`
 * references are reconciled through room types (COW-157), never here. */
export const buildingContentPayloadSchema = z.object({
  name: z.string().trim().min(1).max(300),
  slug: z.string().trim().min(1).max(300),
  subheadline: profileText(1000),
  shortDescription: profileText(4000),
  longDescription: profileText(20000),
  featureBenefits: profileText(4000),
  // Optional (no default): omitted means "leave canonical sort_order
  // unchanged" at publish (COALESCE), distinct from an explicit 0.
  sortOrder: z.number().int().min(0).max(10_000).optional(),
  status: z.enum(["draft", "published", "archived"]).default("draft"),
  // Omitted by legacy revisions; when present this is the complete hero/gallery/icon set.
  mediaPlacements: editorialMediaPlacements.optional().refine(
    (items) => !items || (items.filter((item) => item.placementType === "hero").length <= 1
      && items.filter((item) => item.placementType === "icon").length <= 1
      && items.filter((item) => item.placementType === "icon").every((item) => item.displayOrder === 0)),
    "building media supports one hero, one icon and an ordered gallery",
  ),
});
export type BuildingContentPayload = z.infer<typeof buildingContentPayloadSchema>;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_PAYLOAD_BYTES = 200_000;

/** Staged editor payloads are JSON objects, bounded and free of injection keys. */
export const draftPayloadSchema = z.record(z.string(), z.unknown())
  .refine((value) => Object.keys(value).every((key) => !FORBIDDEN_KEYS.has(key)), "forbidden payload key")
  .refine((value) => {
    try { return JSON.stringify(value).length <= MAX_PAYLOAD_BYTES; }
    catch { return false; }
  }, "payload too large or not JSON-serializable");

/** Owner column expected for each content kind, per the editorial_entity_links contract. */
export const EDITOR_KIND_OWNER_COLUMN: Record<string, string> = {
  amenity_content: "amenityId",
  room_amenities: "roomTypeId",
  room_gallery: "roomTypeId",
  policy: "policyDefinitionId",
  rate_card: "rateId",
  add_on: "extraId",
  event: "eventId",
  upgrade: "upgradeId",
  outlet: "outletId",
  site_settings: "settingId",
  instagram: "settingId",
  offer: "settingId",
  location_profile: "locationId",
  building_content: "buildingId",
};

/** Exactly one concrete entity owner per editor item (mirrors the D1 CHECK).
 * Empty strings are normalized to null so they never reach the database CHECK. */
export const editorialEntityLinkSchema = z.object({
  groupLocationId: z.string().nullable().optional(),
  locationId: z.string().nullable().optional(),
  buildingId: z.string().nullable().optional(),
  roomTypeId: z.string().nullable().optional(),
  roomTypeGroupId: z.string().nullable().optional(),
  amenityId: z.string().nullable().optional(),
  policyDefinitionId: z.string().nullable().optional(),
  rateId: z.string().nullable().optional(),
  extraId: z.string().nullable().optional(),
  outletId: z.string().nullable().optional(),
  eventId: z.string().nullable().optional(),
  upgradeId: z.string().nullable().optional(),
  iconId: z.string().nullable().optional(),
  rateThemeId: z.string().nullable().optional(),
  settingId: z.string().nullable().optional(),
  copyId: z.string().nullable().optional(),
})
  .transform((link): Record<string, string | null> => {
    const out: Record<string, string | null> = {};
    for (const [key, value] of Object.entries(link)) {
      out[key] = value === "" || value == null ? null : (value as string);
    }
    return out;
  })
  .refine(
    (link) => {
      const singleOwners = [
        link.locationId, link.buildingId, link.roomTypeId, link.amenityId,
        link.policyDefinitionId, link.rateId, link.extraId, link.outletId,
        link.eventId, link.upgradeId, link.iconId, link.rateThemeId,
        link.settingId, link.copyId,
      ].filter((value) => value != null);
      const groupOwner = link.groupLocationId != null && link.roomTypeGroupId != null;
      // Exactly one owner unit: either one single owner, or the composite
      // room-type-group pair (both fields required together).
      return singleOwners.length === 1 && !groupOwner
        || singleOwners.length === 0 && groupOwner;
    },
    "exactly one entity owner must be provided (room-type-group needs both location and group)",
  );
export type EditorialEntityLinkInput = z.infer<typeof editorialEntityLinkSchema>;

export const createDraftSchema = z.object({
  kind: z.enum(EDITOR_KINDS),
  slug: z.string().min(1).max(200),
  locationId: z.string().min(1).nullable().optional(),
  groupName: z.string().trim().min(1).max(120).nullable().optional(),
  portalName: z.string().trim().min(1).max(200).nullable().optional(),
  payload: draftPayloadSchema,
  // Every draft must declare its concrete owning entity; no ownerless drafts.
  entityLink: editorialEntityLinkSchema.optional(),
}).superRefine((input, ctx) => {
  if (input.kind === LOCATION_FEATURE_KIND) {
    if (input.entityLink) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["entityLink"], message: "location_feature uses the property scope and section link, not an editorial entity owner" });
    }
    if (!input.locationId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["locationId"], message: "location_feature requires a property scope" });
    }
  } else if (!input.entityLink) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["entityLink"], message: "an editorial entity owner is required" });
  }
});
export type CreateDraftInput = z.infer<typeof createDraftSchema>;

/** An expected revision is required so a stale editor cannot overwrite a newer draft. */
export const saveDraftSchema = z.object({
  payload: draftPayloadSchema,
  expectedRevisionId: z.string().min(1),
});
export type SaveDraftInput = z.infer<typeof saveDraftSchema>;

/** Editable organization metadata, separate from publishable revision content. */
export const contentItemMetadataSchema = z.object({
  groupName: z.string().trim().min(1).max(120).nullable(),
  portalName: z.string().trim().min(1).max(200).nullable(),
}).strict();


export const publishSchema = z.object({
  revisionId: z.string().min(1).optional(),
});

export const rollbackSchema = z.object({
  revisionId: z.string().min(1),
});

export const contentStatusSchema = z.enum(["draft", "published", "archived"]);

/** Discard an unpublished draft (deletes the item and all its revisions). */
export const discardSchema = z.object({}).strict();

/** Archive a content item so it is no longer guest-visible. */
export const archiveSchema = z.object({}).strict();
