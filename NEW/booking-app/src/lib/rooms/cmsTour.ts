import { cmsPhotoKeys } from "./cmsPhotoHotspots";
import { tourIconForTitle, type TourIconName } from "./tourIconFallback";
import type { CmsPhotoHotspotMap, CmsRoomAmenity } from "@/types/photo-hotspot-cms";

export type Feature =
  | "indoor-tub"
  | "outdoor-tub"
  | "fireplace"
  | "view"
  | "gather"
  | "balcony"
  | "accessible";

export interface JourneyRoom {
  id: string;
  name: string;
  building: string;
  eyebrow: string;
  tagline: string;
  description: string;
  basePrice: number;
  squareFeet: number;
  bedType: string;
  maxGuests: number;
  dogFriendly: boolean;
  adultsOnly: boolean;
  quiet: number;
  features: Feature[];
  highlights: string[];
  cmsAmenities?: CmsRoomAmenity[];
  images: string[];
  photoSource?: "editorial" | "mews" | "fallback";
  isMock: boolean;
}

export interface PhotoHighlight {
  id: string;
  x: number;
  y: number;
  title: string;
  note: string;
  icon: TourIconName;
  amenityId?: string;
  iconPath?: string | null;
  imageUrl?: string | null;
  longNote?: string;
}

export const FEATURE_LABEL: Record<Feature, string> = {
  "indoor-tub": "Tub by the window",
  "outdoor-tub": "Soak outside",
  fireplace: "Fire or wood stove",
  view: "Big views",
  gather: "Space to gather",
  balcony: "Private deck",
  accessible: "Step-free access",
};

export function cmsHighlightsForPhoto(
  imageUrl: string,
  amenities: readonly CmsRoomAmenity[],
  hotspots: CmsPhotoHotspotMap,
): PhotoHighlight[] {
  const photoHotspots = [
    ...new Map(
      cmsPhotoKeys(imageUrl)
        .flatMap((key) => hotspots[key] ?? [])
        .map((hotspot) => [hotspot.id, hotspot] as const),
    ).values(),
  ];
  if (photoHotspots.length === 0 || amenities.length === 0) return [];
  const byId = new Map(amenities.map((amenity) => [amenity.id, amenity]));
  return photoHotspots.flatMap((hotspot) => {
    const amenity = byId.get(hotspot.amenityId);
    if (!amenity) return [];
    return [
      {
        id: hotspot.id,
        amenityId: amenity.id,
        x: hotspot.x,
        y: hotspot.y,
        title: amenity.shortName,
        note: amenity.shortDescription ?? amenity.name,
        longNote: amenity.longDescription ?? amenity.shortDescription ?? amenity.name,
        icon: tourIconForTitle(amenity.name),
        iconPath: amenity.iconPath,
        imageUrl: amenity.imageUrl,
      },
    ];
  });
}

export function roomAmenities(
  room: JourneyRoom,
  hotspotAmenityIds?: ReadonlySet<string>,
): Array<{
  id?: string;
  title: string;
  icon: TourIconName;
  iconPath?: string | null;
  imageUrl?: string | null;
  note?: string | null;
  longNote?: string | null;
}> {
  if (room.cmsAmenities) {
    return room.cmsAmenities
      .filter((amenity) => amenity.restricted !== true || hotspotAmenityIds?.has(amenity.id) === true)
      .map((amenity) => ({
        id: amenity.id,
        title: amenity.shortName,
        icon: tourIconForTitle(amenity.name),
        iconPath: amenity.iconPath,
        imageUrl: amenity.imageUrl,
        note: amenity.shortDescription,
        longNote: amenity.longDescription,
      }));
  }
  return room.highlights.map((title) => ({ title, icon: tourIconForTitle(title) }));
}
