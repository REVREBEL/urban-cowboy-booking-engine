/**
 * Published D1 room amenities, keyed by stable Mews room-category identity.
 *
 * The D1 snapshot is immutable and only refreshed on publish/rollback, so a
 * draft edit can never reach a guest through this path. The optional read-error
 * callback lets callers fail closed rather than cache partial guest content.
 */
import type { Env } from "./mews/_lib.ts";
import type { GuestRoomContent } from "../src/types/room-type-cms.ts";
import type { CmsRoomAmenity, RoomTypeCmsAmenityMap } from "../src/types/photo-hotspot-cms.ts";
import { cmsIconUrl } from "../src/lib/cmsPhotoHotspots.ts";
import { getSnapshot } from "./published-snapshots.ts";
import { listPublishedRoomAmenitySlugs } from "./d1.ts";

const ICON_NAME = /^[a-z0-9_-]+\.svg$/i;

function iconPath(imagePath: string | null, imageName: string | null): string | null {
  const explicit = cmsIconUrl(imagePath);
  if (explicit) return explicit;
  const name = imageName?.trim();
  return name && ICON_NAME.test(name)
    ? cmsIconUrl(`assets/icons/icons-simple/${name}`)
    : null;
}

interface SnapshotAmenity {
  amenityId: string;
  name: string;
  shortName: string | null;
  shortDescription: string | null;
  longDescription: string | null;
  imagePath: string | null;
  imageName: string | null;
  displayOrder: number;
  excluded: boolean;
}

export async function applyPublishedAmenities(
  env: Env,
  tenantId: string | undefined,
  payload: GuestRoomContent,
  onReadError?: (error: unknown) => void,
): Promise<GuestRoomContent> {
  if (!env.DB || !tenantId?.trim()) {
    onReadError?.(new Error("d1_not_configured"));
    return { ...payload, amenities: {} };
  }
  let snapshot;
  let publishedRooms: Set<string>;
  try {
    [snapshot, publishedRooms] = await Promise.all([
      getSnapshot(env.DB, { tenantId }, "roomAmenities"),
      listPublishedRoomAmenitySlugs(env.DB, tenantId),
    ]);
  } catch (error) {
    console.warn("[publishedAmenities] published D1 read failed", error);
    onReadError?.(error);
    return { ...payload, amenities: {} };
  }
  if (!snapshot) {
    if (publishedRooms.size > 0) onReadError?.(new Error("d1_content_incomplete"));
    return { ...payload, amenities: {} };
  }

  let stored: unknown;
  try { stored = JSON.parse(snapshot.payloadJson); }
  catch {
    onReadError?.(new Error("invalid_room_amenities_snapshot"));
    return { ...payload, amenities: {} };
  }
  const records = (stored as { items?: { id: string; payload: Record<string, unknown> }[] } | null)?.items;
  if (!Array.isArray(records)) {
    onReadError?.(new Error("d1_content_incomplete"));
    return { ...payload, amenities: {} };
  }

  const overlay: RoomTypeCmsAmenityMap = {};
  for (const record of records) {
    const roomId = String(record.payload?.mewsRoomCategoryId ?? "");
    // Only rooms with an explicitly published assignment document are emitted.
    if (!roomId || record.payload?.migrated !== true) continue;
    const amenities = Array.isArray(record.payload?.amenities)
      ? record.payload.amenities as SnapshotAmenity[] : [];
    const mapped: CmsRoomAmenity[] = amenities
      .slice()
      .sort((a, b) => a.displayOrder - b.displayOrder || a.amenityId.localeCompare(b.amenityId))
      .map((amenity) => ({
        id: amenity.amenityId,
        name: amenity.name,
        shortName: amenity.shortName || amenity.name,
        shortDescription: amenity.shortDescription ?? null,
        longDescription: amenity.longDescription ?? null,
        iconPath: iconPath(amenity.imagePath, amenity.imageName),
        imageUrl: null,
        restricted: amenity.excluded === true,
      }));
    overlay[roomId] = mapped;
  }

  return {
    ...payload,
    amenities: overlay,
  };
}
