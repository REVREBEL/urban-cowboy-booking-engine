import { money } from "@lib/formatting/format";
import { Badge, Button } from "@primitives";
import { IconArrowRight, IconCheck } from "@tabler/icons-react";

export interface ReservationSummaryProps {
  roomName?: string | null;
  rateName?: string | null;
  nightsCount: number;
  extrasTotal?: number;
  selectedCount?: number;
  customizedCount?: number;
  currency?: string;
  ctaLabel: string;
  onCta: () => void;
  ctaDisabled?: boolean;
  className?: string;
}

export function ReservationSummary({
  roomName,
  rateName,
  nightsCount,
  extrasTotal = 0,
  selectedCount = 0,
  customizedCount = 0,
  currency = "USD",
  ctaLabel,
  onCta,
  ctaDisabled = false,
  className = "",
}: ReservationSummaryProps) {
  return (
    <div
      className={`sticky bottom-4 z-40 mx-auto flex max-w-400 flex-col items-center justify-between gap-4 rounded-card border border-paper/15 bg-smoke p-4 pr-18 text-paper shadow-2xl sm:bottom-6 sm:flex-row sm:p-5 sm:pr-20 ${className}`}
    >
      <div className="text-center sm:text-left">
        <span className="block font-label text-xs uppercase tracking-widest text-alpine-linen">
          Reservation Summary
        </span>
        <div className="mt-0.5 font-body text-sm text-paper">
          <span className="font-bold">{roomName || "Selected Room"}</span>
          {rateName ? (
            <>
              {" · "}
              <span className="text-nude-ember">{rateName}</span>
            </>
          ) : null}
          {" · "}
          {nightsCount} {nightsCount === 1 ? "night" : "nights"}
        </div>

        {selectedCount > 0 || extrasTotal > 0 ? (
          <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
            <Badge variant="translucent" className="font-number text-xs text-nude-ember">
              +{money(extrasTotal, currency)} in add-ons
            </Badge>
            <span className="font-body text-xs text-alpine-linen/75">
              ({selectedCount} {selectedCount === 1 ? "item" : "items"} selected)
            </span>
            {customizedCount > 0 ? (
              <span className="inline-flex items-center gap-1 font-body text-xs text-alpine-linen">
                <IconCheck className="size-3.5 text-nude-ember" aria-hidden="true" />
                <span>{customizedCount} personalized</span>
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      <Button
        type="button"
        onClick={onCta}
        variant="filled"
        color="primary"
        size="lg"
        disabled={ctaDisabled}
        trailingIcon={<IconArrowRight className="size-4" aria-hidden="true" />}
        className="w-full sm:w-auto"
      >
        {ctaLabel}
      </Button>
    </div>
  );
}
