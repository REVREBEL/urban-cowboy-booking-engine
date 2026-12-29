import type {
  CmsPhotoHotspotMap,
  CmsPhotoHotspotMapByRoom,
  RoomTypeCmsAmenityMap,
} from "./photo-hotspot-cms.ts";

export interface RoomTypeCmsReview {
  roomTypeId: string;
  quote: string;
  reviewer: string | null;
  source: string | null;
  sourceUrl: string | null;
  reviewDate: string | null;
}

export type RoomTypeCmsReviewMap = Record<string, RoomTypeCmsReview>;

export interface RoomTypeCmsDescription {
  roomTypeId: string;
  shortDescription: string | null;
  longDescription: string | null;
}

export type RoomTypeCmsDescriptionMap = Record<string, RoomTypeCmsDescription>;

/** Published room photographs, indexed by the stable Mews ID. */
export interface RoomTypeCmsGallery {
  roomTypeId: string;
  /** Ordered public image URLs (hero first, then gallery). */
  images: string[];
}

export type RoomTypeCmsGalleryMap = Record<string, RoomTypeCmsGallery>;

/** Published guest response assembled exclusively from canonical D1 content. */
export interface GuestRoomContent {
  fetchedAt: number;
  reviews: RoomTypeCmsReviewMap;
  descriptions: RoomTypeCmsDescriptionMap;
  galleries: RoomTypeCmsGalleryMap;
  amenities: RoomTypeCmsAmenityMap;
  hotspots: CmsPhotoHotspotMap;
  hotspotsByRoom?: CmsPhotoHotspotMapByRoom;
  hotspotSourceCount?: number;
}

