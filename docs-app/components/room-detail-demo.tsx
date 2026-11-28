"use client";

import { useState } from "react";
import { RoomDetailModal } from "@/components/rooms/RoomDetailModal";
import { Button } from "@/components/ui/Button";
import type { RoomType, SearchCriteria } from "@/types";

// The self-contained image from tests/fixtures/production-components.tsx.
// Cloudinary room photos do not finish loading in the docs preview, so the
// fixture's data URI is the safe fallback that always resolves locally.
const ROOM_IMAGE =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='6' viewBox='0 0 8 6'%3E%3Crect width='8' height='6' fill='%234e332d'/%3E%3C/svg%3E";

// Mirrors the canonical fixture in tests/fixtures/production-components.tsx.
const criteria: SearchCriteria = {
  property: "Urban Cowboy Catskills",
  checkIn: "2027-06-20",
  checkOut: "2027-06-23",
  nights: 3,
  guests: 2,
  rooms: 1,
};

const room: RoomType = {
  id: "alpine-bathing-suite",
  buildingId: "alpine",
  buildingName: "Alpine Haus",
  name: "Alpine Bathing Suite",
  eyebrow: "THE ICONIC INDOOR SOAK",
  tagline: "Copper clawfoot tub with forest views",
  description: "A hillside suite with a copper clawfoot tub in front of a picture window.",
  longDescription: "A king bed, a freestanding soaking tub and a forest-facing window.",
  basePrice: 425,
  squareFeet: 450,
  bedType: "King",
  maxGuests: 2,
  isDogFriendly: false,
  ageRestricted21: true,
  soakType: "clawfoot-window",
  soakHighlight: "Picture window clawfoot soak facing the hemlocks",
  images: [ROOM_IMAGE, ROOM_IMAGE, ROOM_IMAGE],
  features: ["Clawfoot Tub", "Fireplace"],
  tags: ["alpine", "soak"],
};

/**
 * Parent-controlled demo: RoomDetailModal renders nothing until the trigger
 * supplies a room, and Escape / the close control hand control back to this page.
 */
export function RoomDetailDemo() {
  const [activeRoom, setActiveRoom] = useState<RoomType | null>(null);
  const [proceededRoom, setProceededRoom] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-4 rounded-field border border-fd-border bg-fd-card p-5">
      <p className="text-sm text-fd-muted-foreground">
        The dialog starts closed. Open it, then use Escape or the close control to return here.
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
        onProceedToRates={(selected) => setProceededRoom(selected.name)}
      />
    </div>
  );
}
