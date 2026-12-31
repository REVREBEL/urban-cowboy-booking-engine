import { useState } from "react";
import { Button, Card } from "@primitives";
import { IconX } from "@tabler/icons-react";
import type { PhotoHighlight } from "@lib/rooms/cmsTour";
import { FocusAmenity } from "./FocusAmenity";

const PHOTO_HOTSPOTS_STYLES = `
@keyframes photo-hotspots_amenity-enter {
  from { opacity: 0; transform: translate(-50%, -50%) scale(0.92); }
  to { opacity: 1; transform: translate(-50%, -50%) scale(1); }
}
.photo-hotspots {
  position: absolute;
  inset: 0;
  z-index: 40;
  pointer-events: none;
}
.photo-hotspots_anchor {
  position: absolute;
  z-index: 25;
  transform: translate(-50%, -50%);
  pointer-events: auto;
  animation: photo-hotspots_amenity-enter 280ms cubic-bezier(0.2, 0.7, 0.2, 1) both;
}
.photo-hotspots_anchor[data-active="true"] {
  z-index: 60;
}
@media (prefers-reduced-motion: reduce) {
  .photo-hotspots_anchor {
    animation: none;
  }
}
`;

export interface PhotoHotspotsProps {
  highlights: readonly PhotoHighlight[];
  isDetailsOpen?: boolean;
}

export function PhotoHotspots({ highlights, isDetailsOpen = false }: PhotoHotspotsProps) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const activeSpot = activeId ? highlights.find((spot) => spot.id === activeId) ?? null : null;

  if (isDetailsOpen || highlights.length === 0) return null;

  return (
    <>
      <style>{PHOTO_HOTSPOTS_STYLES}</style>
      <div className="photo-hotspots">
        {highlights.map((spot, index) => {
          const cardSide = spot.x > 55 ? "left" : "right";
          const cardAlign = spot.y < 30 ? "top" : spot.y > 70 ? "bottom" : "center";
          return (
            <div
              key={spot.id}
              className="photo-hotspots_anchor"
              data-active={activeId === spot.id ? "true" : "false"}
              style={{ left: `${spot.x}%`, top: `${spot.y}%` }}
            >
              <FocusAmenity
                count={index + 1}
                icon={spot.icon}
                iconPath={spot.iconPath}
                imageUrl={spot.imageUrl}
                title={spot.title}
                description={spot.longNote ?? spot.note}
                active={activeId === spot.id}
                cardSide={cardSide}
                cardAlign={cardAlign}
                onSelect={() => setActiveId((cur) => (cur === spot.id ? null : spot.id))}
              />
            </div>
          );
        })}

        {/* Mobile active hotspot card rendered outside transformed anchor so it never clips */}
        {activeSpot ? (
          <Card
            role="region"
            aria-label={activeSpot.title}
            className="pointer-events-auto absolute inset-x-4 bottom-68 z-70 border-(length:--bk-card-border-width) border-(--bk-border) bg-card p-4 text-card-foreground shadow-2xl sm:hidden"
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-heading text-sm font-bold uppercase tracking-wider text-card-foreground">
                {activeSpot.title}
              </h3>
              <Button
                type="button"
                variant="outline"
                color="dark"
                size="xs"
                aria-label={`Close ${activeSpot.title}`}
                onClick={() => setActiveId(null)}
                className="size-7 shrink-0 rounded-full p-0!"
              >
                <IconX className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
            {(activeSpot.longNote ?? activeSpot.note) ? (
              <p className="mt-1.5 font-body text-xs leading-relaxed text-card-foreground/75">
                {activeSpot.longNote ?? activeSpot.note}
              </p>
            ) : null}
          </Card>
        ) : null}
      </div>
    </>
  );
}
