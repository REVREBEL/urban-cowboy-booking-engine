import { imgUrl } from "@lib/formatting/format";
import { getRoomImagesByRoomId } from "./roomImagePlaceholders";
import { roomTypeGroupName } from "./roomTypeGroups";
import { buildRoomCardPills } from "./roomCardPills";
import { photoSourceFromUrl, selectPhotoImages, type PhotoSource } from "./photoGalleries";
import type { Feature, JourneyRoom } from "./cmsTour";
import type { RoomType, ShapedRoom } from "@/types/mews";
import type { RoomTypeCmsGallery } from "@/types/room-type-cms";
import type { CmsRoomAmenity } from "@/types/photo-hotspot-cms";

function verifiedFeatures(room: ShapedRoom): Feature[] {
  const flags = room.merchandising?.features;
  if (!flags) return [];
  const features: Feature[] = [];
  if (flags.indoorTub) features.push("indoor-tub");
  if (flags.outdoorSoak) features.push("outdoor-tub");
  if (flags.fireplace) features.push("fireplace");
  if (flags.scenicView) features.push("view");
  if (flags.separateLivingRoom || flags.fullKitchen) features.push("gather");
  if (flags.privateDeck) features.push("balcony");
  return features;
}

export function toPhotoTourRoom(
  room: ShapedRoom,
  imageBaseUrl: string,
  gallery?: RoomTypeCmsGallery,
  source: PhotoSource = photoSourceFromUrl(),
  cmsAmenities?: CmsRoomAmenity[],
): JourneyRoom {
  const merchandising = room.merchandising;
  const group = merchandising?.roomTypeGroupKey ?? "other";
  const mewsImages = room.imageIds
    .map((image) => imgUrl(imageBaseUrl, image, 1600))
    .filter((image): image is string => Boolean(image));
  const fallbackImages = getRoomImagesByRoomId(merchandising?.key ?? "");
  const { images: displayImages, photoSource } = selectPhotoImages(mewsImages, gallery, source);
  return {
    id: room.roomTypeId,
    name: room.name,
    building: roomTypeGroupName(group),
    eyebrow: roomTypeGroupName(group),
    tagline: merchandising?.cardTagline ?? "",
    description: room.cmsLongDescription ?? room.description,
    basePrice: room.rates[0]?.perNightGross ?? 0,
    squareFeet: 0,
    bedType: room.normalBedCount === 1 ? "1 bed" : `${room.normalBedCount} beds`,
    maxGuests: room.capacity,
    dogFriendly: merchandising?.dogPolicy === "allowed",
    adultsOnly: merchandising?.agePolicy === "adultsOnly21",
    quiet: 3,
    features: verifiedFeatures(room),
    highlights: buildRoomCardPills(room).map((pill) => pill.label),
    cmsAmenities,
    images: displayImages.length ? displayImages : fallbackImages,
    photoSource,
    isMock: false,
  };
}

export function toDetailRoom(
  room: ShapedRoom,
  imageBaseUrl: string,
  gallery?: RoomTypeCmsGallery,
  source: PhotoSource = photoSourceFromUrl(),
): RoomType {
  const merchandising = room.merchandising;
  const roomTypeGroupKey = merchandising?.roomTypeGroupKey ?? "other";
  const groupName = roomTypeGroupName(roomTypeGroupKey);
  const tags = buildRoomCardPills(room).map((pill) => pill.label);
  const mewsImages = room.imageIds
    .map((imageId) => imgUrl(imageBaseUrl, imageId, 1600))
    .filter((image): image is string => Boolean(image));
  const fallbackImages = getRoomImagesByRoomId(merchandising?.key ?? "");
  const { images: displayImages } = selectPhotoImages(mewsImages, gallery, source);
  const soakType: RoomType["soakType"] = merchandising?.features.outdoorSoak
    ? "outdoor-cedar-tub"
    : merchandising?.features.fireplace
      ? "copper-tub-fireplace"
      : "clawfoot-window";

  return {
    id: room.roomTypeId,
    buildingId: roomTypeGroupKey,
    buildingName: groupName,
    name: room.name,
    eyebrow: groupName,
    tagline: merchandising?.cardTagline || "Stay a little differently",
    description: room.cmsShortDescription ?? room.description,
    longDescription: room.cmsLongDescription ?? room.description,
    basePrice: room.rates[0]?.perNightGross ?? room.fromGross ?? 0,
    squareFeet: 0,
    bedType: room.normalBedCount > 1 ? `${room.normalBedCount} beds` : "1 bed",
    maxGuests: room.capacity,
    isDogFriendly: merchandising?.dogPolicy === "allowed",
    ageRestricted21: merchandising?.agePolicy === "adultsOnly21",
    soakType,
    soakHighlight: tags[0] || "Private bathing experience",
    images: displayImages.length ? displayImages : fallbackImages,
    features: tags,
    tags,
  };
}
