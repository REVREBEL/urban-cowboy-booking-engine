import type {
  CmsPhotoHotspotMap,
  CmsPhotoHotspotMapByRoom,
  RoomTypeCmsAmenityMap,
} from "./photo-hotspot-cms";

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

export interface RoomTypeCmsGallery {
  roomTypeId: string;
  images: string[];
}

export type RoomTypeCmsGalleryMap = Record<string, RoomTypeCmsGallery>;

export interface GuestRoomContent {
  fetchedAt?: number;
  generatedAt?: string;
  stale?: boolean;
  amenitySource?: string;
  reviews: RoomTypeCmsReviewMap;
  descriptions: RoomTypeCmsDescriptionMap;
  galleries: RoomTypeCmsGalleryMap;
  amenities: RoomTypeCmsAmenityMap;
  hotspots: CmsPhotoHotspotMap;
  hotspotsByRoom?: CmsPhotoHotspotMapByRoom;
  hotspotSourceCount?: number;
}
