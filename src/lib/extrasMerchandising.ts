/**
 * COW-158 Extras and Upgrades merchandising resolution.
 *
 * This module is the single presentation contract for canonical D1 extras:
 * name resolution, media selection, deterministic ordering, property scoping,
 * quantity policy and Mews product binding.
 *
 * Authority boundary: Mews owns product identity, price, charging mode and
 * availability. D1 supplies editorial copy, ordering, property assignments,
 * quantity caps and a stable Mews product reference. Nothing here computes or
 * overrides a price; a merchandised extra without a live Mews product is still
 * "unbound", not bookable.
 */
import type {
  ExtraContract,
  LocationExtraContract,
  UpgradeContract,
} from "../types/d1-contracts";

// ---------------------------------------------------------------------------
// Name and copy resolution
// ---------------------------------------------------------------------------

function nonBlank(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/**
 * Guest-facing name. `item_name` is the merchandised menu label; `name` is the
 * underlying product name. Never return an empty title, and never invent one.
 */
export function resolveExtraName(extra: Pick<ExtraContract, "id" | "name" | "itemName">): string {
  return nonBlank(extra.itemName) ?? nonBlank(extra.name) ?? extra.id;
}

/** Stable editorial key; falls back to the row id, never to a Mews id. */
export function resolveExtraSlug(
  extra: Pick<ExtraContract, "id" | "slug">,
): string {
  return nonBlank(extra.slug) ?? extra.id;
}

export type ExtraCopyContext = "card" | "detail";

/**
 * Card copy prefers the short description; detail copy prefers the long one.
 * Each falls back to the other so a partially authored row still reads.
 */
export function resolveExtraDescription(
  extra: Pick<ExtraContract, "shortDescription" | "longDescription">,
  context: ExtraCopyContext,
): string | null {
  const short = nonBlank(extra.shortDescription);
  const long = nonBlank(extra.longDescription);
  return context === "card" ? short ?? long : long ?? short;
}

// ---------------------------------------------------------------------------
// Ordering
// ---------------------------------------------------------------------------

/**
 * Deterministic merchandising order: explicit sort_order first, then the
 * resolved display name, then the stable row id. Never depends on insertion or
 * created_at, so two properties with the same sort values cannot reorder
 * between requests.
 */
export function compareExtras(
  a: Pick<ExtraContract, "id" | "name" | "itemName" | "sortOrder">,
  b: Pick<ExtraContract, "id" | "name" | "itemName" | "sortOrder">,
): number {
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
  const byName = resolveExtraName(a).localeCompare(resolveExtraName(b), "en", {
    sensitivity: "base",
  });
  return byName !== 0 ? byName : a.id.localeCompare(b.id);
}

export function orderExtras<T extends Pick<ExtraContract, "id" | "name" | "itemName" | "sortOrder">>(
  extras: readonly T[],
): T[] {
  return [...extras].sort(compareExtras);
}

/** Upgrades order by operator priority (desc), then name, then id. */
export function orderUpgrades<T extends Pick<UpgradeContract, "id" | "name" | "priority">>(
  upgrades: readonly T[],
): T[] {
  return [...upgrades].sort(
    (a, b) =>
      b.priority - a.priority ||
      a.name.localeCompare(b.name, "en", { sensitivity: "base" }) ||
      a.id.localeCompare(b.id),
  );
}

// ---------------------------------------------------------------------------
// Property scoping
// ---------------------------------------------------------------------------

/**
 * Property assignment contract: no assignment rows means the extra is
 * tenant-wide; one or more rows means it is available only at those
 * properties. Assignments are editorial scope, never Mews availability.
 */
export function extraLocationIds(
  assignments: readonly Pick<LocationExtraContract, "extraId" | "locationId">[],
  extraId: string,
): string[] {
  return [
    ...new Set(
      assignments
        .filter((assignment) => assignment.extraId === extraId)
        .map((assignment) => assignment.locationId),
    ),
  ].sort();
}

export function isExtraAvailableAt(
  assignments: readonly Pick<LocationExtraContract, "extraId" | "locationId">[],
  extraId: string,
  locationId: string | null | undefined,
): boolean {
  const assigned = extraLocationIds(assignments, extraId);
  if (!assigned.length) return true;
  if (!locationId) return true;
  return assigned.includes(locationId);
}

/** A direct location column, as upgrades use, with NULL meaning tenant-wide. */
export function isUpgradeAvailableAt(
  upgrade: Pick<UpgradeContract, "locationId">,
  locationId: string | null | undefined,
): boolean {
  if (!upgrade.locationId) return true;
  if (!locationId) return true;
  return upgrade.locationId === locationId;
}

// ---------------------------------------------------------------------------
// Quantity policy
// ---------------------------------------------------------------------------

export interface ExtraQuantityPolicy {
  /** Whether the guest may request more than one unit. */
  enabled: boolean;
  /** Request ceiling for one Mews product, per room per stay. Always >= 1. */
  cap: number;
}

/**
 * Conservative quantity normalization pending the owner-approved contract.
 *
 * Mews books a Mews product at most once: the Distributor API takes
 * `ProductIds` as a set, so a requested quantity can never be a priced or
 * booked quantity. A cap therefore only describes an operations request and
 * is enabled only when the operator explicitly enabled it AND set a cap above
 * one. A missing, zero or negative cap resolves to exactly one unit.
 */
export function normalizeExtraQuantity(
  extra: Pick<ExtraContract, "enableQuantity" | "quantityCap">,
): ExtraQuantityPolicy {
  const cap = extra.quantityCap == null ? 0 : Math.trunc(extra.quantityCap);
  const enabled = extra.enableQuantity === true && cap > 1;
  return { enabled, cap: enabled ? cap : 1 };
}

/** Clamp a guest request into the normalized 1..cap range. */
export function clampRequestedUnits(
  policy: ExtraQuantityPolicy,
  requested: number | string | null | undefined,
): number {
  const numeric =
    typeof requested === "string" ? (requested.trim() ? Number(requested) : null) : requested;
  const value =
    numeric == null || !Number.isFinite(numeric) ? 1 : Math.trunc(numeric);
  return Math.min(Math.max(value, 1), Math.max(policy.cap, 1));
}

// ---------------------------------------------------------------------------
// Mews product references
// ---------------------------------------------------------------------------

export function mewsProductIdOf(
  extra: Pick<ExtraContract, "mewsProductId">,
): string | null {
  return nonBlank(extra.mewsProductId);
}

/**
 * Group merchandising rows by Mews product. Several cards may intentionally
 * alias one product; they are presentation alternatives, not additional
 * bookable units. Unbound rows are returned separately and stay non-bookable.
 */
export function groupExtrasByMewsProduct<T extends Pick<ExtraContract, "id" | "mewsProductId">>(
  extras: readonly T[],
): { bound: Map<string, T[]>; unbound: T[] } {
  const bound = new Map<string, T[]>();
  const unbound: T[] = [];
  for (const extra of extras) {
    const productId = mewsProductIdOf(extra);
    if (!productId) {
      unbound.push(extra);
      continue;
    }
    const group = bound.get(productId) ?? [];
    group.push(extra);
    bound.set(productId, group);
  }
  return { bound, unbound };
}

/**
 * Pick one merchandising card for a Mews product: the preferred card when it
 * is bound to that product, otherwise the first in deterministic order.
 */
export function resolveExtraForMewsProduct<T extends Pick<ExtraContract, "id" | "name" | "itemName" | "sortOrder" | "mewsProductId"> & { status?: ExtraContract["status"] }>(
  extras: readonly T[],
  productId: string,
  preferredExtraId?: string | null,
): T | null {
  const candidates = extras.filter(
    (extra) =>
      mewsProductIdOf(extra) === productId &&
      // Published-only when the caller's rows carry a status; preview tooling
      // that intentionally lists drafts omits it.
      (extra.status === undefined || extra.status === "published"),
  );
  if (!candidates.length) return null;
  const preferred = preferredExtraId
    ? candidates.find((extra) => extra.id === preferredExtraId)
    : undefined;
  return preferred ?? orderExtras(candidates)[0] ?? null;
}

/**
 * Guard for anything read from D1 that claims to be a merchandising payload:
 * price/availability-shaped fields are a Mews-authority break.
 */
const MEWS_AUTHORITY_FIELDS = [
  "price",
  "amount",
  "total",
  "gross",
  "net",
  "tax",
  "currency",
  "available",
  "availability",
  "inventory",
  "restriction",
  "restrictions",
  "minNights",
  "min_nights",
] as const;

export function findMewsAuthorityFields(
  record: Record<string, unknown>,
): string[] {
  return MEWS_AUTHORITY_FIELDS.filter((field) => record[field] !== undefined);
}

// ---------------------------------------------------------------------------
// Media resolution
// ---------------------------------------------------------------------------

export interface ExtraMediaPlacement {
  mediaAssetId: string;
  placementType: string;
  displayOrder: number;
  altTextOverride?: string | null;
  captionOverride?: string | null;
  descriptionOverride?: string | null;
  excluded?: boolean;
}

export interface ResolvedExtraMedia {
  mediaAssetId: string;
  placementType: string | null;
  altText: string | null;
  caption: string | null;
  description: string | null;
  source: "placement" | "icon";
}

/**
 * Media contract: an ordered, non-excluded placement for the extra wins; the
 * canonical icon asset is the fallback. Asset identity only - URL building
 * stays with the media registry.
 */
export function resolveExtraMedia(
  extra: Pick<ExtraContract, "id" | "iconMediaAssetId">,
  placements: readonly ExtraMediaPlacement[],
): ResolvedExtraMedia | null {
  const eligible = placements
    .filter((placement) => !placement.excluded)
    .sort(
      (a, b) =>
        a.displayOrder - b.displayOrder ||
        a.placementType.localeCompare(b.placementType) ||
        a.mediaAssetId.localeCompare(b.mediaAssetId),
    );
  const placement = eligible[0];
  if (placement) {
    return {
      mediaAssetId: placement.mediaAssetId,
      placementType: placement.placementType,
      altText: nonBlank(placement.altTextOverride),
      caption: nonBlank(placement.captionOverride),
      description: nonBlank(placement.descriptionOverride),
      source: "placement",
    };
  }
  const icon = nonBlank(extra.iconMediaAssetId);
  return icon
    ? {
        mediaAssetId: icon,
        placementType: null,
        altText: null,
        caption: null,
        description: null,
        source: "icon",
      }
    : null;
}

// ---------------------------------------------------------------------------
// Combined view
// ---------------------------------------------------------------------------

export interface MerchandisedExtra {
  id: string;
  name: string;
  slug: string;
  shortDescription: string | null;
  longDescription: string | null;
  mewsProductId: string | null;
  /** Mews product is required before the row can enter the booking flow. */
  bookable: boolean;
  sortOrder: number;
  status: ExtraContract["status"];
  locationIds: string[];
  tenantWide: boolean;
  quantity: ExtraQuantityPolicy;
  media: ResolvedExtraMedia | null;
  extra: ExtraContract;
}

export function merchandiseExtra(
  extra: ExtraContract,
  context: {
    assignments?: readonly Pick<LocationExtraContract, "extraId" | "locationId">[];
    placements?: readonly ExtraMediaPlacement[];
  } = {},
): MerchandisedExtra {
  const locationIds = extraLocationIds(context.assignments ?? [], extra.id);
  const mewsProductId = mewsProductIdOf(extra);
  return {
    id: extra.id,
    name: resolveExtraName(extra),
    slug: resolveExtraSlug(extra),
    shortDescription: resolveExtraDescription(extra, "card"),
    longDescription: resolveExtraDescription(extra, "detail"),
    mewsProductId,
    bookable: mewsProductId !== null,
    sortOrder: extra.sortOrder,
    status: extra.status,
    locationIds,
    tenantWide: locationIds.length === 0,
    quantity: normalizeExtraQuantity(extra),
    media: resolveExtraMedia(extra, context.placements ?? []),
    extra,
  };
}

/**
 * The guest/admin list view: published rows only, scoped to one property when
 * given, in merchandising order. Drafts and archives never leak into it.
 */
export function merchandiseExtras(
  extras: readonly ExtraContract[],
  context: {
    assignments?: readonly Pick<LocationExtraContract, "extraId" | "locationId">[];
    placements?: readonly ExtraMediaPlacement[];
    locationId?: string | null;
    statuses?: readonly ExtraContract["status"][];
  } = {},
): MerchandisedExtra[] {
  const statuses = context.statuses ?? (["published"] as const);
  return orderExtras(
    extras.filter(
      (extra) =>
        statuses.includes(extra.status) &&
        isExtraAvailableAt(context.assignments ?? [], extra.id, context.locationId),
    ),
  ).map((extra) =>
    merchandiseExtra(extra, {
      assignments: context.assignments,
      placements: context.placements,
    }),
  );
}
