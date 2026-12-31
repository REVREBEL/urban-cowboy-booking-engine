import { useCallback, useEffect, useRef, useState } from "react";
import { IconArrowRight } from "@tabler/icons-react";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  NativeSelect,
  Switch,
} from "@primitives";
import { RegistryIcon, SmartImage } from "@components/global/ui";
import { arrivalApi, bootstrapApi, isStudioRoute } from "@lib/api/transport";
import { arrivalRange, DEFAULT_LOCATIONS, validArrivalGuests } from "@lib/booking/arrivalFields";
import { useBooking } from "@lib/booking/bookingContext";
import { loadCalendarRange } from "@lib/booking/calendarCache";
import { propertyToday, remainingNights, stayDeparture } from "@lib/booking/dateWheel";
import { resetPhotoJourney, setPhotoPath } from "@lib/booking/photoSession";
import { ARRIVAL_HERO_FALLBACK_URL } from "@lib/media/arrivalHero";
import { featureSectionStories } from "@/types/app-copy";
import type { DailyRate } from "@/types/calendar-restrictions";
import type { BookingLocationCms } from "@/types/location-cms";
import { DateSearchDropdown } from "./DateSearchDropdown";
import { DateWheelPicker } from "./DateWheelPicker";
import { GuestCounter } from "./GuestCounter";
import { InlineDateRangePicker } from "./InlineDateRangePicker";
import { NightsWheelPicker } from "./NightsWheelPicker";
import { SearchBarExpanded, type ActiveDropdownSection } from "./SearchBarExpanded";
import { SearchBarGuestDropdown } from "./SearchBarGuestDropdown";
import { SearchBarLocationDropdown } from "./SearchBarLocationDropdown";
import { SearchBarPromoDropdown } from "./SearchBarPromoDropdown";

interface ArrivalStory {
  title: string;
  text: string;
  icon: string | null;
}

const FALLBACK_PILLARS: readonly ArrivalStory[] = [
  {
    title: "Disappear for a While",
    text: "Trade pavement for mountain air and the kind of quiet that makes you forget what day it is.",
    icon: "/assets/icons/icons-simple/hammock.svg",
  },
  {
    title: "Soak It All In",
    text: "Sauna, outdoor hangs, long baths and plenty of ways to slow the whole operation down.",
    icon: "/assets/icons/icons-simple/estonian_sauna.svg",
  },
  {
    title: "Better Together",
    text: "Dinner, drinks, fireside nights and whatever happens next. Cowboy is made for gathering.",
    icon: "/assets/icons/icons-simple/campfire.svg",
  },
];

function displayDate(value: string | null): string {
  if (!value) return "Add dates";
  return new Date(`${value}T12:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export interface PhotoArrivalPageProps {
  location?: BookingLocationCms | null;
  showQuickSelect?: boolean;
}

export function PhotoArrivalPage({
  location: locationCms,
  showQuickSelect: showQuickSelectProp,
}: PhotoArrivalPageProps) {
  const booking = useBooking();
  const [checkIn, setCheckIn] = useState<string | null>(booking.checkIn || null);
  const [checkOut, setCheckOut] = useState<string | null>(booking.checkOut || null);
  const [adults, setAdults] = useState(booking.adults);
  const [children, setChildren] = useState(booking.children);
  const [infants, setInfants] = useState(booking.infants);
  const [accessible, setAccessible] = useState(booking.accessible ?? false);
  const [locationName, setLocationName] = useState("CATSKILLS");
  const [promoCode, setPromoCode] = useState(booking.voucherCode);
  const [activeSection, setActiveSection] = useState<ActiveDropdownSection>(null);
  const [dailyRates, setDailyRates] = useState<Record<string, DailyRate>>({});
  const [stories, setStories] = useState<readonly ArrivalStory[] | null>(null);
  const [fallbackQuickSelect, setFallbackQuickSelect] = useState(
    locationCms?.enableEventDatesQuickSelection === true,
  );
  const showQuickSelect = showQuickSelectProp ?? fallbackQuickSelect;
  const nights =
    checkIn && checkOut
      ? Math.max(0, Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000))
      : 0;

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    const resolveStories = async (locationContent: BookingLocationCms | null) => {
      if (!active) return;
      if (showQuickSelectProp === undefined) {
        setFallbackQuickSelect(locationContent?.enableEventDatesQuickSelection === true);
      }
      if (!locationContent) {
        setStories(FALLBACK_PILLARS);
        return;
      }
      if (locationContent.featureSectionEnabled !== true) {
        setStories([]);
        return;
      }
      const cmsStories = locationContent.features
        .filter((feature) => feature.headline || feature.paragraph)
        .map((feature) => ({
          title: feature.headline,
          text: feature.paragraph,
          icon: feature.iconUrl,
        }));
      try {
        const wordsmithStories = featureSectionStories(
          await arrivalApi.appCopy("hotel", controller.signal),
        );
        if (!active) return;
        setStories(
          wordsmithStories.length
            ? wordsmithStories
            : cmsStories.length
              ? cmsStories
              : FALLBACK_PILLARS,
        );
      } catch {
        if (active && !controller.signal.aborted) {
          setStories(cmsStories.length ? cmsStories : FALLBACK_PILLARS);
        }
      }
    };

    if (locationCms !== undefined) {
      void resolveStories(locationCms);
    } else {
      void bootstrapApi
        .locations()
        .then((locations) => resolveStories(locations.hotel ?? null))
        .catch(() => {
          if (active && !controller.signal.aborted) setStories(FALLBACK_PILLARS);
        });
    }

    return () => {
      active = false;
      controller.abort();
    };
  }, [locationCms, showQuickSelectProp]);

  const loadCalendar = useCallback(async (startDate: string, endDate: string) => {
    // Studio requests must never hit live Mews endpoints.
    if (isStudioRoute()) return;
    await loadCalendarRange(startDate, endDate, (dates) => {
      setDailyRates((current) => ({ ...current, ...dates }));
    });
  }, []);

  const proceed = (path: "journal" | "rooms") => {
    if (!checkIn || !checkOut || nights <= 0 || !validArrivalGuests(adults, children, infants)) {
      return;
    }
    resetPhotoJourney();
    setPhotoPath(path);
    booking.setSearch({
      checkIn,
      checkOut,
      adults,
      children,
      infants,
      accessible,
      voucherCode: promoCode,
      properties: ["hotel"],
    });
    booking.goTo("results");
  };

  return (
    <div className="min-h-dvh bg-smoke font-body text-paper">
      <Arrive
        heroSrc={locationCms?.heroImageUrl || ARRIVAL_HERO_FALLBACK_URL}
        checkIn={checkIn}
        checkOut={checkOut}
        setRange={(start, end) => {
          setCheckIn(start);
          setCheckOut(end);
        }}
        adults={adults}
        children={children}
        infants={infants}
        setAdults={setAdults}
        setChildren={setChildren}
        setInfants={setInfants}
        accessible={accessible}
        setAccessible={setAccessible}
        location={locationName}
        setLocation={setLocationName}
        promoCode={promoCode}
        setPromoCode={setPromoCode}
        activeSection={activeSection}
        setActiveSection={setActiveSection}
        dailyRates={dailyRates}
        loadCalendar={loadCalendar}
        onMatch={() => proceed("journal")}
        onBrowse={() => proceed("rooms")}
        nights={nights}
        stories={stories}
        showQuickSelect={showQuickSelect}
      />
    </div>
  );
}

function FullFrame({ src, alt, priority }: { src: string; alt: string; priority?: boolean }) {
  return (
    <figure
      className="pointer-events-none absolute inset-0 z-0 m-0 h-full w-full overflow-hidden"
      aria-hidden="true"
    >
      <SmartImage
        sizes="100vw"
        src={src}
        alt={alt}
        className="absolute inset-0 h-full w-full object-cover object-center"
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
      />
      <div className="absolute inset-0 bg-linear-to-t from-smoke via-smoke/65 to-transparent" />
    </figure>
  );
}

export interface ArriveProps {
  heroSrc?: string;
  checkIn: string | null;
  checkOut: string | null;
  setRange: (a: string | null, b: string | null) => void;
  adults: number;
  children: number;
  infants: number;
  setAdults: (n: number) => void;
  setChildren: (n: number) => void;
  setInfants: (n: number) => void;
  accessible: boolean;
  setAccessible: (value: boolean) => void;
  location: string;
  setLocation: (value: string) => void;
  promoCode: string;
  setPromoCode: (value: string) => void;
  activeSection: ActiveDropdownSection;
  setActiveSection: (section: ActiveDropdownSection) => void;
  dailyRates: Record<string, DailyRate>;
  loadCalendar: (startDate: string, endDate: string) => Promise<void>;
  onMatch: () => void;
  onBrowse: () => void;
  nights: number;
  stories: readonly ArrivalStory[] | null;
  showQuickSelect: boolean;
}

export function Arrive(props: ArriveProps) {
  const promoTriggerRef = useRef<HTMLButtonElement>(null);
  const promoMobileTriggerRef = useRef<HTMLButtonElement>(null);
  const nightsTrigger = useRef<HTMLButtonElement>(null);
  const dateEntryTrigger = useRef<HTMLButtonElement | null>(null);
  const [mobileCalendarOpen, setMobileCalendarOpen] = useState(props.nights > 0);
  const [mobilePromoOpen, setMobilePromoOpen] = useState(false);
  const mobilePromoPanel = useRef<HTMLDivElement>(null);
  const [dateEntry, setDateEntry] = useState<"checkIn" | "nights" | null>(null);

  useEffect(() => {
    const query = window.matchMedia("(min-width: 768px)");
    const closeOnDesktop = () => {
      if (query.matches) {
        setDateEntry(null);
        setMobileCalendarOpen(false);
        setMobilePromoOpen(false);
      }
    };
    query.addEventListener("change", closeOnDesktop);
    return () => query.removeEventListener("change", closeOnDesktop);
  }, []);

  const closeMobileCalendar = () => {
    setMobileCalendarOpen(false);
    nightsTrigger.current?.focus();
  };

  useEffect(() => {
    if (!mobilePromoOpen) return;
    let frames = 0;
    let raf = 0;
    const keepInView = () => {
      const panel = mobilePromoPanel.current;
      if (panel) {
        const overflow = panel.getBoundingClientRect().bottom - (window.innerHeight - 12);
        if (overflow > 0) window.scrollBy(0, overflow);
      }
      if (++frames < 20) raf = requestAnimationFrame(keepInView);
    };
    raf = requestAnimationFrame(keepInView);
    return () => cancelAnimationFrame(raf);
  }, [mobilePromoOpen]);

  const ready =
    props.nights > 0 && validArrivalGuests(props.adults, props.children, props.infants);
  const today = propertyToday();
  const availabilityEnd = stayDeparture(today, 365);
  const maxNights = remainingNights(props.checkIn || today, availabilityEnd);
  const childCount = props.children + props.infants;
  const guestLabel = `${props.adults} adult${props.adults === 1 ? "" : "s"}${
    childCount ? ` · ${childCount} child${childCount === 1 ? "" : "ren"}` : ""
  }`;

  return (
    <section className="relative isolate flex min-h-dvh flex-col justify-end bg-smoke">
      <FullFrame
        src={props.heroSrc || ARRIVAL_HERO_FALLBACK_URL}
        alt="Alpine Bathing Suite: clawfoot tub before a forest picture window"
        priority
      />

      <div className="relative z-10 mx-auto w-full max-w-400 px-5 pb-6 pt-28 sm:px-8 lg:pb-10">
        <div className="mx-auto max-w-5xl">
          <div className="mb-8 lg:mb-10">
            <p className="text-balance font-label text-xs uppercase tracking-widest text-paper/80">
              Big Indian, New York · Urban Cowboy Lodge & Resort
            </p>
            <h1 className="mt-3 max-w-[23ch] text-balance font-heading text-4xl leading-none sm:text-5xl lg:text-6xl">
              Come for the soak. Stay for the woods.
            </h1>
          </div>
          <p className="hidden font-label text-xs uppercase tracking-widest text-alpine-linen md:block">
            Pick your arrival and departure dates to continue.
          </p>

          {/* Mobile arrival form */}
          <div className="mt-4 space-y-4 md:hidden" role="search" aria-label="Stay details">
            <NativeSelect
              label="Property"
              aria-label="Property"
              value={props.location}
              options={DEFAULT_LOCATIONS.map((option) => ({
                value: option.name,
                label: option.label,
              }))}
              containerClassName="[&_[data-slot=label]]:text-paper [&_[data-slot=label]]:uppercase [&_[data-slot=label]]:text-xs"
              className="appearance-none! bg-paper! text-smoke!"
              onChange={(event) => props.setLocation(event.target.value)}
            />

            <fieldset className="min-w-0 text-paper">
              <legend className="mb-2 font-label text-xs uppercase text-paper">Guests</legend>
              {(
                [
                  ["Adults", "13+ years", props.adults, props.setAdults, 1],
                  ["Children", "4–12 years", props.children, props.setChildren, 0],
                  ["Infants", "Under 4", props.infants, props.setInfants, 0],
                ] as const
              ).map(([name, age, count, setCount, minimum]) => (
                <GuestCounter
                  variant="on-photo"
                  key={name}
                  label={name}
                  description={age}
                  value={count}
                  min={minimum}
                  max={name === "Infants" ? 10 : Infinity}
                  onChange={setCount}
                  className="border-b border-paper/15 last:border-b-0"
                />
              ))}
            </fieldset>

            <Switch
              size="lg"
              color="light"
              checked={props.accessible}
              onCheckedChange={props.setAccessible}
              aria-label="Accessible room"
              label="Accessible"
              description="ADA rooms"
              containerClassName="[&_[data-slot=label]]:text-paper [&_[data-slot=label]]:uppercase [&_[data-slot=description]]:text-paper/80"
            />

            <div className="min-w-0 space-y-2">
              <Button
                ref={promoMobileTriggerRef}
                type="button"
                variant="outline"
                color="light"
                size="sm"
                fullWidth
                aria-expanded={mobilePromoOpen}
                aria-controls="arrival-mobile-promo"
                onClick={() => setMobilePromoOpen((open) => !open)}
              >
                {props.promoCode ? `Promo code: ${props.promoCode}` : "Promo code (optional)"}
              </Button>
              {mobilePromoOpen && (
                <div ref={mobilePromoPanel} id="arrival-mobile-promo" className="min-w-0">
                  <SearchBarPromoDropdown
                    triggerRef={promoMobileTriggerRef}
                    value={props.promoCode}
                    onChange={props.setPromoCode}
                    className="w-full!"
                    onClose={() => {
                      setMobilePromoOpen(false);
                      promoMobileTriggerRef.current?.focus();
                    }}
                  />
                </div>
              )}
            </div>

            <p className="text-sm text-paper">Select your check-in date and number of nights.</p>
            <div className="grid min-w-0 grid-cols-2 gap-3">
              <div className="min-w-0 space-y-2">
                <p className="font-label text-xs uppercase">Check-in</p>
                <Button
                  type="button"
                  variant="filled"
                  color="light"
                  size="sm"
                  fullWidth
                  className="normal-case!"
                  aria-label={`Check-in: ${displayDate(props.checkIn)}`}
                  aria-haspopup="dialog"
                  onClick={(event) => {
                    dateEntryTrigger.current = event.currentTarget;
                    setDateEntry("checkIn");
                  }}
                >
                  {displayDate(props.checkIn)}
                </Button>
              </div>
              <div className="min-w-0 space-y-2">
                <p className="font-label text-xs uppercase">Number of Nights</p>
                <Button
                  ref={nightsTrigger}
                  type="button"
                  variant="filled"
                  color="light"
                  size="sm"
                  fullWidth
                  className="normal-case!"
                  aria-label={`Number of nights: ${props.nights || "Select nights"}`}
                  disabled={!props.checkIn || maxNights < 1}
                  aria-haspopup="dialog"
                  onClick={(event) => {
                    dateEntryTrigger.current = event.currentTarget;
                    setDateEntry("nights");
                  }}
                >
                  {props.nights
                    ? `${props.nights} ${props.nights === 1 ? "night" : "nights"}`
                    : "Select nights"}
                </Button>
              </div>
            </div>

            {mobileCalendarOpen && props.checkIn && props.nights > 0 && (
              <div
                id="arrival-mobile-calendar"
                role="region"
                aria-label="Stay calendar"
                className="min-w-0 space-y-3"
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    closeMobileCalendar();
                  }
                }}
              >
                <p className="text-xs text-paper/80" role="status">
                  Based on {props.adults} {props.adults === 1 ? "adult" : "adults"},{" "}
                  {props.children} {props.children === 1 ? "child" : "children"} and{" "}
                  {props.infants} {props.infants === 1 ? "infant" : "infants"}
                  {props.promoCode
                    ? `, promo code ${props.promoCode} applied to your search`
                    : ""}
                  .
                </p>
                <InlineDateRangePicker
                  variant="rate-first"
                  stayNights={props.nights}
                  checkIn={props.checkIn || ""}
                  checkOut={props.checkOut || ""}
                  minDate={today}
                  maxDate={availabilityEnd}
                  dailyRates={props.dailyRates}
                  onVisibleRangeChange={props.loadCalendar}
                  onChange={(start, end) => props.setRange(start || null, end || null)}
                />
                <Button
                  type="button"
                  variant="filled"
                  color="light"
                  size="sm"
                  fullWidth
                  disabled={props.nights <= 0}
                  onClick={closeMobileCalendar}
                >
                  Confirm Dates
                </Button>
              </div>
            )}
          </div>

          {mobilePromoOpen && <div aria-hidden="true" className="h-40 md:hidden" />}

          <Dialog
            open={dateEntry !== null}
            onOpenChange={(open) => {
              if (!open) setDateEntry(null);
            }}
          >
            <DialogContent
              size="sm"
              showCloseButton={false}
              finalFocus={() => dateEntryTrigger.current}
              className="max-h-[90dvh] overflow-y-auto"
            >
              <DialogTitle className="text-center font-label text-base uppercase">
                {dateEntry === "nights" ? "Number of Nights" : "Check-in date"}
              </DialogTitle>
              <DialogDescription className="sr-only">
                {dateEntry === "nights"
                  ? "Choose the number of nights, then confirm your stay length."
                  : "Choose a month, day and year, then confirm your arrival."}
              </DialogDescription>
              {dateEntry === "checkIn" && (
                <DateWheelPicker
                  size="small"
                  value={props.checkIn || ""}
                  minDate={today}
                  maxDate={availabilityEnd}
                  onChange={(date) => {
                    const duration = Math.min(props.nights, remainingNights(date, availabilityEnd));
                    props.setRange(
                      ...arrivalRange(date, duration > 0 ? stayDeparture(date, duration) : ""),
                    );
                    setDateEntry(null);
                  }}
                />
              )}
              {dateEntry === "nights" && (
                <NightsWheelPicker
                  size="small"
                  value={props.nights}
                  max={maxNights}
                  onChange={(selectedNights) => {
                    props.setRange(
                      props.checkIn || today,
                      stayDeparture(props.checkIn || today, selectedNights),
                    );
                    setMobileCalendarOpen(true);
                    setDateEntry(null);
                  }}
                />
              )}
              <DialogClose
                render={
                  <Button type="button" variant="transparent" color="dark" size="sm" fullWidth>
                    Cancel
                  </Button>
                }
              />
            </DialogContent>
          </Dialog>

          {/* Desktop expanded search bar */}
          <div className="relative z-20 mt-4 hidden md:block">
            <SearchBarExpanded
              variant="circle"
              showSearchButton={false}
              values={{
                property: props.location,
                checkInDate: displayDate(props.checkIn),
                checkOutDate: displayDate(props.checkOut),
                guests: guestLabel,
                promoCode: props.promoCode || "Add promo",
              }}
              activeSection={props.activeSection}
              onSectionClick={props.setActiveSection}
              promoTriggerRef={promoTriggerRef}
              dropdownPlacement="above"
              constrainAboveToViewport
              className="max-w-none!"
              dropdownSlot={
                <>
                  {props.activeSection === "property" && (
                    <SearchBarLocationDropdown
                      value={props.location}
                      focusOnOpen
                      onChange={props.setLocation}
                      onClose={() => props.setActiveSection(null)}
                      className="max-w-full"
                    />
                  )}
                  {props.activeSection === "dates" && (
                    <DateSearchDropdown
                      variant="external-actions"
                      checkIn={props.checkIn || ""}
                      checkOut={props.checkOut || ""}
                      dailyRates={props.dailyRates}
                      showQuickSelect={props.showQuickSelect}
                      onChange={(checkIn, checkOut) =>
                        props.setRange(checkIn || null, checkOut || null)
                      }
                      onClose={() => props.setActiveSection(null)}
                      onVisibleRangeChange={props.loadCalendar}
                    />
                  )}
                  {props.activeSection === "guests" && (
                    <div className="flex justify-end">
                      <SearchBarGuestDropdown
                        counts={{
                          adults: props.adults,
                          children: props.children,
                          infants: props.infants,
                          accessible: props.accessible,
                        }}
                        onChange={(counts) => {
                          props.setAdults(counts.adults);
                          props.setChildren(counts.children);
                          props.setInfants(counts.infants);
                          props.setAccessible(counts.accessible);
                        }}
                        onClose={() => props.setActiveSection(null)}
                      />
                    </div>
                  )}
                  {props.activeSection === "promo" && (
                    <div className="flex justify-end">
                      <SearchBarPromoDropdown
                        triggerRef={promoTriggerRef}
                        value={props.promoCode}
                        onChange={props.setPromoCode}
                        onApply={(value) => props.setPromoCode(value)}
                        closeOnApply
                        onClose={() => props.setActiveSection(null)}
                      />
                    </div>
                  )}
                </>
              }
            />
          </div>

          <div className="mt-6 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-10">
            <p className="max-w-[48ch] text-balance text-paper/80">
              Find the room that feels right for your stay, or wander through every available room.
            </p>
            <div className="flex flex-col items-stretch gap-3 md:flex-row md:flex-wrap md:items-center lg:justify-end">
              <Button
                type="button"
                variant="filled"
                color="light"
                size="sm"
                trailingIcon={<IconArrowRight className="size-4" />}
                disabled={!ready}
                onClick={() => ready && props.onMatch()}
              >
                Match me with a room
              </Button>
              <Button
                type="button"
                variant="outline"
                color="light"
                size="sm"
                disabled={!ready}
                onClick={() => ready && props.onBrowse()}
              >
                Browse every room
              </Button>
            </div>
          </div>

          {props.stories && props.stories.length > 0 && (
            <div className="mt-8 grid gap-6 md:grid-cols-3 md:gap-10">
              {props.stories.map((story, index) => (
                <article key={`${story.title}-${index}`} className="text-paper">
                  {story.icon ? (
                    <RegistryIcon src={story.icon} size={44} className="mb-3 block" />
                  ) : null}
                  {story.title ? (
                    <h2 className="font-label text-xs font-bold uppercase leading-none tracking-widest text-paper">
                      {story.title}
                    </h2>
                  ) : null}
                  {story.text ? (
                    <p className="mt-2 text-sm leading-relaxed text-paper/75">{story.text}</p>
                  ) : null}
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
