import { useCallback, useEffect, useRef, useState } from "react";
import { bootstrapApi, isStudioRoute } from "@lib/api/transport";
import { DEFAULT_PROPERTIES, useBooking } from "@lib/booking/bookingContext";
import { loadCalendarRange, visibleMonthRange } from "@lib/booking/calendarCache";
import { fmtDate, nights as countNights } from "@lib/formatting/format";
import type { DailyRate } from "@/types/calendar-restrictions";
import type { BookingLocationCms } from "@/types/location-cms";
import { DateSearchDropdown } from "./DateSearchDropdown";
import { SearchBarExpanded, type ActiveDropdownSection } from "./SearchBarExpanded";
import { SearchBarGuestDropdown } from "./SearchBarGuestDropdown";
import { SearchBarLocationDropdown } from "./SearchBarLocationDropdown";
import { SearchBarPromoDropdown } from "./SearchBarPromoDropdown";

const PILLARS = [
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
] as const;

function displayDate(value: string): string {
  return value ? fmtDate(value) : "Add dates";
}

export interface DatesPageProps {
  location?: BookingLocationCms | null;
}

export function DatesPage({ location: locationCms }: DatesPageProps) {
  const booking = useBooking();
  const [form, setForm] = useState({
    checkIn: booking.checkIn || "",
    checkOut: booking.checkOut || "",
    adults: booking.adults || 2,
    children: booking.children || 0,
    infants: booking.infants || 0,
    accessible: booking.accessible ?? false,
    voucherCode: booking.voucherCode || "",
    properties: booking.properties?.length ? booking.properties : DEFAULT_PROPERTIES,
  });
  const [locationLabel, setLocationLabel] = useState("CATSKILLS");
  const [activeSection, setActiveSection] = useState<ActiveDropdownSection>(null);
  const promoTriggerRef = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState("");
  const [dailyRates, setDailyRates] = useState<Record<string, DailyRate>>({});
  const [showQuickSelect, setShowQuickSelect] = useState(
    locationCms?.enableEventDatesQuickSelection === true,
  );

  useEffect(() => {
    let active = true;
    void Promise.all([bootstrapApi.locations(), bootstrapApi.siteSettings()])
      .then(([locations, settings]) => {
        if (!active) return;
        setShowQuickSelect(
          settings
            ? settings.settings.enableEventDatesQuickSelection
            : locations.hotel?.enableEventDatesQuickSelection === true,
        );
      })
      .catch(() => {
        if (active) setShowQuickSelect(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadCalendar = useCallback(async (startDate: string, endDate: string) => {
    // Studio requests must never hit live Mews endpoints.
    if (isStudioRoute()) return;
    await loadCalendarRange(startDate, endDate, (dates) => {
      setDailyRates((current) => ({ ...current, ...dates }));
    });
  }, []);

  useEffect(() => {
    const range = visibleMonthRange(form.checkIn);
    void loadCalendar(range.startDate, range.endDate);
  }, [form.checkIn, loadCalendar]);

  const displayedChildCount = form.children + form.infants;
  const guestCount = form.adults + displayedChildCount;
  const nightCount = countNights(form.checkIn, form.checkOut);
  const selectedRate = form.checkIn ? dailyRates[form.checkIn] : undefined;
  const selectedMinimumNights = selectedRate?.minNights;
  const cachedRestrictionConflict =
    nightCount > 0 &&
    (Boolean(selectedMinimumNights && nightCount < selectedMinimumNights) ||
      Boolean(selectedRate?.invalidStayLengths?.includes(nightCount)));
  const guestLabel = `${form.adults} adult${form.adults === 1 ? "" : "s"}${
    displayedChildCount
      ? ` · ${displayedChildCount} child${displayedChildCount === 1 ? "" : "ren"}`
      : ""
  }`;

  function setDates(checkIn: string, checkOut: string, close = false) {
    setForm((current) => ({ ...current, checkIn, checkOut }));
    setError("");
    if (close) setActiveSection(null);
  }

  function submit() {
    if (!form.checkIn || !form.checkOut) {
      setError("Choose your check-in and check-out dates.");
      setActiveSection("dates");
      return;
    }
    if (form.checkOut <= form.checkIn) {
      setError("Check-out must be after check-in.");
      setActiveSection("dates");
      return;
    }
    setError("");
    booking.setSearch(form);
    booking.goTo("results");
  }

  return (
    <section className="bg-background pb-10 pt-12 text-foreground md:pt-16">
      <div className="mx-auto max-w-400 px-4 text-center sm:px-6 lg:px-8">
        <p className="mb-2 font-number text-xs font-bold uppercase tracking-widest text-accent">
          {locationCms?.city && locationCms?.state
            ? `${locationCms.city}, ${locationCms.state}`
            : "Catskills · Big Indian, NY"}
        </p>
        <h1 className="font-heading text-4xl font-bold uppercase leading-none tracking-wider sm:text-5xl">
          Book Your Stay
        </h1>
        <p className="mt-4 font-body text-lg text-foreground/80 sm:text-xl">
          Arrive as Strangers. Leave as Friends.
        </p>
      </div>

      <div className="relative z-20 mx-auto mt-10 max-w-400 px-4 sm:px-6 lg:px-8">
        <div className="mx-auto w-full max-w-264.25">
          <SearchBarExpanded
            variant="circle"
            values={{
              property: locationLabel,
              checkInDate: displayDate(form.checkIn),
              checkOutDate: displayDate(form.checkOut),
              guests: guestLabel,
              promoCode: form.voucherCode || "Add promo",
            }}
            activeSection={activeSection}
            onSectionClick={setActiveSection}
            promoTriggerRef={promoTriggerRef}
            onSearch={submit}
            className="w-full!"
            dropdownSlot={
              <>
                {activeSection === "property" && (
                  <SearchBarLocationDropdown
                    value={locationLabel}
                    focusOnOpen
                    onChange={setLocationLabel}
                    onClose={() => setActiveSection(null)}
                    className="max-w-full"
                  />
                )}

                {activeSection === "dates" && (
                  <DateSearchDropdown
                    checkIn={form.checkIn}
                    checkOut={form.checkOut}
                    dailyRates={dailyRates}
                    showQuickSelect={showQuickSelect}
                    onChange={(checkIn, checkOut) => setDates(checkIn, checkOut)}
                    onClose={() => setActiveSection(null)}
                    onVisibleRangeChange={loadCalendar}
                  />
                )}

                {activeSection === "guests" && (
                  <div className="flex justify-end">
                    <SearchBarGuestDropdown
                      counts={{
                        adults: form.adults,
                        children: form.children,
                        infants: form.infants,
                        accessible: form.accessible,
                      }}
                      onChange={(values) => {
                        setForm((current) => ({
                          ...current,
                          adults: values.adults,
                          children: values.children,
                          infants: values.infants,
                          accessible: values.accessible,
                        }));
                      }}
                      onClose={() => setActiveSection(null)}
                      className="max-w-full"
                    />
                  </div>
                )}

                {activeSection === "promo" && (
                  <div className="flex justify-end">
                    <SearchBarPromoDropdown
                      triggerRef={promoTriggerRef}
                      value={form.voucherCode}
                      onChange={(voucherCode) =>
                        setForm((current) => ({ ...current, voucherCode }))
                      }
                      onApply={(voucherCode) => {
                        setForm((current) => ({ ...current, voucherCode }));
                      }}
                      closeOnApply
                      onClose={() => setActiveSection(null)}
                    />
                  </div>
                )}
              </>
            }
          />

          {error ? (
            <p role="alert" className="mt-3 text-left font-body text-sm font-semibold text-destructive">
              {error}
            </p>
          ) : null}

          {!error && nightCount > 0 ? (
            <div className="mt-3 text-left">
              <p className="font-body text-xs text-muted-foreground">
                {nightCount} night{nightCount === 1 ? "" : "s"} · {guestCount} guest
                {guestCount === 1 ? "" : "s"}
              </p>
              {cachedRestrictionConflict ? (
                <p className="mt-1 font-body text-xs font-semibold text-accent">
                  {selectedMinimumNights && nightCount < selectedMinimumNights
                    ? `Calendar guidance currently shows a minimum ${selectedMinimumNights}-night stay for this arrival. Search will verify live availability.`
                    : "Calendar guidance currently shows a restriction affecting this stay length. Search will verify live availability."}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <div className="mx-auto mt-16 max-w-400 px-4 sm:px-6 lg:px-8">
        <div className="mx-auto grid max-w-5xl gap-12 md:grid-cols-3">
          {PILLARS.map((pillar) => (
            <article key={pillar.title} className="text-center text-foreground md:text-left">
              <span
                aria-hidden="true"
                className="mx-auto mb-4 block h-14 w-14 bg-current md:mx-0"
                style={{
                  WebkitMask: `url("${pillar.icon}") center / contain no-repeat`,
                  mask: `url("${pillar.icon}") center / contain no-repeat`,
                }}
              />
              <h2 className="font-label text-base font-bold uppercase tracking-wider">
                {pillar.title}
              </h2>
              <p className="mt-2 font-body text-sm leading-relaxed text-foreground/75">
                {pillar.text}
              </p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
