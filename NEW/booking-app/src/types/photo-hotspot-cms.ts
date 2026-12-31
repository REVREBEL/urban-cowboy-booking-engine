export interface CmsRoomAmenity {
  id: string;
  name: string;
  shortName: string;
  shortDescription: string | null;
  longDescription: string | null;
  iconPath: string | null;
  imageUrl?: string | null;
  restricted?: boolean;
}

export type RoomTypeCmsAmenityMap = Record<string, CmsRoomAmenity[]>;

export interface CmsPhotoHotspot {
  id: string;
  amenityId: string;
  photoKey: string;
  x: number;
  y: number;
  order: number;
}

export type CmsPhotoHotspotMap = Record<string, CmsPhotoHotspot[]>;
export type CmsPhotoHotspotMapByRoom = Record<string, CmsPhotoHotspotMap>;
