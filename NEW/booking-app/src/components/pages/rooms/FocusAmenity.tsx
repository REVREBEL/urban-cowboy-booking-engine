import { Button, Card } from "@primitives";
import { IconPlus, IconX } from "@tabler/icons-react";
import type { TourIconName } from "@lib/rooms/tourIconFallback";
import { CmsAmenityIcon } from "./CmsAmenityIcon";

export type FocusAmenityState = "Default" | "Hover" | "Active" | "Inactive" | "Disabled";

export interface FocusAmenityProps {
  count?: number | string;
  icon: TourIconName;
  iconPath?: string | null;
  imageUrl?: string | null;
  title: string;
  description?: string | null;
  state?: FocusAmenityState;
  active?: boolean;
  onSelect?: () => void;
  className?: string;
  cardSide?: "left" | "right";
  cardAlign?: "top" | "center" | "bottom";
}

export function FocusAmenity({
  count = 1,
  icon,
  iconPath,
  imageUrl,
  title,
  description,
  state,
  active = false,
  onSelect,
  className = "",
  cardSide = "right",
  cardAlign = "center",
}: FocusAmenityProps) {
  const currentState: FocusAmenityState = state ?? (active ? "Active" : "Default");
  const isInactive = currentState === "Inactive" || currentState === "Disabled";
  const sideClass = cardSide === "left" ? "sm:right-full sm:mr-3" : "sm:left-full sm:ml-3";
  const alignClass =
    cardAlign === "top"
      ? "sm:top-0"
      : cardAlign === "bottom"
        ? "sm:bottom-0"
        : "sm:top-1/2 sm:-translate-y-1/2";

  return (
    <div
      className={`relative inline-flex items-center ${currentState === "Active" ? "z-60" : "z-20"} ${className}`}
    >
      <Button
        type="button"
        variant="transparent"
        aria-pressed={currentState === "Active"}
        aria-label={`${String(count).padStart(2, "0")} ${title}`}
        title={title}
        onClick={onSelect}
        className="relative inline-flex h-12 w-14 shrink-0 items-center justify-center rounded-full border-0! bg-transparent! p-0! shadow-none! outline-none sm:h-14 sm:w-16"
      >
        <span
          aria-hidden="true"
          className={
            currentState === "Active"
              ? "relative flex size-10 items-center justify-center rounded-full border-2 border-paper bg-accent text-paper shadow-lg transition-colors duration-200 motion-reduce:transition-none sm:size-12"
              : currentState === "Hover"
                ? "relative flex size-10 items-center justify-center rounded-full border-2 border-accent bg-paper text-accent shadow-lg transition-colors duration-200 motion-reduce:transition-none sm:size-12"
                : "relative flex size-10 items-center justify-center rounded-full border-2 border-primary bg-paper/95 text-primary shadow-lg transition-colors duration-200 motion-reduce:transition-none sm:size-12"
          }
        >
          <span className="flex size-5 items-center justify-center sm:size-6">
            <CmsAmenityIcon
              imageUrl={imageUrl}
              iconPath={iconPath}
              fallback={icon}
              monochrome
              className="size-full"
            />
          </span>
        </span>
        {!isInactive ? (
          <span
            aria-hidden="true"
            className="absolute -left-1 -top-1 flex items-center gap-0.5"
          >
            <span className="rounded-full bg-smoke px-1.5 py-0.5 font-number text-xs font-bold leading-none text-paper shadow-sm">
              {String(count).padStart(2, "0")}
            </span>
            <span className="grid size-4 place-items-center rounded-full bg-smoke text-paper shadow-sm">
              {currentState === "Active" ? (
                <IconX className="size-2.5" />
              ) : (
                <IconPlus className="size-2.5" />
              )}
            </span>
          </span>
        ) : null}
      </Button>

      {currentState === "Active" ? (
        <Card
          role="region"
          aria-label={title}
          className={`pointer-events-auto hidden sm:block sm:absolute z-60 w-80 border-(length:--bk-card-border-width) border-(--bk-border) bg-card p-5 text-card-foreground shadow-2xl ${sideClass} ${alignClass}`}
        >
          <h3 className="font-heading text-sm font-bold uppercase tracking-wider text-card-foreground">
            {title}
          </h3>
          {description ? (
            <p className="mt-2 font-body text-xs leading-relaxed text-card-foreground/75">
              {description}
            </p>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}
