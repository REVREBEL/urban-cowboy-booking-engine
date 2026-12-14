/**
 * D1 row contracts for the Urban Cowboy platform migration (COW-30).
 *
 * These schemas describe the *stored* (snake_case) shape returned by D1 and
 * transform it into the camelCase domain shape used by the app. D1 numbers
 * used as booleans are validated as 0/1 integers and converted explicitly.
 *
 * Mews remains the transactional authority: nothing here models live price,
 * availability or settlement. These contracts cover editorial content,
 * versioned content, stable media identity, provenance and publication state.
 */
import { z } from "zod";

const id = z.string().min(1);
const nullableText = z.string().nullable();
const timestamp = z.string().min(1);
const flag = z.number().int().min(0).max(1).transform((value) => value === 1);

export const contentStatusSchema = z.enum(["draft", "published", "archived"]);
export type ContentStatusValue = z.infer<typeof contentStatusSchema>;

/**
 * COW-97: publication state for structured editorial rows whose own table has
 * no status column (`room_types`, `locations`). A missing extension row means
 * published, preserving the behavior of databases seeded before 0012.
 */
export const editorialStatusSchema = z.enum(["draft", "published", "archived"]);
export type EditorialStatus = z.infer<typeof editorialStatusSchema>;

/** Where a publication row came from. Only `editor` is immune to reseeding. */
export const publicationStateSourceSchema = z.enum(["backfill", "import", "editor"]);
export type PublicationStateSource = z.infer<typeof publicationStateSourceSchema>;

export const mediaAliasTypeSchema = z.enum([
  "webflow_file_id",
  "webflow_cdn_url",
  "squarespace_asset_id",
  "squarespace_url",
  "mews_asset_id",
]);
export type MediaAliasType = z.infer<typeof mediaAliasTypeSchema>;

export const sourceSystemSchema = z.enum([
  "webflow_cms",
  "mews",
  "n8n",
  "manual",
  "import",
]);
export type SourceSystem = z.infer<typeof sourceSystemSchema>;

export const tenantScopeSchema = z.object({
  tenantId: id,
  locationId: z.string().nullable().optional(),
});
export type TenantScopeContract = z.infer<typeof tenantScopeSchema>;

export const tenantRowSchema = z.object({
  id,
  slug: id,
  name: id,
  created_at: timestamp,
}).transform((row) => ({
  id: row.id,
  slug: row.slug,
  name: row.name,
  createdAt: row.created_at,
}));
export type TenantContract = z.output<typeof tenantRowSchema>;

export const locationRowSchema = z.object({
  id,
  tenant_id: id,
  slug: id,
  name: id,
  time_zone: id,
  mews_hotel_id: nullableText,
  created_at: timestamp,
}).transform((row) => ({
  id: row.id,
  tenantId: row.tenant_id,
  slug: row.slug,
  name: row.name,
  timeZone: row.time_zone,
  mewsHotelId: row.mews_hotel_id,
  createdAt: row.created_at,
}));
export type LocationContract = z.output<typeof locationRowSchema>;

export const buildingRowSchema = z.object({
  id,
  tenant_id: id,
  location_id: nullableText,
  name: id,
  slug: nullableText,
  sort_order: z.number().int(),
  created_at: timestamp,
}).transform((row) => ({
  id: row.id,
  tenantId: row.tenant_id,
  locationId: row.location_id,
  name: row.name,
  slug: row.slug,
  sortOrder: row.sort_order,
  createdAt: row.created_at,
}));
export type BuildingContract = z.output<typeof buildingRowSchema>;

export const roomTypeRowSchema = z.object({
  id,
  tenant_id: id,
  location_id: nullableText,
  mews_room_category_id: id,
  name: id,
  slug: nullableText,
  sort_order: z.number().int(),
  created_at: timestamp,
}).transform((row) => ({
  id: row.id,
  tenantId: row.tenant_id,
  locationId: row.location_id,
  mewsRoomCategoryId: row.mews_room_category_id,
  name: row.name,
  slug: row.slug,
  sortOrder: row.sort_order,
  createdAt: row.created_at,
}));
export type RoomTypeContract = z.output<typeof roomTypeRowSchema>;

/** COW-97: editor-owned publication state for a Room Type. */
export const roomTypePublicationRowSchema = z.object({
  tenant_id: id,
  room_type_id: id,
  status: editorialStatusSchema,
  state_source: publicationStateSourceSchema,
  source_snapshot_date: nullableText,
  updated_at: timestamp,
}).transform((row) => ({
  tenantId: row.tenant_id,
  roomTypeId: row.room_type_id,
  status: row.status,
  stateSource: row.state_source,
  sourceSnapshotDate: row.source_snapshot_date,
  updatedAt: row.updated_at,
}));
export type RoomTypePublicationContract = z.output<typeof roomTypePublicationRowSchema>;

/** COW-97: editor-owned publication state for a Location. */
export const locationPublicationRowSchema = z.object({
  tenant_id: id,
  location_id: id,
  status: editorialStatusSchema,
  state_source: publicationStateSourceSchema,
  source_snapshot_date: nullableText,
  updated_at: timestamp,
}).transform((row) => ({
  tenantId: row.tenant_id,
  locationId: row.location_id,
  status: row.status,
  stateSource: row.state_source,
  sourceSnapshotDate: row.source_snapshot_date,
  updatedAt: row.updated_at,
}));
export type LocationPublicationContract = z.output<typeof locationPublicationRowSchema>;

export const amenityRowSchema = z.object({
  id,
  tenant_id: id,
  name: id,
  image_name: nullableText,
  image_path: nullableText,
  sort_order: z.number().int(),
  created_at: timestamp,
}).transform((row) => ({
  id: row.id,
  tenantId: row.tenant_id,
  name: row.name,
  imageName: row.image_name,
  imagePath: row.image_path,
  sortOrder: row.sort_order,
  createdAt: row.created_at,
}));
export type AmenityContract = z.output<typeof amenityRowSchema>;

export const roomTypeAmenityRowSchema = z.object({
  room_type_id: id,
  amenity_id: id,
  display_order: z.number().int(),
  excluded: flag,
}).transform((row) => ({
  roomTypeId: row.room_type_id,
  amenityId: row.amenity_id,
  displayOrder: row.display_order,
  excluded: row.excluded,
}));
export type RoomTypeAmenityContract = z.output<typeof roomTypeAmenityRowSchema>;

/**
 * COW-73: published editorial overlay for an Amenity. Identity, icon paths and
 * global sort order stay in `amenities`; these are the CMS-backed prose/visibility
 * values that the React admin edits through the COW-38 revision API.
 */
export const amenityEditorialRowSchema = z.object({
  amenity_id: id,
  tenant_id: id,
  short_name: nullableText,
  short_description: nullableText,
  long_description: nullableText,
  active: flag,
  updated_at: timestamp,
}).transform((row) => ({
  amenityId: row.amenity_id,
  tenantId: row.tenant_id,
  shortName: row.short_name,
  shortDescription: row.short_description,
  longDescription: row.long_description,
  active: row.active,
  updatedAt: row.updated_at,
}));
export type AmenityEditorialContract = z.output<typeof amenityEditorialRowSchema>;

/** Joined canonical + editorial row returned by the room amenity admin API. */
export const roomAmenityAssignmentRowSchema = z.object({
  room_type_id: id,
  amenity_id: id,
  name: id,
  image_name: nullableText,
  image_path: nullableText,
  sort_order: z.number().int(),
  short_name: nullableText,
  short_description: nullableText,
  long_description: nullableText,
  active: flag,
  display_order: z.number().int(),
  excluded: flag,
}).transform((row) => ({
  roomTypeId: row.room_type_id,
  amenityId: row.amenity_id,
  name: row.name,
  imageName: row.image_name,
  imagePath: row.image_path,
  sortOrder: row.sort_order,
  shortName: row.short_name,
  shortDescription: row.short_description,
  longDescription: row.long_description,
  active: row.active,
  displayOrder: row.display_order,
  excluded: row.excluded,
}));
export type RoomAmenityAssignmentRow = z.output<typeof roomAmenityAssignmentRowSchema>;

export const contentItemRowSchema = z.object({
  id,
  tenant_id: id,
  location_id: nullableText,
  kind: id,
  slug: id,
  status: contentStatusSchema,
  current_revision_id: nullableText,
  created_at: timestamp,
  updated_at: timestamp,
}).transform((row) => ({
  id: row.id,
  tenantId: row.tenant_id,
  locationId: row.location_id,
  kind: row.kind,
  slug: row.slug,
  status: row.status,
  currentRevisionId: row.current_revision_id,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
}));
export type ContentItemContract = z.output<typeof contentItemRowSchema>;

export const contentRevisionRowSchema = z.object({
  id,
  content_item_id: id,
  revision: z.number().int().positive(),
  payload_json: z.string().min(1).refine((value) => {
    try {
      JSON.parse(value);
      return true;
    } catch {
      return false;
    }
  }, "payload_json must be valid JSON"),
  published_at: nullableText,
  created_by: nullableText,
  created_at: timestamp,
}).transform((row) => ({
  id: row.id,
  contentItemId: row.content_item_id,
  revision: row.revision,
  payloadJson: row.payload_json,
  publishedAt: row.published_at,
  createdBy: row.created_by,
  createdAt: row.created_at,
}));
export type ContentRevisionContract = z.output<typeof contentRevisionRowSchema>;

/** One concrete owner per editor item; exactly one owner column is populated. */
export const editorialEntityLinkRowSchema = z.object({
  tenant_id: id,
  content_item_id: id,
  kind: id,
  group_location_id: nullableText,
  location_id: nullableText,
  building_id: nullableText,
  room_type_id: nullableText,
  room_type_group_id: nullableText,
  amenity_id: nullableText,
  policy_definition_id: nullableText,
  rate_id: nullableText,
  extra_id: nullableText,
  outlet_id: nullableText,
  event_id: nullableText,
  upgrade_id: nullableText,
  icon_id: nullableText,
  rate_theme_id: nullableText,
  setting_id: nullableText,
  copy_id: nullableText,
  updated_at: timestamp,
}).transform((row) => ({
  tenantId: row.tenant_id,
  contentItemId: row.content_item_id,
  kind: row.kind,
  groupLocationId: row.group_location_id,
  locationId: row.location_id,
  buildingId: row.building_id,
  roomTypeId: row.room_type_id,
  roomTypeGroupId: row.room_type_group_id,
  amenityId: row.amenity_id,
  policyDefinitionId: row.policy_definition_id,
  rateId: row.rate_id,
  extraId: row.extra_id,
  outletId: row.outlet_id,
  eventId: row.event_id,
  upgradeId: row.upgrade_id,
  iconId: row.icon_id,
  rateThemeId: row.rate_theme_id,
  settingId: row.setting_id,
  copyId: row.copy_id,
  updatedAt: row.updated_at,
}));
export type EditorialEntityLinkRow = z.output<typeof editorialEntityLinkRowSchema>;

export const eventRowSchema = z.object({
  id,
  tenant_id: id,
  location_id: nullableText,
  title: id,
  description: nullableText,
  venue: nullableText,
  time_zone: id,
  starts_at: id,
  ends_at: nullableText,
  recurrence_rule: nullableText,
  capacity: z.number().int().nullable(),
  display_flag: flag,
  media_asset_id: nullableText,
  created_at: timestamp,
  updated_at: timestamp,
}).transform((row) => ({
  id: row.id,
  tenantId: row.tenant_id,
  locationId: row.location_id,
  title: row.title,
  description: row.description,
  venue: row.venue,
  timeZone: row.time_zone,
  startsAt: row.starts_at,
  endsAt: row.ends_at,
  recurrenceRule: row.recurrence_rule,
  capacity: row.capacity,
  displayFlag: row.display_flag,
  mediaAssetId: row.media_asset_id,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
}));
export type EventContract = z.output<typeof eventRowSchema>;

export const addOnRowSchema = z.object({
  id,
  tenant_id: id,
  location_id: nullableText,
  name: id,
  item_name: nullableText,
  short_description: nullableText,
  description: nullableText,
  slug: nullableText,
  mews_product_id: nullableText,
  icon_media_asset_id: nullableText,
  quantity_cap: z.number().int().nonnegative().nullable(),
  enable_quantity: z.number().int().min(0).max(1).nullable(),
  sort_order: z.number().int(),
  status: contentStatusSchema,
  created_at: timestamp,
  updated_at: timestamp,
}).transform((row) => ({
  id: row.id,
  tenantId: row.tenant_id,
  locationId: row.location_id,
  name: row.name,
  itemName: row.item_name,
  shortDescription: row.short_description,
  description: row.description,
  slug: row.slug,
  mewsProductId: row.mews_product_id,
  iconMediaAssetId: row.icon_media_asset_id,
  quantityCap: row.quantity_cap,
  enableQuantity:
    row.enable_quantity === null ? null : row.enable_quantity === 1,
  sortOrder: row.sort_order,
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
}));
export type AddOnContract = z.output<typeof addOnRowSchema>;

/** One canonical extras row, including the merchandising columns 0014 owns. */
export const extraRowSchema = z.object({
  id,
  tenant_id: id,
  name: id,
  long_description: nullableText,
  mews_product_id: nullableText,
  icon_media_asset_id: nullableText,
  quantity_cap: z.number().int().nonnegative().nullable(),
  sort_order: z.number().int(),
  status: contentStatusSchema,
  created_at: timestamp,
  updated_at: timestamp,
  item_name: nullableText,
  short_description: nullableText,
  slug: nullableText,
  enable_quantity: z.number().int().min(0).max(1).nullable(),
}).transform((row) => ({
  id: row.id,
  tenantId: row.tenant_id,
  name: row.name,
  longDescription: row.long_description,
  mewsProductId: row.mews_product_id,
  iconMediaAssetId: row.icon_media_asset_id,
  quantityCap: row.quantity_cap,
  sortOrder: row.sort_order,
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  itemName: row.item_name,
  shortDescription: row.short_description,
  slug: row.slug,
  enableQuantity:
    row.enable_quantity === null ? null : row.enable_quantity === 1,
}));
export type ExtraContract = z.output<typeof extraRowSchema>;

/**
 * COW-158 property assignment. An extra with no rows is tenant-wide; an extra
 * with rows is available only at those properties.
 */
export const locationExtraRowSchema = z.object({
  updated_at: timestamp,
  tenant_id: id,
  location_id: id,
  extra_id: id,
}).transform((row) => ({
  updatedAt: row.updated_at,
  tenantId: row.tenant_id,
  locationId: row.location_id,
  extraId: row.extra_id,
}));
export type LocationExtraContract = z.output<typeof locationExtraRowSchema>;

/**
 * Minimal assignment row for scoped reads. Deliberately omits updated_at so the
 * Worker keeps working against a database that has not applied 0014 yet.
 */
export const locationExtraAssignmentRowSchema = z.object({
  tenant_id: id,
  location_id: id,
  extra_id: id,
}).transform((row) => ({
  tenantId: row.tenant_id,
  locationId: row.location_id,
  extraId: row.extra_id,
}));
export type LocationExtraAssignmentContract = z.output<typeof locationExtraAssignmentRowSchema>;

export const offerRowSchema = z.object({
  id,
  tenant_id: id,
  location_id: nullableText,
  name: id,
  headline: nullableText,
  description: nullableText,
  rate_product_id: nullableText,
  cta_label: nullableText,
  starts_at: nullableText,
  ends_at: nullableText,
  member_only: flag,
  status: contentStatusSchema,
  created_at: timestamp,
  updated_at: timestamp,
}).transform((row) => ({
  id: row.id,
  tenantId: row.tenant_id,
  locationId: row.location_id,
  name: row.name,
  headline: row.headline,
  description: row.description,
  rateProductId: row.rate_product_id,
  ctaLabel: row.cta_label,
  startsAt: row.starts_at,
  endsAt: row.ends_at,
  memberOnly: row.member_only,
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
}));
export type OfferContract = z.output<typeof offerRowSchema>;

export const upgradeRowSchema = z.object({
  id,
  tenant_id: id,
  location_id: nullableText,
  name: id,
  description: nullableText,
  priority: z.number().int(),
  audience_rule: nullableText,
  room_rule: nullableText,
  media_asset_id: nullableText,
  status: contentStatusSchema,
  created_at: timestamp,
  updated_at: timestamp,
}).transform((row) => ({
  id: row.id,
  tenantId: row.tenant_id,
  locationId: row.location_id,
  name: row.name,
  description: row.description,
  priority: row.priority,
  audienceRule: row.audience_rule,
  roomRule: row.room_rule,
  mediaAssetId: row.media_asset_id,
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
}));
export type UpgradeContract = z.output<typeof upgradeRowSchema>;

export const rateMerchandisingRowSchema = z.object({
  id,
  tenant_id: id,
  location_id: nullableText,
  rate_product_id: id,
  position: z.number().int(),
  styling: nullableText,
  geo_targeting: nullableText,
  cancellation_rules: nullableText,
  created_at: timestamp,
  updated_at: timestamp,
}).transform((row) => ({
  id: row.id,
  tenantId: row.tenant_id,
  locationId: row.location_id,
  rateProductId: row.rate_product_id,
  position: row.position,
  styling: row.styling,
  geoTargeting: row.geo_targeting,
  cancellationRules: row.cancellation_rules,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
}));
export type RateMerchandisingContract = z.output<typeof rateMerchandisingRowSchema>;

export const mediaAssetRowSchema = z.object({
  id,
  tenant_id: id,
  location_id: nullableText,
  kind: z.enum(["image", "video", "document"]),
  original_filename: nullableText,
  created_at: timestamp,
  updated_at: timestamp,
}).transform((row) => ({
  id: row.id,
  tenantId: row.tenant_id,
  locationId: row.location_id,
  kind: row.kind,
  originalFilename: row.original_filename,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
}));
export type MediaAssetContract = z.output<typeof mediaAssetRowSchema>;

export const mediaAliasRowSchema = z.object({
  id,
  tenant_id: id,
  media_asset_id: id,
  alias_type: mediaAliasTypeSchema,
  alias_value: id,
  created_at: timestamp,
}).transform((row) => ({
  id: row.id,
  tenantId: row.tenant_id,
  mediaAssetId: row.media_asset_id,
  aliasType: row.alias_type,
  aliasValue: row.alias_value,
  createdAt: row.created_at,
}));
export type MediaAliasContract = z.output<typeof mediaAliasRowSchema>;

export const contentProvenanceRowSchema = z.object({
  tenant_id: id,
  location_id: nullableText,
  target_table: id,
  target_id: id,
  source_system: sourceSystemSchema,
  source_collection: nullableText,
  source_id: nullableText,
  source_snapshot_date: nullableText,
  source_hash: nullableText,
  imported_at: timestamp,
}).transform((row) => ({
  tenantId: row.tenant_id,
  locationId: row.location_id,
  targetTable: row.target_table,
  targetId: row.target_id,
  sourceSystem: row.source_system,
  sourceCollection: row.source_collection,
  sourceId: row.source_id,
  sourceSnapshotDate: row.source_snapshot_date,
  sourceHash: row.source_hash,
  importedAt: row.imported_at,
}));
export type ContentProvenanceContract = z.output<typeof contentProvenanceRowSchema>;

/**
 * COW-97: stable Mews reference types that may be mirrored into D1. The list
 * deliberately excludes availability, inventory, restrictions and rates; those
 * are read live from Mews and must never be authoritative in D1.
 */
export const mewsReferenceTypeSchema = z.enum([
  "hotel",
  "rate_group",
  "product",
  "room_category",
  "age_category",
]);
export type MewsReferenceType = z.infer<typeof mewsReferenceTypeSchema>;

export const mewsReferenceSyncRowSchema = z.object({
  id,
  tenant_id: id,
  location_id: nullableText,
  reference_type: mewsReferenceTypeSchema,
  reference_id: id,
  payload_json: nullableText,
  source_system: z.literal("mews"),
  synced_at: timestamp,
  reconciled_at: nullableText,
  created_at: timestamp,
}).transform((row) => ({
  id: row.id,
  tenantId: row.tenant_id,
  locationId: row.location_id,
  referenceType: row.reference_type,
  referenceId: row.reference_id,
  payloadJson: row.payload_json,
  sourceSystem: row.source_system,
  syncedAt: row.synced_at,
  reconciledAt: row.reconciled_at,
  createdAt: row.created_at,
}));
export type MewsReferenceSyncContract = z.output<typeof mewsReferenceSyncRowSchema>;

// ---------------------------------------------------------------------------
// COW-33 media registry extension
// ---------------------------------------------------------------------------

/** Explicit actions recorded in media_revisions. */
export const mediaActionSchema = z.enum([
  "create_new",
  "link_existing",
  "replace",
  "retire",
  "set_placement",
  "remove_placement",
]);
export type MediaAction = z.infer<typeof mediaActionSchema>;

/** Placement kinds. The database column stays free text; Zod owns the values. */
export const mediaPlacementTypeSchema = z.enum([
  "gallery",
  "hero",
  "icon",
  "hotspot",
  "document",
]);
export type MediaPlacementType = z.infer<typeof mediaPlacementTypeSchema>;

const tagsText = z.string()
  .refine((value) => {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) && parsed.every((item) => typeof item === "string");
    } catch {
      return false;
    }
  }, "tags must be a JSON array of strings")
  .transform((value) => JSON.parse(value) as string[]);

export const mediaAssetMetadataRowSchema = z.object({
  media_asset_id: id,
  tenant_id: id,
  description: nullableText,
  caption: nullableText,
  tags: tagsText.nullable(),
  attribution: nullableText,
  status: z.enum(["active", "retired"]),
  current_version_id: nullableText,
  created_at: timestamp,
  updated_at: timestamp,
}).transform((row) => ({
  mediaAssetId: row.media_asset_id,
  tenantId: row.tenant_id,
  description: row.description,
  caption: row.caption,
  tags: row.tags,
  attribution: row.attribution,
  status: row.status,
  currentVersionId: row.current_version_id,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
}));
export type MediaAssetMetadataContract = z.output<typeof mediaAssetMetadataRowSchema>;

export const mediaVersionFileRowSchema = z.object({
  version_id: id,
  tenant_id: id,
  media_asset_id: id,
  cloudinary_public_id: nullableText,
  cloudinary_version: nullableText,
  sha256: nullableText,
  byte_size: z.number().int().nullable(),
  mime_type: nullableText,
  created_at: timestamp,
}).transform((row) => ({
  versionId: row.version_id,
  tenantId: row.tenant_id,
  mediaAssetId: row.media_asset_id,
  cloudinaryPublicId: row.cloudinary_public_id,
  cloudinaryVersion: row.cloudinary_version,
  sha256: row.sha256,
  byteSize: row.byte_size,
  mimeType: row.mime_type,
  createdAt: row.created_at,
}));
export type MediaVersionFileContract = z.output<typeof mediaVersionFileRowSchema>;

export const mediaPlacementRowSchema = z.object({
  id,
  tenant_id: id,
  media_asset_id: id,
  target_table: id,
  target_id: id,
  placement_type: mediaPlacementTypeSchema,
  alt_text_override: nullableText,
  caption_override: nullableText,
  description_override: nullableText,
  display_order: z.number().int(),
  created_at: timestamp,
  updated_at: timestamp,
}).transform((row) => ({
  id: row.id,
  tenantId: row.tenant_id,
  mediaAssetId: row.media_asset_id,
  targetTable: row.target_table,
  targetId: row.target_id,
  placementType: row.placement_type,
  altTextOverride: row.alt_text_override,
  captionOverride: row.caption_override,
  descriptionOverride: row.description_override,
  displayOrder: row.display_order,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
}));
export type MediaPlacementContract = z.output<typeof mediaPlacementRowSchema>;

export const mediaRevisionRowSchema = z.object({
  id,
  tenant_id: id,
  media_asset_id: id,
  action: mediaActionSchema,
  from_version_id: nullableText,
  to_version_id: nullableText,
  target_table: nullableText,
  target_id: nullableText,
  actor: nullableText,
  note: nullableText,
  metadata_json: nullableText,
  created_at: timestamp,
}).transform((row) => ({
  id: row.id,
  tenantId: row.tenant_id,
  mediaAssetId: row.media_asset_id,
  action: row.action,
  fromVersionId: row.from_version_id,
  toVersionId: row.to_version_id,
  targetTable: row.target_table,
  targetId: row.target_id,
  actor: row.actor,
  note: row.note,
  metadataJson: row.metadata_json,
  createdAt: row.created_at,
}));
export type MediaRevisionContract = z.output<typeof mediaRevisionRowSchema>;

/** Joined current-version view returned by the media registry service. */
export const mediaAssetViewRowSchema = z.object({
  media_id: id,
  tenant_id: id,
  location_id: nullableText,
  kind: id,
  original_filename: nullableText,
  description: nullableText,
  caption: nullableText,
  tags: tagsText.nullable(),
  attribution: nullableText,
  status: z.enum(["active", "retired"]).nullable(),
  current_version_id: nullableText,
  version: z.number().int().nullable(),
  cloudinary_public_id: nullableText,
  cloudinary_version: nullableText,
  sha256: nullableText,
  byte_size: z.number().int().nullable(),
  mime_type: nullableText,
}).transform((row) => ({
  mediaId: row.media_id,
  tenantId: row.tenant_id,
  locationId: row.location_id,
  kind: row.kind,
  originalFilename: row.original_filename,
  description: row.description,
  caption: row.caption,
  tags: row.tags,
  attribution: row.attribution,
  status: row.status,
  currentVersionId: row.current_version_id,
  version: row.version,
  cloudinaryPublicId: row.cloudinary_public_id,
  cloudinaryVersion: row.cloudinary_version,
  sha256: row.sha256,
  byteSize: row.byte_size,
  mimeType: row.mime_type,
}));
export type MediaAssetView = z.output<typeof mediaAssetViewRowSchema>;

/** Room gallery placement joined to its current media version metadata. */
export const roomGalleryRowSchema = z.object({
  placement_id: id,
  media_asset_id: id,
  display_order: z.number().int(),
  original_filename: nullableText,
  source_url: nullableText,
  source_asset_id: nullableText,
  excluded: flag,
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  alt_text: nullableText,
  caption: nullableText,
  description: nullableText,
  tags: tagsText.nullable(),
  current_version_id: nullableText,
  cloudinary_public_id: nullableText,
  cloudinary_version: nullableText,
  sha256: nullableText,
}).transform((row) => ({
  placementId: row.placement_id,
  mediaAssetId: row.media_asset_id,
  displayOrder: row.display_order,
  originalFilename: row.original_filename,
  sourceUrl: row.source_url,
  sourceAssetId: row.source_asset_id,
  excluded: row.excluded,
  width: row.width,
  height: row.height,
  altText: row.alt_text,
  caption: row.caption,
  description: row.description,
  tags: row.tags,
  currentVersionId: row.current_version_id,
  cloudinaryPublicId: row.cloudinary_public_id,
  cloudinaryVersion: row.cloudinary_version,
  sha256: row.sha256,
}));
export type RoomGalleryRow = z.output<typeof roomGalleryRowSchema>;

// ---------------------------------------------------------------------------
// COW-34 durable hotspot mappings
// ---------------------------------------------------------------------------

const optionalCoordinate = z.number().min(0).max(1);
const orientation = z.number().int().min(1).max(8);

export const mediaVersionFingerprintRowSchema = z.object({
  version_id: id,
  tenant_id: id,
  media_asset_id: id,
  sha256: nullableText,
  phash: nullableText,
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  exif_orientation: orientation,
  created_at: timestamp,
}).transform((row) => ({
  versionId: row.version_id,
  tenantId: row.tenant_id,
  mediaAssetId: row.media_asset_id,
  sha256: row.sha256,
  phash: row.phash,
  width: row.width,
  height: row.height,
  exifOrientation: row.exif_orientation,
  createdAt: row.created_at,
}));
export type MediaVersionFingerprintRow = z.output<typeof mediaVersionFingerprintRowSchema>;

export const photoHotspotMappingRowSchema = z.object({
  id,
  tenant_id: id,
  media_asset_id: id,
  placement_id: nullableText,
  target_table: nullableText,
  target_id: nullableText,
  amenity_id: id,
  source_x: optionalCoordinate,
  source_y: optionalCoordinate,
  source_version_id: id,
  source_width: z.number().int().nullable(),
  source_height: z.number().int().nullable(),
  exif_orientation: orientation,
  crop_left: z.number().nullable(),
  crop_top: z.number().nullable(),
  crop_width: z.number().nullable(),
  crop_height: z.number().nullable(),
  display_order: z.number().int(),
  status: z.enum(["draft", "published"]),
  review_state: z.enum(["none", "pending", "approved"]),
  review_reason: nullableText,
  derived_from: nullableText,
  duplicate_of: nullableText,
  created_at: timestamp,
  updated_at: timestamp,
}).transform((row) => ({
  id: row.id,
  tenantId: row.tenant_id,
  mediaAssetId: row.media_asset_id,
  placementId: row.placement_id,
  targetTable: row.target_table,
  targetId: row.target_id,
  amenityId: row.amenity_id,
  sourceX: row.source_x,
  sourceY: row.source_y,
  sourceVersionId: row.source_version_id,
  sourceWidth: row.source_width,
  sourceHeight: row.source_height,
  exifOrientation: row.exif_orientation,
  cropLeft: row.crop_left,
  cropTop: row.crop_top,
  cropWidth: row.crop_width,
  cropHeight: row.crop_height,
  displayOrder: row.display_order,
  status: row.status,
  reviewState: row.review_state,
  reviewReason: row.review_reason,
  derivedFrom: row.derived_from,
  duplicateOf: row.duplicate_of,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
}));
export type PhotoHotspotMappingRow = z.output<typeof photoHotspotMappingRowSchema>;

/** Revision snapshots store the transformed row, not the raw D1 shape. */
export const photoHotspotMappingSnapshotSchema = z.object({
  id,
  tenantId: id,
  mediaAssetId: id,
  placementId: nullableText,
  targetTable: nullableText,
  targetId: nullableText,
  amenityId: id,
  sourceX: z.number().min(0).max(1),
  sourceY: z.number().min(0).max(1),
  sourceVersionId: id,
  sourceWidth: z.number().int().nullable(),
  sourceHeight: z.number().int().nullable(),
  exifOrientation: orientation,
  cropLeft: z.number().nullable(),
  cropTop: z.number().nullable(),
  cropWidth: z.number().nullable(),
  cropHeight: z.number().nullable(),
  displayOrder: z.number().int(),
  status: z.enum(["draft", "published"]),
  reviewState: z.enum(["none", "pending", "approved"]),
  reviewReason: nullableText,
  derivedFrom: nullableText,
  duplicateOf: nullableText,
  createdAt: timestamp,
  updatedAt: timestamp,
});

export const photoHotspotMappingRevisionRowSchema = z.object({
  id,
  tenant_id: id,
  mapping_id: id,
  media_asset_id: id,
  from_version_id: nullableText,
  to_version_id: id,
  action: z.enum(["create", "carry", "remap", "review", "publish", "rollback"]),
  snapshot_json: z.string().min(1).refine((value) => {
    try { JSON.parse(value); return true; } catch { return false; }
  }, "snapshot_json must be valid JSON"),
  actor: nullableText,
  note: nullableText,
  created_at: timestamp,
}).transform((row) => ({
  id: row.id,
  tenantId: row.tenant_id,
  mappingId: row.mapping_id,
  mediaAssetId: row.media_asset_id,
  fromVersionId: row.from_version_id,
  toVersionId: row.to_version_id,
  action: row.action,
  snapshotJson: row.snapshot_json,
  actor: row.actor,
  note: row.note,
  createdAt: row.created_at,
}));
export type PhotoHotspotMappingRevisionRow = z.output<typeof photoHotspotMappingRevisionRowSchema>;

