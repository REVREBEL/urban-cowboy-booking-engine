import type { RoomTypeGroupKey } from "./accommodations";

export interface BuildingPolicyCms {
  id: string;
  name: string;
  slug: string | null;
}

export interface BuildingCms {
  id: string;
  groupKey: RoomTypeGroupKey;
  name: string;
  slug: string;
  // Legacy Webflow guest-contract field name. The D1 column and the editor
  // payload call this `subheadline`; adapters map subheadline -> subheading.
  subheading: string | null;
  shortDescription: string | null;
  featureBenefits: string | null;
  /** Additive image fields; URLs resolve from canonical media placements in D1 mode. */
  heroImageUrl?: string | null;
  galleryImages?: string[] | null;
  iconUrl?: string | null;
  policy: BuildingPolicyCms[];
}

/** Legacy guest shape: at most one building per group key (first by sort order).
 * Kept for existing consumers; new pairing is additive via BuildingCmsGroups. */
export type BuildingCmsMap = Partial<Record<RoomTypeGroupKey, BuildingCms>>;

/** D02: a room-type group may relate to several physical buildings. Every
 * valid association is present here; nothing is discarded when a group has
 * more than one building. */
export type BuildingCmsGroups = Partial<Record<RoomTypeGroupKey, BuildingCms[]>>;
