import { useMemo, useState } from "react";
import { money } from "@lib/formatting/format";
import { FIND_YOUR_STAY_PREFERENCES, ROOM_MATCHER_PARTY_OPTIONS } from "@lib/rooms/findYourStayPreferences";
import { rankRecommendedRooms, recommendationScore } from "@lib/rooms/roomMatching";
import { buildTopMatchCopy } from "@lib/rooms/topMatch";
import type { JourneyRoom } from "@lib/rooms/cmsTour";
import { Badge, Button, Card } from "@primitives";
import { IconArrowLeft, IconArrowRight, IconCheck } from "@tabler/icons-react";
import type { MatchInterest, PartyType, RecommendationPreferences } from "@/types/merchandising";
import type { ShapedRoom } from "@/types/mews";
import { SmartImage } from "@components/global/ui";

export interface PhotoJournalProps {
  rooms: readonly ShapedRoom[];
  tourRooms: readonly JourneyRoom[];
  checkIn: string;
  childrenCount: number;
  infantsCount: number;
  currency?: string;
  initialPreferences?: RecommendationPreferences | null;
  onSelectRoom: (room: ShapedRoom) => void;
  onBrowseAll: (preferences?: RecommendationPreferences) => void;
}

export function PhotoJournal({
  rooms,
  tourRooms,
  checkIn,
  childrenCount,
  infantsCount,
  currency = "USD",
  initialPreferences = null,
  onSelectRoom,
  onBrowseAll,
}: PhotoJournalProps) {
  const [party, setParty] = useState<PartyType | null>(initialPreferences?.party ?? null);
  const [dog, setDog] = useState<boolean>(initialPreferences?.dog ?? false);
  const [interests, setInterests] = useState<MatchInterest[]>(() =>
    initialPreferences?.interests
      ? ([initialPreferences.interests[0], initialPreferences.interests[1]].filter(Boolean) as MatchInterest[])
      : [],
  );
  const [submitted, setSubmitted] = useState(Boolean(initialPreferences));

  const preferences: RecommendationPreferences | null =
    party && interests.length > 0 ? { party, dog, interests: [interests[0], interests[1]] } : null;

  const ranked = useMemo(() => {
    if (!submitted || !preferences) return [];
    const byId = new Map(rooms.map((room, index) => [room.roomTypeId, tourRooms[index]]));
    return rankRecommendedRooms([...rooms], preferences, {
      children: childrenCount,
      infants: infantsCount,
      dogRequested: dog,
    }).map((room) => ({
      room,
      tour: byId.get(room.roomTypeId),
      score: Math.max(0, Math.min(100, Math.round(recommendationScore(room, preferences)))),
      copy: buildTopMatchCopy(room.name, preferences, checkIn, room.merchandising),
    }));
  }, [submitted, preferences, rooms, tourRooms, checkIn, childrenCount, infantsCount, dog]);

  const toggleInterest = (interest: MatchInterest) => {
    setInterests((cur) => {
      if (cur.includes(interest)) return cur.filter((id) => id !== interest);
      if (cur.length >= 2) return [cur[1], interest];
      return [...cur, interest];
    });
  };

  return (
    <section className="mx-auto min-h-dvh max-w-5xl px-4 pb-20 pt-24 text-paper sm:px-6">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <Button type="button" variant="outline" color="light" size="xs" onClick={() => onBrowseAll(preferences ?? undefined)} className="gap-1.5">
          <IconArrowLeft className="size-3.5" aria-hidden="true" />
          Back to Photo Tour
        </Button>
        <Badge variant="outline" className="border-paper/30 text-paper">
          Guided Stay Match
        </Badge>
      </div>

      {!submitted ? (
        <Card className="space-y-8 border-(length:--bk-card-border-width) border-(--bk-border) bg-card p-6 text-card-foreground sm:p-8">
          <div className="space-y-2 text-center">
            <p className="font-label text-xs uppercase tracking-widest text-card-foreground/65">
              Tell us about your stay
            </p>
            <h1 className="font-heading text-3xl uppercase sm:text-4xl">Find Your Match</h1>
          </div>

          <div className="space-y-3">
            <h2 className="font-label text-xs uppercase tracking-wider text-card-foreground/65">
              1. Who&apos;s traveling?
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {ROOM_MATCHER_PARTY_OPTIONS.map((option) => (
                <Button
                  key={option.id}
                  type="button"
                  variant={party === option.id ? "filled" : "outline"}
                  color={party === option.id ? "primary" : "dark"}
                  aria-pressed={party === option.id}
                  onClick={() => setParty(option.id)}
                  className="flex h-auto flex-col items-start gap-1 p-4 text-left"
                >
                  <span className="font-heading text-base uppercase">{option.label}</span>
                  <span className="font-body text-xs font-normal opacity-80">
                    {option.subtitle}
                  </span>
                </Button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-(--bk-border)/25 p-4">
            <div>
              <h2 className="font-label text-xs uppercase tracking-wider text-card-foreground">
                Bringing your dog?
              </h2>
              <p className="font-body text-xs text-card-foreground/65">
                Restricts recommendations to confirmed dog-friendly suites.
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant={dog ? "filled" : "outline"}
                color={dog ? "primary" : "dark"}
                size="sm"
                aria-pressed={dog}
                onClick={() => setDog(true)}
              >
                Yes
              </Button>
              <Button
                type="button"
                variant={!dog ? "filled" : "outline"}
                color={!dog ? "primary" : "dark"}
                size="sm"
                aria-pressed={!dog}
                onClick={() => setDog(false)}
              >
                No
              </Button>
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="font-label text-xs uppercase tracking-wider text-card-foreground/65">
              2. Pick up to two escape intentions ({interests.length} of 2)
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {FIND_YOUR_STAY_PREFERENCES.map((pref) => {
                const selected = interests.includes(pref.id);
                return (
                  <Button
                    key={pref.id}
                    type="button"
                    variant={selected ? "filled" : "outline"}
                    color={selected ? "primary" : "dark"}
                    aria-pressed={selected}
                    onClick={() => toggleInterest(pref.id)}
                    className="flex h-auto flex-col items-start gap-1.5 p-3.5 text-left"
                  >
                    <span className="flex w-full items-center justify-between gap-2 font-label text-xs uppercase">
                      {pref.label}
                      {selected ? <IconCheck className="size-3.5 shrink-0" aria-hidden="true" /> : null}
                    </span>
                    <span className="font-body text-xs font-normal opacity-80">
                      {pref.description}
                    </span>
                  </Button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              variant="filled"
              color="primary"
              size="md"
              disabled={!preferences}
              onClick={() => setSubmitted(true)}
              className="gap-1.5"
            >
              Show My Matches
              <IconArrowRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </Card>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="font-heading text-3xl uppercase text-paper">
              {ranked.length ? "Your Top Matches" : "No exact matches available"}
            </h1>
            <Button type="button" variant="outline" color="light" size="xs" onClick={() => setSubmitted(false)}>
              Edit Preferences
            </Button>
          </div>
          {ranked.map(({ room, tour, copy }, idx) => (
            <Card
              key={room.roomTypeId}
              className="grid grid-cols-1 gap-5 overflow-hidden border-(length:--bk-card-border-width) border-(--bk-border) bg-card p-5 text-card-foreground md:grid-cols-12"
            >
              <div className="aspect-[16/10] overflow-hidden rounded-card bg-smoke/10 md:col-span-5 md:aspect-auto">
                {tour?.images[0] ? (
                  <SmartImage
                    src={tour.images[0]}
                    alt={room.name}
                    className="size-full object-cover"
                  />
                ) : null}
              </div>
              <div className="flex flex-col justify-between gap-4 md:col-span-7">
                <div className="space-y-2">
                  <Badge variant={idx === 0 ? "filled" : "translucent"}>
                    {idx === 0 ? copy.match_badge : `Match #${idx + 1}`}
                  </Badge>
                  <h2 className="font-heading text-2xl uppercase">{room.name}</h2>
                  <p className="font-body text-sm text-card-foreground/75">{copy.benefit_1}</p>
                  <p className="font-body text-xs text-card-foreground/65">{copy.benefit_3}</p>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-(--bk-border)/20 pt-3">
                  <p className="font-number text-xl">
                    {money(room.rates[0]?.perNightGross ?? room.fromGross ?? 0, currency)}
                    <span className="ml-1 font-label text-xs uppercase text-card-foreground/65">
                      / night
                    </span>
                  </p>
                  <Button
                    type="button"
                    variant="filled"
                    color="primary"
                    size="sm"
                    onClick={() => onSelectRoom(room)}
                    className="gap-1.5"
                  >
                    Select Room
                    <IconArrowRight className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}
