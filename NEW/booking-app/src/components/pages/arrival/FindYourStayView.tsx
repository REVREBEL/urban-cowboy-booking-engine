import { IconArrowRight } from "@tabler/icons-react";
import { Button, Card } from "@primitives";
import { fmtDate, nights as countNights } from "@lib/formatting/format";

export interface FindYourStayViewProps {
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  infants?: number;
  availableCount?: number;
  onChangeSearch: () => void;
  onHelpMeChoose: () => void;
  onBrowseAll: () => void;
}

export function FindYourStayView({
  checkIn,
  checkOut,
  adults,
  children,
  infants = 0,
  availableCount,
  onChangeSearch,
  onHelpMeChoose,
  onBrowseAll,
}: FindYourStayViewProps) {
  const nightsCount = checkIn && checkOut ? countNights(checkIn, checkOut) : 0;
  const childCount = children + infants;

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="bg-cowboy-umber px-5 py-4 text-alpine-linen md:px-10">
        <div className="mx-auto flex max-w-400 flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 font-body text-sm">
            <span>
              {checkIn ? fmtDate(checkIn) : "—"} → {checkOut ? fmtDate(checkOut) : "—"}
            </span>
            {nightsCount > 0 ? (
              <span className="opacity-70">
                · {nightsCount} night{nightsCount !== 1 ? "s" : ""}
              </span>
            ) : null}
            <span className="opacity-70">
              · {adults} adult{adults !== 1 ? "s" : ""}
              {childCount > 0 ? ` · ${childCount} child${childCount !== 1 ? "ren" : ""}` : ""}
            </span>
          </div>
          <Button
            type="button"
            variant="transparent"
            color="light"
            size="xs"
            className="underline underline-offset-2"
            onClick={onChangeSearch}
          >
            Change
          </Button>
        </div>
      </div>

      <div className="mx-auto max-w-400 px-5 pb-8 pt-12 md:px-10">
        <p className="mb-3 font-label text-xs uppercase tracking-widest text-accent">
          {availableCount === undefined
            ? "Room Experiences"
            : `${availableCount} Room Experience${availableCount !== 1 ? "s" : ""} Available`}
        </p>
        <h1 className="mb-4 font-heading text-4xl font-bold leading-none text-cowboy-umber md:text-6xl">
          How Would You Like
          <br className="hidden md:block" /> to Find Your Stay?
        </h1>
        <p className="max-w-xl font-body text-base text-foreground/80">
          Answer a few questions and we&apos;ll match you to the right room, or browse everything
          available.
        </p>
      </div>

      <div className="mx-auto grid max-w-400 grid-cols-1 gap-5 px-5 pb-16 md:grid-cols-2 md:px-10">
        <Card className="relative overflow-hidden bg-cowboy-umber p-8 text-alpine-linen md:p-10">
          <div className="flex h-full min-h-65 flex-col justify-between">
            <div>
              <p className="mb-3 font-label text-xs uppercase tracking-widest text-accent">
                Recommended
              </p>
              <h2 className="mb-3 font-heading text-3xl font-bold leading-tight md:text-4xl">
                Help Me Choose
              </h2>
              <p className="max-w-xs font-body text-sm leading-relaxed opacity-80">
                Tell us who&apos;s coming and what matters most. We&apos;ll find your match in 2
                quick steps.
              </p>
            </div>
            <div className="mt-6">
              <Button
                type="button"
                variant="filled"
                color="light"
                size="sm"
                trailingIcon={<IconArrowRight className="size-4" />}
                onClick={onHelpMeChoose}
              >
                Get Matched
              </Button>
            </div>
          </div>
        </Card>

        <Card className="relative overflow-hidden border-(length:--bk-button-border-width) border-(--bk-border) bg-card p-8 text-card-foreground md:p-10">
          <div className="flex h-full min-h-65 flex-col justify-between">
            <div>
              <p className="mb-3 font-label text-xs uppercase tracking-widest text-accent">
                Browse All
              </p>
              <h2 className="mb-3 font-heading text-3xl font-bold leading-tight md:text-4xl">
                Show All Rooms
              </h2>
              <p className="max-w-xs font-body text-sm leading-relaxed text-muted-foreground">
                {availableCount === undefined
                  ? "Browse every available room experience."
                  : `Browse all ${availableCount} available room experiences.`}
              </p>
            </div>
            <div className="mt-6">
              <Button
                type="button"
                variant="outline"
                color="dark"
                size="sm"
                trailingIcon={<IconArrowRight className="size-4" />}
                onClick={onBrowseAll}
              >
                See All Rooms
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </main>
  );
}
