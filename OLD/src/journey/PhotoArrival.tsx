/**
 * Photo-first arrival screen, ported from visual-booking-flow/src/routes/journey.tsx.
 * Only the editorial UI is imported; stay criteria use the canonical BookingProvider.
 */
import { SmartImage } from "@components/global";
import { useCallback, useEffect, useRef, useState } from "react";
import { useBooking } from "../state/booking";
import { ROOM_IMAGE_ASSETS } from "../data/roomImagePlaceholders";
import { resetPhotoJourney } from "./photoSession";
import { Button } from "../components/ui/Button";
import { SearchBarExpanded, type ActiveDropdownSection } from "../components/booking/search/SearchBarExpanded";
import { SearchBarGuestDropdown } from "../components/booking/search/SearchBarGuestsDropdown";
import { SearchBarLocationDropdown, DEFAULT_LOCATIONS } from "../components/booking/search/SearchBarLocationDropdown";
import { SearchBarPromoDropdown } from "../components/booking/search/SearchBarPromoDropdown";
import { DateSearchDropdown } from "../components/booking/search/DateSearchDropdown";
import { InlineDateRangePicker, type DailyRate } from "../components/booking/search/InlineDateRangePicker";
import { Switch } from "../components/ui/switch";
import { GuestCounter } from "../components/booking/search/GuestCounter";
import { NightsWheelPicker } from "../components/booking/search/NightsWheelPicker";
import { stayDeparture, remainingNights } from "../components/booking/search/dateWheel";
import { DateWheelPicker } from "../components/booking/search/DateWheelPicker";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { arrivalRange, validArrivalGuests } from "./arrivalFields";
import { api } from "../lib/api";
import { fetchPublishedSiteSettings } from "../lib/siteSettingsClient";
import { featureSectionStories } from "../types/app-copy";

const HERO = ROOM_IMAGE_ASSETS.ALPINE_BATHING_SUITE;
const label = "font-label text-[11px] uppercase tracking-[0.22em]";
type ArrivalStory = {
  title: string;
  text: string;
  icon: string | null;
};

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

const displayDate = (value: string | null) => {
  if (!value) return "Add dates";
  return new Date(`${value}T12:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

export function PhotoArrival() {
  const booking = useBooking();
  const [checkIn, setCheckIn] = useState<string | null>(booking.checkIn || null);
  const [checkOut, setCheckOut] = useState<string | null>(booking.checkOut || null);
  const [adults, setAdults] = useState(booking.adults);
  const [children, setChildren] = useState(booking.children);
  const [infants, setInfants] = useState(booking.infants);
  const [accessible, setAccessible] = useState(false);
  const [location, setLocation] = useState("CATSKILLS");
  const [promoCode, setPromoCode] = useState(booking.voucherCode);
  const [activeSection, setActiveSection] = useState<ActiveDropdownSection>(null);
  const [dailyRates, setDailyRates] = useState<Record<string, DailyRate>>({});
  const [stories, setStories] = useState<readonly ArrivalStory[] | null>(null);
  const [showQuickSelect, setShowQuickSelect] = useState(false);
  const nights = checkIn && checkOut ? Math.max(0, Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86400000)) : 0;

  useEffect(() => {
    let active = true;
    void Promise.all([api.locations(), fetchPublishedSiteSettings()]).then(async ([locations, settings]) => {
      if (!active) return;
      const locationContent = locations.hotel;
      const published = settings?.settings;
      setShowQuickSelect(published
        ? published.enableEventDatesQuickSelection
        : locationContent?.enableEventDatesQuickSelection === true);
      if (!locationContent) {
        setStories(FALLBACK_PILLARS);
        return;
      }
      // The Worker resolves the canonical booking.enable_feature_section setting.
      const featureEnabled = locationContent.featureSectionEnabled === true;
      if (!featureEnabled) {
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
      // Wordsmith Feature Section (six text + three icon fields) is the live
      // authority when published copy resolves for this property; legacy CMS
      // features and the bundled pillars remain fallbacks in that order.
      // The Worker resolves the "hotel" Mews property binding to the canonical
      // D1 location independently of the active content source; unresolved
      // properties fall back to tenant copy, then the legacy chains below.
      const wordsmithStories = featureSectionStories(await api.appCopy("hotel"));
      if (!active) return;
      setStories(wordsmithStories.length ? wordsmithStories : cmsStories.length ? cmsStories : FALLBACK_PILLARS);
    }).catch(() => {
      if (active) setStories(FALLBACK_PILLARS);
    });
    return () => { active = false; };
  }, []);

  const loadCalendar = useCallback(async (startDate: string, endDate: string) => {
    try {
      const response = await api.calendar({ startDate, endDate, property: "hotel", currencyCode: "USD" });
      setDailyRates((current) => ({ ...current, ...response.dates }));
    } catch {
      // Calendar guidance is supplemental; live availability is still verified by Search.
    }
  }, []);

  const proceed = (path: "journal" | "rooms") => {
    if (!checkIn || !checkOut || nights <= 0 || !validArrivalGuests(adults, children, infants)) return;
    // The journey flag is presentation state and is kept in the Studio URL or
    // production Photo journey; it never overrides pricing or eligibility.
    const url = new URL(window.location.href);
    resetPhotoJourney();
    url.searchParams.set("photoPath", path);
    window.history.replaceState({}, "", url);
    booking.setSearch({
      checkIn, checkOut, adults, children, infants, voucherCode: promoCode, properties: ["hotel"],
    });
    booking.goTo("results");
  };
  return (
    <div className="min-h-dvh bg-smoke font-body text-paper">
      <Arrive
        checkIn={checkIn}
        checkOut={checkOut}
        setRange={(start, end) => { setCheckIn(start); setCheckOut(end); }}
        adults={adults}
        children={children}
        setAdults={setAdults}
        setChildren={setChildren}
        infants={infants}
        setInfants={setInfants}
        accessible={accessible}
        setAccessible={setAccessible}
        location={location}
        setLocation={setLocation}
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
    <figure className="pointer-events-none absolute inset-0 z-0 m-0 h-full w-full overflow-hidden" aria-hidden="true">
      <SmartImage
        sizes="100vw"
        src={src}
        alt={alt}
        className="absolute inset-0 h-full w-full object-cover object-center"
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
      />
      {/* The entire arrival viewport, not only the former short image, gets the gradient. */}
      <div className="absolute inset-0 bg-linear-to-t from-smoke via-smoke/65 to-transparent" />
    </figure>
  );
}

/* ---------------- 01 Arrive ---------------- */

export function Arrive(props: {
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
  /** Optional prefix for root-relative icon URLs when hosted under a base path. */
  imageBaseUrl?: string;
}) {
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
      if (query.matches) { setDateEntry(null); setMobileCalendarOpen(false); setMobilePromoOpen(false); }
    };
    query.addEventListener("change", closeOnDesktop);
    return () => query.removeEventListener("change", closeOnDesktop);
  }, []);
  const closeMobileCalendar = () => {
    setMobileCalendarOpen(false);
    nightsTrigger.current?.focus();
  };
  // The arrival form is anchored to the bottom of the screen, so an inline
  // expansion can land below the fold. The surrounding layout keeps settling
  // after the panel mounts, so re-check each frame until the panel is fully in
  // view instead of trusting a single scroll.
  useEffect(() => {
    if (!mobilePromoOpen) return;
    let frames = 0;
    let raf = 0;
    const keepInView = () => {
      const panel = mobilePromoPanel.current;
      if (panel) {
        // Keep a small breathing gap so the panel never sits flush with the edge.
        const overflow = panel.getBoundingClientRect().bottom - (window.innerHeight - 12);
        if (overflow > 0) window.scrollBy(0, overflow);
      }
      if (++frames < 20) raf = requestAnimationFrame(keepInView);
    };
    raf = requestAnimationFrame(keepInView);
    return () => cancelAnimationFrame(raf);
  }, [mobilePromoOpen]);
  const ready = props.nights > 0 && validArrivalGuests(props.adults, props.children, props.infants);
  const today = new Date().toISOString().slice(0, 10);
  const availabilityEnd = stayDeparture(today, 365);
  const maxNights = remainingNights(props.checkIn || today, availabilityEnd);
  const childCount = props.children + props.infants;
  const guestLabel = `${props.adults} adult${props.adults === 1 ? "" : "s"}${
    childCount ? ` · ${childCount} child${childCount === 1 ? "" : "ren"}` : ""
  }`;

  return (
    <section className="relative isolate flex min-h-dvh flex-col justify-end bg-smoke">
      <FullFrame src={HERO} alt="Alpine Bathing Suite: clawfoot tub before a forest picture window" priority />

      <div className="relative z-10 mx-auto w-full max-w-[1600px] px-5 pb-6 pt-28 sm:px-8 lg:pb-10">
        <div className="mx-auto max-w-5xl">
          <div className="mb-8 lg:mb-10">
            <p className={`${label} text-balance text-paper/80`}>Big Indian, New York · Urban Cowboy Lodge & Resort</p>
            <h1 className="mt-3 max-w-[23ch] text-balance font-heading text-4xl leading-none sm:text-5xl lg:text-6xl">
              Come for the soak. Stay for the woods.
            </h1>
          </div>
          <p className={`${label} hidden text-alpine-linen md:block`}>Pick your arrival and departure dates to continue.</p>

          <div className="mt-4 space-y-4 md:hidden" role="search" aria-label="Stay details">
            <label className="block space-y-2 font-label text-xs uppercase">
              <span>Property</span>
              <select aria-label="Property" value={props.location} onChange={(event) => props.setLocation(event.target.value)}
                className="h-12 w-full rounded-md border border-input bg-input px-3 font-body text-base text-input-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {DEFAULT_LOCATIONS.map((option) => <option key={option.id} value={option.name}>{option.label}</option>)}
              </select>
            </label>
            <fieldset className="min-w-0 text-paper">
              <legend className="mb-2 font-label text-xs uppercase text-paper">Guests</legend>
              {([
                ["Adults", "13+ years", props.adults, props.setAdults, 1],
                ["Children", "4–12 years", props.children, props.setChildren, 0],
                ["Infants", "Under 4", props.infants, props.setInfants, 0],
              ] as const).map(([name, age, count, setCount, minimum]) => (
                <GuestCounter variant="on-photo" key={name} label={name} description={age} value={count} min={minimum}
                  max={name === "Infants" ? 10 : Infinity} onChange={setCount} className="border-b border-paper/15 last:border-b-0" />
              ))}
            </fieldset>
            <label className="flex min-h-12 cursor-pointer items-center gap-3 py-2 text-paper">
              <Switch size="large" variant="on-photo" checked={props.accessible} onCheckedChange={props.setAccessible} aria-label="Accessible room" />
              <span><span className="block font-label text-sm uppercase">Accessible</span><span className="block text-xs text-paper/80">ADA rooms</span></span>
            </label>
            <div className="min-w-0 space-y-2">
              <Button ref={promoMobileTriggerRef} type="button" variant="outline" colorScheme="light" size="small"
                className="w-full" aria-expanded={mobilePromoOpen} aria-controls="arrival-mobile-promo"
                onClick={() => setMobilePromoOpen((open) => !open)}>
                {props.promoCode ? `Promo code: ${props.promoCode}` : "Promo code (optional)"}
              </Button>
              {mobilePromoOpen && (
                <div ref={mobilePromoPanel} id="arrival-mobile-promo"
                  className="min-w-0 [&>div]:w-full [&>div]:max-w-none">
                  <SearchBarPromoDropdown
                    triggerRef={promoMobileTriggerRef}
                    value={props.promoCode}
                    onChange={props.setPromoCode}
                    onClose={() => { setMobilePromoOpen(false); promoMobileTriggerRef.current?.focus(); }}
                  />
                </div>
              )}
            </div>
            <p className="text-sm text-paper">Select your check-in date and number of nights.</p>
            <div className="grid min-w-0 grid-cols-2 gap-3">
              <div className="min-w-0 space-y-2">
                <p className="font-label text-xs uppercase">Check-in</p>
                <Button type="button" variant="filled" colorScheme="light" size="small" textCase="title" className="w-full"
                  aria-label={`Check-in: ${displayDate(props.checkIn)}`} aria-haspopup="dialog"
                  onClick={(event) => { dateEntryTrigger.current = event.currentTarget; setDateEntry("checkIn"); }}>
                  {displayDate(props.checkIn)}
                </Button>
              </div>
              <div className="min-w-0 space-y-2">
                <p className="font-label text-xs uppercase">Number of Nights</p>
                <Button type="button" variant="filled" colorScheme="light" size="small" textCase="title" className="w-full"
                  ref={nightsTrigger} aria-label={`Number of nights: ${props.nights || "Select nights"}`} disabled={!props.checkIn || maxNights < 1} aria-haspopup="dialog"
                  onClick={(event) => { dateEntryTrigger.current = event.currentTarget; setDateEntry("nights"); }}>
                  {props.nights ? `${props.nights} ${props.nights === 1 ? "night" : "nights"}` : "Select nights"}
                </Button>
              </div>
            </div>
            {mobileCalendarOpen && props.checkIn && props.nights > 0 && (
              <div id="arrival-mobile-calendar" role="region" aria-label="Stay calendar" className="min-w-0 space-y-3"
                onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); closeMobileCalendar(); } }}>
                <p className="text-xs text-paper/80" role="status">Based on {props.adults} {props.adults === 1 ? "adult" : "adults"}, {props.children} {props.children === 1 ? "child" : "children"} and {props.infants} {props.infants === 1 ? "infant" : "infants"}{props.promoCode ? `, promo code ${props.promoCode} applied to your search` : ""}.</p>
                <InlineDateRangePicker variant="rate-first" stayNights={props.nights} checkIn={props.checkIn || ""} checkOut={props.checkOut || ""} minDate={today} maxDate={availabilityEnd}
                  dailyRates={props.dailyRates} onVisibleRangeChange={props.loadCalendar}
                  onChange={(start, end) => props.setRange(start || null, end || null)} />
                <Button type="button" variant="filled" colorScheme="light" size="small" className="w-full"
                  disabled={props.nights <= 0} onClick={closeMobileCalendar}>Confirm Dates</Button>
              </div>
            )}
          </div>

          {/* Room to scroll the expanded promo panel fully into view on a bottom-anchored form. */}
          {mobilePromoOpen && <div aria-hidden="true" className="h-40 md:hidden" />}

          <DialogPrimitive.Root open={dateEntry !== null} onOpenChange={(open) => { if (!open) setDateEntry(null); }}>
            <DialogPrimitive.Portal>
              <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-smoke/80" />
              <DialogPrimitive.Content className="fixed inset-x-4 top-1/2 z-50 mx-auto max-h-[90dvh] max-w-sm -translate-y-1/2 overflow-y-auto rounded-control-xs border border-input-border/15 bg-input p-4 text-input-foreground shadow-float"
                onCloseAutoFocus={(event) => {
                  event.preventDefault();
                  dateEntryTrigger.current?.focus();
                }}>
                <DialogPrimitive.Title className="text-center font-label text-base uppercase">{dateEntry === "nights" ? "Number of Nights" : "Check-in date"}</DialogPrimitive.Title>
                <DialogPrimitive.Description className="sr-only">{dateEntry === "nights" ? "Choose the number of nights, then confirm your stay length." : "Choose a month, day and year, then confirm your arrival."}</DialogPrimitive.Description>
                {dateEntry === "checkIn" && <DateWheelPicker size="small" value={props.checkIn || ""}
                  minDate={today} maxDate={availabilityEnd}
                  onChange={(date) => {
                    const duration = Math.min(props.nights, remainingNights(date, availabilityEnd));
                    props.setRange(...arrivalRange(date, duration > 0 ? stayDeparture(date, duration) : ""));
                    setDateEntry(null);
                  }} />}
                {dateEntry === "nights" && <NightsWheelPicker size="small" value={props.nights} max={maxNights}
                  onChange={(nights) => {
                    props.setRange(props.checkIn || today, stayDeparture(props.checkIn || today, nights));
                    setMobileCalendarOpen(true);
                    setDateEntry(null);
                  }} />}
                <DialogPrimitive.Close asChild><Button type="button" variant="transparent" colorScheme="dark" size="small" className="w-full">Cancel</Button></DialogPrimitive.Close>
              </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
          </DialogPrimitive.Root>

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
                      onChange={(checkIn, checkOut) => props.setRange(checkIn || null, checkOut || null)}
                      onClose={() => props.setActiveSection(null)}
                      onVisibleRangeChange={props.loadCalendar}
                    />
                  )}
                  {props.activeSection === "guests" && (
                    <div className="flex justify-end">
                      <SearchBarGuestDropdown
                        counts={{ adults: props.adults, children: props.children, infants: props.infants, accessible: props.accessible }}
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
                        onApply={(value) => {
                          props.setPromoCode(value);
                        }}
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
            <div>
              <p className="max-w-[48ch] text-balance text-paper/80">
                Find the room that feels right for your stay, or wander through every available room.
              </p>
            </div>
            <div className="flex flex-col items-stretch gap-3 md:flex-row md:flex-wrap md:items-center lg:justify-end">
              <Button
                type="button"
                variant="filled"
                colorScheme="light"
                size="small"
                hasIcon
                icon={<span aria-hidden="true" className="inline-block size-4 shrink-0 bg-current" style={{ WebkitMask: `url("${props.imageBaseUrl ?? ""}/assets/icons/ui/arrow-right.svg") center / contain no-repeat`, mask: `url("${props.imageBaseUrl ?? ""}/assets/icons/ui/arrow-right.svg") center / contain no-repeat` }} />}
                disabled={!ready}
                onClick={() => ready && props.onMatch()}
              >
                Match me with a room
              </Button>
              <Button type="button" variant="outline" colorScheme="light" size="small" disabled={!ready} onClick={() => ready && props.onBrowse()}>
                Browse every room
              </Button>
            </div>
          </div>

          {props.stories && props.stories.length > 0 && (
            <div className="mt-8 grid gap-6 md:grid-cols-3 md:gap-10">
              {props.stories.map((story, index) => (
                <article key={`${story.title}-${index}`} className="text-paper">
                  {story.icon && (
                    <span
                      aria-hidden="true"
                      className="mb-3 block size-11 bg-current"
                      style={{
                        WebkitMask: `url("${story.icon}") center / contain no-repeat`,
                        mask: `url("${story.icon}") center / contain no-repeat`,
                      }}
                    />
                  )}
                  {story.title && <h2 className={`${label} font-bold leading-none text-paper`}>{story.title}</h2>}
                  {story.text && <p className="mt-2 text-sm leading-relaxed text-paper/75">{story.text}</p>}
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
