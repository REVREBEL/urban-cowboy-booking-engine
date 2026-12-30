import { IconArrowLeft } from "@tabler/icons-react";
import { Button } from "@primitives";
import type { Step } from "@lib/booking/bookingContext";

export interface PhotoJourneyHeaderProps {
  step: Step;
  nightsCount: number;
  guestsCount: number;
  onNavigate: (step: Step) => void;
}

const STAGES: Array<{ label: string; target: Step }> = [
  { label: "Dates", target: "dates" },
  { label: "Room", target: "results" },
  { label: "Rate", target: "rates" },
  { label: "Extras", target: "extras" },
  { label: "Review", target: "guest" },
];

const PREVIOUS: Record<Step, Step> = {
  dates: "dates",
  results: "dates",
  rates: "results",
  extras: "rates",
  guest: "extras",
  upgrade: "rates",
  payment: "guest",
  confirmation: "dates",
};

const stageIndex = (step: Step): number =>
  step === "dates"
    ? 0
    : step === "results"
      ? 1
      : step === "rates"
        ? 2
        : step === "extras" || step === "upgrade"
          ? 3
          : 4;

const PHOTO_JOURNEY_HEADER_CSS = `
  .photo-journey-header {
    background: linear-gradient(
      to bottom,
      var(--smoke),
      color-mix(in oklch, var(--smoke) 80%, transparent),
      color-mix(in oklch, var(--smoke) 0%, transparent)
    );
  }
  .photo-journey-header .photo-journey-header_back-icon {
    display: grid;
    width: 30px;
    height: 30px;
    flex: none;
    place-items: center;
    border: 1px solid currentColor;
    border-radius: 9999px;
  }
  @media (max-width: 639px) {
    .photo-journey-header {
      background: var(--smoke);
      min-height: 64px;
    }
    .photo-journey-header::after {
      content: "";
      position: absolute;
      inset: 100% 0 auto;
      height: 24px;
      pointer-events: none;
      background: linear-gradient(
        to bottom,
        var(--smoke),
        color-mix(in oklch, var(--smoke) 0%, transparent)
      );
    }
  }
`;

export function PhotoJourneyHeader({
  step,
  nightsCount,
  guestsCount,
  onNavigate,
}: PhotoJourneyHeaderProps) {
  if (step === "confirmation") return null;
  const index = stageIndex(step);
  const isRateStep = step === "rates";

  return (
    <>
      <style>{PHOTO_JOURNEY_HEADER_CSS}</style>
      <header
        className="photo-journey-header fixed inset-x-0 top-0 z-40 text-paper"
        data-photo-journey-header
      >
        <div className="mx-auto flex max-w-400 items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <div className={`flex shrink-0 items-center gap-3 ${isRateStep ? "w-32" : "w-24"}`}>
            {index > 0 ? (
              <Button
                variant="transparent"
                color="paper"
                size="xs"
                onClick={() => onNavigate(PREVIOUS[step])}
                className="px-0! font-label text-xs uppercase tracking-widest text-paper/80 hover:text-paper"
                leadingIcon={
                  <span className="photo-journey-header_back-icon" aria-hidden="true">
                    <IconArrowLeft className="size-4" aria-hidden="true" />
                  </span>
                }
              >
                {isRateStep ? "Change Room" : "Back"}
              </Button>
            ) : null}
          </div>

          <nav aria-label="Booking progress" className="hidden md:block">
            <ol className="flex items-center gap-5">
              {STAGES.map((stage, i) => (
                <li key={stage.target}>
                  <Button
                    variant="transparent"
                    color="paper"
                    size="xs"
                    disabled={i > index}
                    aria-current={i === index ? "step" : undefined}
                    onClick={() => {
                      if (i < index) onNavigate(stage.target);
                    }}
                    className={`px-0! font-label text-xs uppercase tracking-widest ${
                      i === index
                        ? "font-bold text-paper"
                        : i < index
                          ? "text-paper/75 hover:text-paper"
                          : "text-paper/40"
                    }`}
                  >
                    <span className="tabular-nums">0{i + 1}</span> {stage.label}
                  </Button>
                </li>
              ))}
            </ol>
          </nav>

          <p className="shrink-0 font-body text-sm text-paper/80 tabular-nums">
            {nightsCount > 0
              ? `${nightsCount} night${nightsCount !== 1 ? "s" : ""} · ${guestsCount} guest${guestsCount !== 1 ? "s" : ""}`
              : "Photo journey"}
          </p>
        </div>
      </header>
    </>
  );
}
