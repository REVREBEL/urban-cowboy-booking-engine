import type { ShapedRoom } from "@/types/mews";
import type { RoomType } from "@/types";
import { imgUrl } from "@/lib/format";
import { ROOM_IMAGE_ASSETS } from "@/data/roomImagePlaceholders";
import { roomTypeGroupName } from "@/data/roomTypeGroups";
import { roomDetailTags } from "@/lib/roomTags";

/** Adapt the canonical availability room to the existing room-detail modal. */
export function toStudioRoom(room: ShapedRoom, imageBaseUrl: string): RoomType {
  const merchandising = room.merchandising;
  const roomTypeGroupKey = merchandising?.roomTypeGroupKey ?? "other";
  const groupName = roomTypeGroupName(roomTypeGroupKey);
  const tags = roomDetailTags(merchandising).map((tag) => tag.label);
  const images = room.imageIds
    .map((imageId) => imgUrl(imageBaseUrl, imageId, 1600))
    .filter((image): image is string => Boolean(image));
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
    images: images.length ? images : [ROOM_IMAGE_ASSETS.ALPINE_BATHING_SUITE],
    features: tags,
    tags,
  };
}
