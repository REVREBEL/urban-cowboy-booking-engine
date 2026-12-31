import { Button, Card } from "@primitives";
import { IconArrowLeft, IconArrowRight, IconCalendar, IconCheck, IconCompass, IconEye, IconSparkles } from "@tabler/icons-react";
import type { SearchCriteria } from "@/types/mews";

export interface MatchOrBrowseScreenProps {
  criteria: SearchCriteria;
  availableCount?: number;
  onFindYourStay: () => void;
  onShowAllRooms: () => void;
  onChangeDates: () => void;
}

function formatDateDisplay(dateStr: string): string {
  const parts = dateStr.split("-");
  if (parts.length !== 3) return dateStr;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  return Number.isNaN(d.getTime())
    ? dateStr
    : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function MatchOrBrowseScreen({
  criteria,
  availableCount,
  onFindYourStay,
  onShowAllRooms,
  onChangeDates,
}: MatchOrBrowseScreenProps) {
  return (
    <div className="flex min-h-[75vh] flex-col items-center justify-center bg-background px-4 py-12 text-foreground sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-4xl space-y-10">
        <div className="flex justify-center">
          <div className="inline-flex flex-wrap items-center justify-center gap-3 rounded-full border-(length:--bk-card-border-width) border-(--bk-border) bg-card px-4 py-2 font-number text-xs text-card-foreground shadow-2xs">
            <IconCalendar className="size-3.5 text-accent" aria-hidden="true" />
            <span className="font-semibold">
              {formatDateDisplay(criteria.checkIn)} – {formatDateDisplay(criteria.checkOut)}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {criteria.nights} {criteria.nights === 1 ? "Night" : "Nights"}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {criteria.guests} {criteria.guests === 1 ? "Guest" : "Guests"}
            </span>
            <Button
              type="button"
              variant="transparent"
              size="xs"
              onClick={onChangeDates}
              className="ml-1 p-0! text-accent underline-offset-2 hover:underline"
            >
              Change
            </Button>
          </div>
        </div>

        <div className="mx-auto max-w-2xl space-y-4 text-center">
          <p className="font-label text-xs font-bold uppercase tracking-[0.25em] text-accent">
            Urban Cowboy Catskills · Your Experience
          </p>
          <h1 className="font-heading text-2xl font-light uppercase leading-tight tracking-wide sm:text-4xl">
            A property with character as big as ours means more options than most.
          </h1>
          <p className="font-body text-sm text-muted-foreground sm:text-base">
            Answer a few quick questions and we&apos;ll match you to the right room, or browse all{" "}
            {availableCount ?? "available"} rooms.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <Card className="relative flex flex-col justify-between gap-6 border-2 border-foreground bg-card p-6 text-card-foreground sm:p-8">
            <span className="absolute right-4 top-4 inline-flex items-center gap-1 rounded-full bg-foreground px-3 py-1 font-label text-xs font-bold uppercase tracking-wider text-background">
              <IconSparkles className="size-3" aria-hidden="true" />
              Recommended
            </span>
            <div className="space-y-4">
              <div className="grid size-12 place-items-center rounded-card bg-secondary/70 text-foreground">
                <IconCompass className="size-6" aria-hidden="true" />
              </div>
              <div>
                <p className="font-label text-xs font-bold uppercase tracking-wider text-accent">
                  Guided Matcher · 60 Seconds
                </p>
                <h2 className="mt-1 font-heading text-2xl uppercase">Find Your Stay</h2>
                <p className="mt-2 font-body text-sm text-card-foreground/75">
                  Tell us who&apos;s coming, if your pup is tagging along, and your escape focus.
                </p>
              </div>
              <ul className="space-y-1.5 font-body text-xs text-card-foreground/80">
                <li className="flex items-center gap-2">
                  <IconCheck className="size-3.5 text-primary" aria-hidden="true" />
                  <span>Custom narrative explaining your #1 match</span>
                </li>
                <li className="flex items-center gap-2">
                  <IconCheck className="size-3.5 text-primary" aria-hidden="true" />
                  <span>Runner-up options ranked for your dates</span>
                </li>
              </ul>
            </div>
            <Button
              type="button"
              variant="filled"
              color="dark"
              size="md"
              onClick={onFindYourStay}
              trailingIcon={<IconArrowRight className="size-4" aria-hidden="true" />}
              className="w-full"
            >
              Find Your Stay
            </Button>
          </Card>

          <Card className="flex flex-col justify-between gap-6 border-2 border-(--bk-border) bg-card p-6 text-card-foreground sm:p-8">
            <div className="space-y-4">
              <div className="grid size-12 place-items-center rounded-card border border-(--bk-border) bg-secondary/30 text-card-foreground">
                <IconEye className="size-6" aria-hidden="true" />
              </div>
              <div>
                <p className="font-label text-xs font-bold uppercase tracking-wider text-card-foreground/65">
                  Self-Directed · Full Catalog
                </p>
                <h2 className="mt-1 font-heading text-2xl uppercase">Show Me All Rooms</h2>
                <p className="mt-2 font-body text-sm text-card-foreground/75">
                  Browse every available soaking suite, historic lodge room, and cabin hideaway.
                </p>
              </div>
              <ul className="space-y-1.5 font-body text-xs text-card-foreground/80">
                <li className="flex items-center gap-2">
                  <IconCheck className="size-3.5 text-card-foreground/65" aria-hidden="true" />
                  <span>Filter by building, soaking tub, dog-friendly, or stove</span>
                </li>
                <li className="flex items-center gap-2">
                  <IconCheck className="size-3.5 text-card-foreground/65" aria-hidden="true" />
                  <span>Switch between Detailed Spread and Quick View</span>
                </li>
              </ul>
            </div>
            <Button
              type="button"
              variant="outline"
              color="dark"
              size="md"
              onClick={onShowAllRooms}
              trailingIcon={<IconArrowRight className="size-4" aria-hidden="true" />}
              className="w-full"
            >
              Browse All Rooms
            </Button>
          </Card>
        </div>

        <div className="flex justify-center">
          <Button
            type="button"
            variant="transparent"
            color="dark"
            size="sm"
            onClick={onChangeDates}
            leadingIcon={<IconArrowLeft className="size-4" aria-hidden="true" />}
          >
            Return to Date Selection
          </Button>
        </div>
      </div>
    </div>
  );
}
