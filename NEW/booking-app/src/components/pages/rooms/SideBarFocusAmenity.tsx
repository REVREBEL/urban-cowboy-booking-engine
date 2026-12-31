import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, Card } from "@primitives";
import { IconChevronDown, IconChevronUp, IconPlus, IconX } from "@tabler/icons-react";
import type { TourIconName } from "@lib/rooms/tourIconFallback";
import { CmsAmenityIcon } from "./CmsAmenityIcon";

export interface SideFocusAmenityItem {
  id: string;
  title: string;
  description?: string | null;
  iconPath?: string | null;
  imageUrl?: string | null;
  icon: TourIconName;
}

export interface SideBarFocusAmenityProps {
  amenities: readonly SideFocusAmenityItem[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}

export function SideBarFocusAmenity({
  amenities,
  open,
  onOpenChange,
  className = "",
}: SideBarFocusAmenityProps) {
  const [localOpen, setLocalOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const uniqueAmenities = useMemo(() => {
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();
    return amenities.filter((item) => {
      const normalized = item.title.trim().toLocaleLowerCase();
      if (seenIds.has(item.id) || seenTitles.has(normalized)) return false;
      seenIds.add(item.id);
      seenTitles.add(normalized);
      return true;
    });
  }, [amenities]);

  const expanded = open ?? localOpen;
  const selectedIndex = selectedId
    ? uniqueAmenities.findIndex((item) => item.id === selectedId)
    : -1;
  const selected = selectedIndex >= 0 ? uniqueAmenities[selectedIndex] : undefined;

  const toggle = useCallback(
    (value: boolean) => {
      if (open === undefined) setLocalOpen(value);
      if (!value) setSelectedId(null);
      onOpenChange?.(value);
    },
    [onOpenChange, open],
  );

  useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") toggle(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [expanded, toggle]);

  const cycle = (dir: number) => {
    if (!uniqueAmenities.length) return;
    const nextIndex =
      selectedIndex < 0
        ? dir > 0
          ? 0
          : uniqueAmenities.length - 1
        : (selectedIndex + dir + uniqueAmenities.length) % uniqueAmenities.length;
    setSelectedId(uniqueAmenities[nextIndex].id);
  };

  if (!uniqueAmenities.length) return null;

  return (
    <section
      aria-label="Other amenities & features"
      className={
        expanded
          ? `pointer-events-none! fixed left-6 top-1/2 z-40 w-[min(560px,calc(100vw-3rem))] -translate-y-1/2 ${className}`
          : `w-full max-w-xl ${className}`
      }
    >
      {!expanded ? (
        <Button
          type="button"
          variant="transparent"
          aria-expanded={false}
          aria-controls="side-amenities-panel"
          onClick={() => toggle(true)}
          className="flex items-center gap-4 border-0! bg-transparent! p-2! text-left text-primary shadow-none!"
        >
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg">
            <IconPlus className="size-5" aria-hidden="true" />
          </span>
          <span className="flex flex-col font-heading uppercase leading-none tracking-wide drop-shadow-md">
            <span className="text-xl sm:text-2xl">More amenities</span>
            <span className="text-2xl sm:text-3xl">&amp; Features</span>
          </span>
        </Button>
      ) : (
        <div
          id="side-amenities-panel"
          role="region"
          aria-label="Amenities and Features panel"
          className="pointer-events-auto relative flex items-center gap-4"
        >
          <div className="relative flex h-[clamp(220px,calc(100dvh-10rem),480px)] w-28 shrink-0 flex-col items-center rounded-card border-2 border-primary bg-card p-2 shadow-2xl">
            <Button
              type="button"
              variant="filled"
              color="primary"
              size="xs"
              aria-label="Close amenities"
              onClick={() => toggle(false)}
              className="mb-2 size-8 rounded-full p-0!"
            >
              <IconX className="size-4" aria-hidden="true" />
            </Button>
            <div className="no-scrollbar flex min-h-0 w-full flex-1 flex-col gap-2 overflow-y-auto overscroll-contain py-1">
              {uniqueAmenities.map((item) => {
                const isSelected = selected?.id === item.id;
                return (
                  <Button
                    key={item.id}
                    type="button"
                    variant={isSelected ? "filled" : "outline"}
                    color={isSelected ? "primary" : "dark"}
                    aria-pressed={isSelected}
                    aria-label={item.title}
                    onClick={() =>
                      setSelectedId((cur) => (cur === item.id ? null : item.id))
                    }
                    className="grid h-16 w-full shrink-0 place-items-center rounded-card p-2!"
                  >
                    <CmsAmenityIcon
                      imageUrl={item.imageUrl}
                      iconPath={item.iconPath}
                      fallback={item.icon}
                      monochrome
                      className="size-10"
                    />
                  </Button>
                );
              })}
            </div>
            <div className="mt-2 flex gap-1">
              <Button
                type="button"
                variant="outline"
                color="dark"
                size="xs"
                aria-label="Previous amenity"
                onClick={() => cycle(-1)}
                className="size-7 rounded-full p-0!"
              >
                <IconChevronUp className="size-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="outline"
                color="dark"
                size="xs"
                aria-label="Next amenity"
                onClick={() => cycle(1)}
                className="size-7 rounded-full p-0!"
              >
                <IconChevronDown className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </div>

          {selected ? (
            <Card
              aria-live="polite"
              className="max-h-[min(340px,70dvh)] min-w-0 flex-1 overflow-y-auto border-(length:--bk-card-border-width) border-(--bk-border) bg-card p-5 text-card-foreground shadow-2xl"
            >
              <h3 className="font-heading text-base font-bold uppercase tracking-wider text-card-foreground">
                {selected.title}
              </h3>
              {selected.description ? (
                <p className="mt-2 font-body text-sm leading-relaxed text-card-foreground/75">
                  {selected.description}
                </p>
              ) : null}
            </Card>
          ) : null}
        </div>
      )}
    </section>
  );
}
