import { IconCheck, IconSparkles } from "@tabler/icons-react";
import { Badge, Button } from "@primitives";
import type { Step } from "@lib/booking/bookingContext";

export interface BookingHeaderProps {
  step: Step;
  onNavigate: (step: Step) => void;
  onHome: () => void;
  canNavigate: (step: Step) => boolean;
}

const PROGRESS: Array<{ step: number; label: string; target: Step }> = [
  { step: 1, label: "Stay", target: "dates" },
  { step: 2, label: "Room", target: "results" },
  { step: 3, label: "Details", target: "guest" },
  { step: 4, label: "Extras", target: "extras" },
  { step: 5, label: "Pay", target: "payment" },
];

function currentNumber(step: Step): number {
  if (step === "dates") return 1;
  if (step === "results" || step === "rates") return 2;
  if (step === "guest" || step === "upgrade") return 3;
  if (step === "extras") return 4;
  return 5;
}

function ProgressList({
  current,
  onNavigate,
  canNavigate,
}: {
  current: number;
  onNavigate: (step: Step) => void;
  canNavigate: (step: Step) => boolean;
}) {
  return (
    <nav aria-label="Booking progress" className="flex items-center">
      <ol className="flex items-center gap-2 sm:gap-3">
        {PROGRESS.map((item, idx) => {
          const isCurrent = item.step === current;
          const isComplete = item.step < current;
          const disabled = !canNavigate(item.target);
          return (
            <li key={item.target} className="flex items-center gap-2 sm:gap-3">
              <Button
                variant={isCurrent ? "filled" : isComplete ? "outline" : "transparent"}
                color={isCurrent ? "primary" : isComplete ? "lake-forest" : "smoke"}
                size="xs"
                rounded
                disabled={disabled}
                aria-current={isCurrent ? "step" : undefined}
                onClick={() => onNavigate(item.target)}
                leadingIcon={
                  isComplete ? (
                    <IconCheck className="size-3.5" aria-hidden="true" />
                  ) : (
                    <span className="font-number text-xxs tabular-nums">{item.step}</span>
                  )
                }
              >
                {item.label}
              </Button>
              {idx < PROGRESS.length - 1 ? (
                <span aria-hidden="true" className="text-xs text-muted-foreground">
                  /
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function BookingHeader({
  step,
  onNavigate,
  onHome,
  canNavigate,
}: BookingHeaderProps) {
  const current = currentNumber(step);
  const showProgress = step !== "confirmation";

  return (
    <header className="sticky top-0 z-40 w-full border-b border-border bg-background/95 backdrop-blur-md">
      <div className="mx-auto w-full max-w-400 px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 w-full items-center justify-between gap-5 sm:h-17">
          <Button
            variant="transparent"
            color="dark"
            size="xs"
            onClick={onHome}
            ariaLabel="Urban Cowboy home"
            className="px-0!"
          >
            <span
              role="img"
              aria-label="Urban Cowboy"
              className="block h-6 w-34 bg-current text-foreground sm:h-7 sm:w-40"
              style={{
                WebkitMask: 'url("/assets/brand/logos/Cowboy.svg") center / contain no-repeat',
                mask: 'url("/assets/brand/logos/Cowboy.svg") center / contain no-repeat',
              }}
            />
          </Button>

          {showProgress ? (
            <div className="hidden min-w-0 flex-1 justify-center md:flex">
              <ProgressList
                current={current}
                onNavigate={onNavigate}
                canNavigate={canNavigate}
              />
            </div>
          ) : null}

          <Badge
            variant="transparent"
            color="lake-forest"
            size="sm"
            leadingIcon={<IconSparkles className="size-3.5 text-accent" aria-hidden="true" />}
          >
            Best price guaranteed
          </Badge>
        </div>

        {showProgress ? (
          <div className="no-scrollbar overflow-x-auto border-t border-border py-2 md:hidden">
            <div className="mx-auto flex min-w-max justify-center">
              <ProgressList
                current={current}
                onNavigate={onNavigate}
                canNavigate={canNavigate}
              />
            </div>
          </div>
        ) : null}
      </div>
    </header>
  );
}
