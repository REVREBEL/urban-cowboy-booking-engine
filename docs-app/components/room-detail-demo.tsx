"use client";

import { useState } from "react";
import { RoomDetailModal } from "@/components/rooms/RoomDetailModal";
import { Button } from "@/components/ui/Button";
import { ROOMS } from "@/data/hotelData";
import type { RoomType, SearchCriteria } from "@/types";

// Cloudinary room photos do not finish loading in the docs preview, so the
// self-contained image is the only part of the published room we override.
const ROOM_IMAGE =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='6' viewBox='0 0 8 6'%3E%3Crect width='8' height='6' fill='%234e332d'/%3E%3C/svg%3E";

// Search criteria mirror the canonical fixture in tests/fixtures/production-components.tsx.
const criteria: SearchCriteria = {
  property: "Urban Cowboy Catskills",
  checkIn: "2027-06-20",
  checkOut: "2027-06-23",
  nights: 3,
  guests: 2,
  rooms: 1,
};

// Room name, narrative, pricing and amenities come from the shared published
// hotel data, so the demo cannot drift from guest-facing Webflow copy.
const publishedRoom = ROOMS.find((candidate) => candidate.id === "alpine-bathing-suite");
if (!publishedRoom) {
  throw new Error("RoomDetail demo fixture missing published room: alpine-bathing-suite");
}
const room: RoomType = { ...publishedRoom, images: [ROOM_IMAGE, ROOM_IMAGE, ROOM_IMAGE] };

/**
 * Parent-controlled demo: RoomDetailModal renders nothing until the trigger
 * supplies a room. Escape, the close control and Proceed all hand control
 * back to this page so status messages are visible and focus is restored.
 */
export function RoomDetailDemo() {
  const [activeRoom, setActiveRoom] = useState<RoomType | null>(null);
  const [proceededRoom, setProceededRoom] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-4 rounded-field border border-fd-border bg-fd-card p-5">
      <p className="text-sm text-fd-muted-foreground">
        The dialog starts closed. Open it, then use Escape, the close control or Proceed to return here.
      </p>
      <div>
        <Button
          type="button"
          variant="filled"
          colorScheme="lake-forest"
          size="medium"
          onClick={() => {
            setProceededRoom(null);
            setActiveRoom(room);
          }}
        >
          Open room detail
        </Button>
      </div>
      {proceededRoom ? (
        <p role="status" className="text-sm text-fd-muted-foreground">
          Proceeded to rates for {proceededRoom}. This demo stops here.
        </p>
      ) : null}
      <RoomDetailModal
        room={activeRoom}
        criteria={criteria}
        onClose={() => setActiveRoom(null)}
        onProceedToRates={(selected) => {
          setProceededRoom(selected.name);
          setActiveRoom(null);
        }}
      />
    </div>
  );
}
