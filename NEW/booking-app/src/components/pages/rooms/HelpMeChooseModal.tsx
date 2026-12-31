import { useEffect, useState } from "react";
import { FIND_YOUR_STAY_PREFERENCES, ROOM_MATCHER_PARTY_OPTIONS } from "@lib/rooms/findYourStayPreferences";
import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogPopup,
  DialogPortal,
  DialogTitle,
  DialogViewport,
} from "@primitives";
import { IconCheck, IconCompass, IconX } from "@tabler/icons-react";
import type { MatchInterest, PartyType, RecommendationPreferences } from "@/types/merchandising";

export interface HelpMeChooseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (preferences: RecommendationPreferences) => void;
  initialPreferences?: RecommendationPreferences;
}

export function HelpMeChooseModal({
  isOpen,
  onClose,
  onSubmit,
  initialPreferences,
}: HelpMeChooseModalProps) {
  const [party, setParty] = useState<PartyType | null>(initialPreferences?.party ?? null);
  const [dog, setDog] = useState<boolean>(initialPreferences?.dog ?? false);
  const [interests, setInterests] = useState<MatchInterest[]>(() =>
    initialPreferences?.interests
      ? ([initialPreferences.interests[0], initialPreferences.interests[1]].filter(Boolean) as MatchInterest[])
      : [],
  );

  useEffect(() => {
    if (!isOpen) return;
    setParty(initialPreferences?.party ?? null);
    setDog(initialPreferences?.dog ?? false);
    setInterests(
      initialPreferences?.interests
        ? ([initialPreferences.interests[0], initialPreferences.interests[1]].filter(Boolean) as MatchInterest[])
        : [],
    );
  }, [isOpen, initialPreferences]);

  const toggleInterest = (interest: MatchInterest) => {
    setInterests((cur) => {
      if (cur.includes(interest)) return cur.filter((id) => id !== interest);
      if (cur.length >= 2) return [cur[1], interest];
      return [...cur, interest];
    });
  };

  const canSubmit = Boolean(party && interests.length > 0);

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogPortal>
        <DialogBackdrop />
        <DialogViewport>
          <DialogPopup size="xl" className="max-h-[90dvh] overflow-y-auto">
            <div className="flex items-center justify-between gap-4 border-b border-(--bk-border)/20 pb-3">
              <div className="flex items-center gap-2">
                <IconCompass className="size-5 text-accent" aria-hidden="true" />
                <DialogTitle className="font-heading text-lg uppercase">
                  Cowboy Stay Matcher
                </DialogTitle>
              </div>
              <DialogClose render={<Button type="button" variant="outline" color="dark" size="xs" aria-label="Close stay matcher" className="size-8 rounded-full p-0!" />}>
                <IconX className="size-4" aria-hidden="true" />
              </DialogClose>
            </div>

            <div className="space-y-6">
              <div>
                <p className="mb-2 font-label text-xs uppercase tracking-wider text-card-foreground/65">
                  Who&apos;s coming along?
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {ROOM_MATCHER_PARTY_OPTIONS.map((option) => (
                    <Button
                      key={option.id}
                      type="button"
                      variant={party === option.id ? "filled" : "outline"}
                      color={party === option.id ? "primary" : "dark"}
                      size="sm"
                      aria-pressed={party === option.id}
                      onClick={() => setParty(option.id)}
                    >
                      {option.label}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-(--bk-border)/25 p-3">
                <p className="font-label text-xs uppercase text-card-foreground">
                  Bringing the dog?
                </p>
                <div className="flex gap-2">
                  <Button type="button" variant={dog ? "filled" : "outline"} color={dog ? "primary" : "dark"} size="xs" onClick={() => setDog(true)}>
                    Yes
                  </Button>
                  <Button type="button" variant={!dog ? "filled" : "outline"} color={!dog ? "primary" : "dark"} size="xs" onClick={() => setDog(false)}>
                    No
                  </Button>
                </div>
              </div>

              <div>
                <p className="mb-2 font-label text-xs uppercase tracking-wider text-card-foreground/65">
                  Pick up to two priorities ({interests.length} of 2)
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {FIND_YOUR_STAY_PREFERENCES.map((pref) => {
                    const selected = interests.includes(pref.id);
                    return (
                      <Button
                        key={pref.id}
                        type="button"
                        variant={selected ? "filled" : "outline"}
                        color={selected ? "primary" : "dark"}
                        size="sm"
                        aria-pressed={selected}
                        onClick={() => toggleInterest(pref.id)}
                        className="justify-between text-left"
                      >
                        {pref.label}
                        {selected ? <IconCheck className="size-3.5 shrink-0" aria-hidden="true" /> : null}
                      </Button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-(--bk-border)/20 pt-4">
                <Button type="button" variant="outline" color="dark" size="sm" onClick={onClose}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="filled"
                  color="primary"
                  size="sm"
                  disabled={!canSubmit}
                  onClick={() => {
                    if (!party || interests.length === 0) return;
                    onSubmit({ party, dog, interests: [interests[0], interests[1]] });
                  }}
                >
                  Find My Matches
                </Button>
              </div>
            </div>
          </DialogPopup>
        </DialogViewport>
      </DialogPortal>
    </Dialog>
  );
}
