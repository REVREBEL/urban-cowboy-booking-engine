import { useState } from "react";
import { FIND_YOUR_STAY_PREFERENCES, ROOM_MATCHER_PARTY_OPTIONS } from "@lib/rooms/findYourStayPreferences";
import { Button, Card } from "@primitives";
import { IconArrowLeft, IconArrowRight, IconCheck } from "@tabler/icons-react";
import type { MatchInterest, PartyType, RecommendationPreferences } from "@/types/merchandising";

export interface RoomMatcherPageProps {
  initialPreferences?: RecommendationPreferences;
  onBack: () => void;
  onSubmit: (preferences: RecommendationPreferences) => void;
}

export function RoomMatcherPage({
  initialPreferences,
  onBack,
  onSubmit,
}: RoomMatcherPageProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [party, setParty] = useState<PartyType | null>(initialPreferences?.party ?? null);
  const [dog, setDog] = useState<boolean | null>(initialPreferences ? initialPreferences.dog : null);
  const [interests, setInterests] = useState<MatchInterest[]>(() =>
    initialPreferences?.interests
      ? ([initialPreferences.interests[0], initialPreferences.interests[1]].filter(Boolean) as MatchInterest[])
      : [],
  );

  const canContinue = party !== null && dog !== null;
  const canFinish = interests.length > 0;

  const toggleInterest = (interest: MatchInterest) => {
    setInterests((cur) => {
      if (cur.includes(interest)) return cur.filter((id) => id !== interest);
      if (cur.length >= 2) return [cur[1], interest];
      return [...cur, interest];
    });
  };

  const finish = () => {
    if (!party || dog === null || interests.length === 0) return;
    onSubmit({ party, dog, interests: [interests[0], interests[1]] });
  };

  return (
    <section className="mx-auto min-h-[75vh] max-w-5xl px-4 py-10 text-foreground sm:px-8 sm:py-14">
      <div className="mb-8 flex items-center justify-center gap-3" aria-label={`Step ${step} of 2`}>
        <span className={`size-3 rounded-full ${step === 1 ? "bg-accent" : "bg-foreground/30"}`} />
        <span className="h-px w-12 bg-foreground/20" />
        <span className={`size-3 rounded-full ${step === 2 ? "bg-accent" : "bg-foreground/30"}`} />
      </div>

      {step === 1 ? (
        <div className="space-y-8">
          <header className="mx-auto max-w-2xl space-y-2 text-center">
            <p className="font-label text-xs font-bold uppercase tracking-[0.25em] text-accent">
              Step 1 of 2 · Traveler Profile
            </p>
            <h1 className="font-heading text-3xl font-light uppercase sm:text-5xl">
              Who&apos;s Coming Along?
            </h1>
          </header>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {ROOM_MATCHER_PARTY_OPTIONS.map((option) => {
              const selected = party === option.id;
              return (
                <Button
                  key={option.id}
                  type="button"
                  variant={selected ? "filled" : "outline"}
                  color={selected ? "primary" : "dark"}
                  aria-pressed={selected}
                  onClick={() => setParty(option.id)}
                  className="flex h-auto min-h-32 flex-col items-start justify-between p-5 text-left"
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="font-heading text-lg uppercase">{option.label}</span>
                    {selected ? <IconCheck className="size-4" aria-hidden="true" /> : null}
                  </div>
                  <span className="font-body text-xs font-normal opacity-80">{option.subtitle}</span>
                </Button>
              );
            })}
          </div>

          <Card className="flex flex-col gap-4 border-(length:--bk-card-border-width) border-(--bk-border) bg-card p-6 text-card-foreground sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-heading text-lg uppercase">Traveling With Your Pup?</h2>
              <p className="mt-1 font-body text-xs text-card-foreground/75">
                We&apos;ll keep your matches strictly to suites where dogs are welcome.
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant={dog === true ? "filled" : "outline"}
                color={dog === true ? "primary" : "dark"}
                size="sm"
                aria-pressed={dog === true}
                onClick={() => setDog(true)}
              >
                Yes
              </Button>
              <Button
                type="button"
                variant={dog === false ? "filled" : "outline"}
                color={dog === false ? "primary" : "dark"}
                size="sm"
                aria-pressed={dog === false}
                onClick={() => setDog(false)}
              >
                No
              </Button>
            </div>
          </Card>

          <div className="flex items-center justify-between border-t border-(--bk-border)/25 pt-6">
            <Button type="button" variant="transparent" color="dark" size="sm" onClick={onBack} className="gap-1.5">
              <IconArrowLeft className="size-4" aria-hidden="true" />
              Back
            </Button>
            <Button
              type="button"
              variant="filled"
              color="primary"
              size="md"
              disabled={!canContinue}
              onClick={() => setStep(2)}
              className="gap-1.5"
            >
              Continue to Escape Focus
              <IconArrowRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-8">
          <header className="mx-auto max-w-2xl space-y-2 text-center">
            <p className="font-label text-xs font-bold uppercase tracking-[0.25em] text-accent">
              Step 2 of 2 · Escape Intention
            </p>
            <h1 className="font-heading text-3xl font-light uppercase sm:text-5xl">
              The Focus for This Escape Is:
            </h1>
            <p className="font-number text-xs uppercase text-muted-foreground">
              {interests.length} of 2 selected
            </p>
          </header>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" role="group" aria-label="Choose up to two room preferences">
            {FIND_YOUR_STAY_PREFERENCES.map((option) => {
              const selected = interests.includes(option.id);
              return (
                <Button
                  key={option.id}
                  type="button"
                  variant={selected ? "filled" : "outline"}
                  color={selected ? "primary" : "dark"}
                  aria-pressed={selected}
                  onClick={() => toggleInterest(option.id)}
                  className="flex h-auto min-h-28 flex-col items-start justify-between gap-2 p-4 text-left"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="font-label text-xs font-bold uppercase">{option.label}</span>
                    {selected ? <IconCheck className="size-4 shrink-0" aria-hidden="true" /> : null}
                  </div>
                  <span className="font-body text-xs font-normal opacity-80">{option.description}</span>
                </Button>
              );
            })}
          </div>

          <div className="flex items-center justify-between border-t border-(--bk-border)/25 pt-6">
            <Button type="button" variant="transparent" color="dark" size="sm" onClick={() => setStep(1)} className="gap-1.5">
              <IconArrowLeft className="size-4" aria-hidden="true" />
              Back to Travelers
            </Button>
            <Button
              type="button"
              variant="filled"
              color="primary"
              size="md"
              disabled={!canFinish}
              onClick={finish}
              className="gap-1.5"
            >
              Reveal Top Room Matches
              <IconArrowRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
