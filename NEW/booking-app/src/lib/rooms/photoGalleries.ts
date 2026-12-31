import { isStudioRoute } from "@lib/api/transport";
import type { RoomTypeCmsGallery, RoomTypeCmsGalleryMap } from "@/types/room-type-cms";

const STUDIO_GALLERY_IDS: Record<string, string> = {
  "demo-alpine": "9cbb022a-742f-4abe-9586-b10600706caf",
  "demo-forest": "38cebace-6f26-47fd-b7e0-b1f1012d30a6",
  "demo-opa-cabin": "a2230bdd-1770-41b6-8932-b202001df350",
  "demo-cabin": "e90c2a72-1cf8-4246-84d7-b10600706caf",
};

export type PhotoSource = "editorial" | "mews";

export function studioEditorialRoomTypeId(roomTypeId: string): string {
  return isStudioRoute() ? (STUDIO_GALLERY_IDS[roomTypeId] ?? roomTypeId) : roomTypeId;
}

export function photoSourceFromUrl(): PhotoSource {
  if (typeof window === "undefined") return "editorial";
  return new URLSearchParams(window.location.search).get("photoSource") === "mews"
    ? "mews"
    : "editorial";
}

export function selectPhotoImages(
  mewsImages: readonly string[],
  gallery: RoomTypeCmsGallery | undefined,
  source: PhotoSource,
): { images: string[]; photoSource: "editorial" | "mews" | "fallback" } {
  if (source === "editorial" && gallery?.images.length) {
    return { images: gallery.images, photoSource: "editorial" };
  }
  if (mewsImages.length) {
    return { images: [...mewsImages], photoSource: "mews" };
  }
  return { images: [], photoSource: "fallback" };
}

export function photoGalleryForRoom(
  roomTypeId: string,
  map: RoomTypeCmsGalleryMap,
  studio = isStudioRoute(),
): RoomTypeCmsGallery | undefined {
  return map[roomTypeId] ?? (studio ? map[STUDIO_GALLERY_IDS[roomTypeId]] : undefined);
}
