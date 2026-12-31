import { useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import {
  Arrive,
  DatesPage,
  InlineDateRangePicker,
  PhotoArrivalPage,
} from "@components/pages/arrival";
import { arrivalRange, validArrivalGuests } from "@lib/booking/arrivalFields";
import { BookingProvider, useBooking } from "@lib/booking/bookingContext";
import { resetCalendarCache } from "@lib/booking/calendarCache";
import {
  pickerYears,
  propertyToday,
  remainingNights,
  stayDeparture,
  wheelDate,
} from "@lib/booking/dateWheel";
import { resetLocationsCache } from "@lib/api/transport";

beforeAll(() => {
  Object.defineProperty(window, "scrollBy", { value: vi.fn(), writable: true, configurable: true });
  Object.defineProperty(window, "scrollTo", { value: vi.fn(), writable: true, configurable: true });
  if (!window.matchMedia) {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: () => ({
        matches: false,
        media: "",
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }),
    });
  }
});

beforeEach(() => {
  resetCalendarCache();
  resetLocationsCache();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function StayHarness({
  initialNights = 0,
  promoCode = "",
}: {
  initialNights?: number;
  promoCode?: string;
}) {
  const [range, setRange] = useState<[string | null, string | null]>([
    "2027-01-07",
    initialNights ? "2027-01-09" : null,
  ]);
  const nights =
    range[0] && range[1] ? (Date.parse(range[1]) - Date.parse(range[0])) / 86_400_000 : 0;
  return (
    <Arrive
      checkIn={range[0]}
      checkOut={range[1]}
      setRange={(start, end) => setRange([start, end])}
      adults={2}
      children={0}
      infants={0}
      setAdults={vi.fn()}
      setChildren={vi.fn()}
      setInfants={vi.fn()}
      accessible={false}
      setAccessible={vi.fn()}
      location="CATSKILLS"
      setLocation={vi.fn()}
      promoCode={promoCode}
      setPromoCode={vi.fn()}
      activeSection={null}
      setActiveSection={vi.fn()}
      dailyRates={{}}
      loadCalendar={vi.fn().mockResolvedValue(undefined)}
      onMatch={vi.fn()}
      onBrowse={vi.fn()}
      nights={nights}
      stories={null}
      showQuickSelect={false}
    />
  );
}

describe("arrival date and guest helpers", () => {
  it("clamps invalid day-of-month values and handles leap years and DST boundaries", () => {
    expect(wheelDate(2027, 2, 31, "2027-01-01")).toBe("2027-02-28");
    expect(wheelDate(2028, 2, 31, "2027-01-01")).toBe("2028-02-29");
    expect(wheelDate(2027, 1, 5, "2027-01-10")).toBe("2027-01-10");
    expect(wheelDate(2028, 12, 30, "2027-01-01", "2028-01-15")).toBe("2028-01-15");
    expect(stayDeparture("2027-03-13", 2)).toBe("2027-03-15");
    expect(remainingNights("2027-01-07", "2027-01-12")).toBe(5);
    expect(pickerYears(2027)).toEqual([2027, 2028, 2029]);
    // 2027-01-02 02:30 UTC is still 2027-01-01 21:30 EST in America/New_York.
    expect(propertyToday("America/New_York", new Date("2027-01-02T02:30:00Z"))).toBe("2027-01-01");
  });

  it("validates guest bounds and clears invalid departure dates", () => {
    expect(validArrivalGuests(2, 0, 0)).toBe(true);
    expect(validArrivalGuests(0, 0, 0)).toBe(false);
    expect(validArrivalGuests(2, 0, 11)).toBe(false);
    expect(arrivalRange("2027-05-10", "2027-05-08")).toEqual(["2027-05-10", null]);
    expect(arrivalRange("2027-05-10", "2027-05-12")).toEqual(["2027-05-10", "2027-05-12"]);
  });
});

describe("PhotoArrival (Arrive) mobile calendar & promo", () => {
  it("reveals calendar after selecting nights and returns focus on confirm", async () => {
    render(<StayHarness />);
    expect(screen.queryByRole("region", { name: "Stay calendar" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Number of nights: Select nights" }));
    fireEvent.click(await screen.findByRole("button", { name: "Select Nights" }));
    expect(screen.getByRole("region", { name: "Stay calendar" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Confirm Dates" }));
    expect(screen.queryByRole("region", { name: "Stay calendar" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Number of nights: 1" }));
  });

  it("preserves nights when picking another arrival and updates promo summary", () => {
    render(<StayHarness initialNights={2} promoCode="FALL2026" />);
    const calendar = screen.getByRole("region", { name: "Stay calendar" });
    expect(within(calendar).getByRole("status").textContent).toContain(
      "Based on 2 adults, 0 children and 0 infants, promo code FALL2026 applied to your search.",
    );
    expect(within(calendar).queryByText("January 2027")).toBeNull();
    fireEvent.click(within(calendar).getByRole("button", { name: "2027-01-12" }));
    expect(screen.getByRole("button", { name: "Check-in: Jan 12, 2027" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Number of nights: 2" })).toBeTruthy();
    fireEvent.click(within(calendar).getByRole("button", { name: "Next month" }));
    expect(within(calendar).getByText("February 2027")).toBeTruthy();
  });

  it("expands mobile promo, closes on Escape restoring focus, and keeps code label", () => {
    const onPromo = vi.fn();
    render(
      <Arrive
        checkIn={null}
        checkOut={null}
        setRange={vi.fn()}
        adults={2}
        children={0}
        infants={0}
        setAdults={vi.fn()}
        setChildren={vi.fn()}
        setInfants={vi.fn()}
        accessible={false}
        setAccessible={vi.fn()}
        location="CATSKILLS"
        setLocation={vi.fn()}
        promoCode="FALL2026"
        setPromoCode={onPromo}
        activeSection={null}
        setActiveSection={vi.fn()}
        dailyRates={{}}
        loadCalendar={vi.fn().mockResolvedValue(undefined)}
        onMatch={vi.fn()}
        onBrowse={vi.fn()}
        nights={0}
        stories={null}
        showQuickSelect={false}
      />,
    );
    const trigger = screen.getByRole("button", { name: "Promo code: FALL2026" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByPlaceholderText("Promo/Group Code")).toHaveProperty("value", "FALL2026");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.getElementById("arrival-mobile-promo")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("disables fixed-duration dates that extend past maxDate", () => {
    const onChange = vi.fn();
    render(
      <InlineDateRangePicker
        checkIn="2027-01-07"
        checkOut="2027-01-09"
        stayNights={2}
        minDate="2027-01-01"
        maxDate="2027-01-15"
        onChange={onChange}
      />,
    );
    const tooLate = screen.getByRole("button", { name: "2027-01-14" });
    expect((tooLate as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(tooLate);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "2027-01-13" }));
    expect(onChange).toHaveBeenCalledWith("2027-01-13", "2027-01-15");
  });

  it("resolves Wordsmith app-copy stories when featureSectionEnabled is true", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/content/locations")) {
        return new Response(
          JSON.stringify({
            locations: {
              hotel: {
                id: "loc-1",
                fullLocationName: "Catskills",
                enableEventDatesQuickSelection: false,
                featureSectionEnabled: true,
                features: [],
                city: "Big Indian",
                state: "NY",
                privacyPolicyUrl: null,
                termsConditionsUrl: null,
                accessibilityUrl: null,
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/api/content/app-copy")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                copyKey: "feature_section.headline_1",
                groupName: "Feature Section",
                portalName: "H1",
                valueType: "text",
                text: "Live Wordsmith Title",
                iconPath: null,
              },
              {
                copyKey: "feature_section.paragraph_1",
                groupName: "Feature Section",
                portalName: "P1",
                valueType: "text",
                text: "Live Wordsmith Paragraph",
                iconPath: null,
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ dates: {}, generatedAt: null, stale: false, refreshing: false }), {
        status: 200,
      });
    });

    render(
      <BookingProvider>
        <PhotoArrivalPage />
      </BookingProvider>,
    );
    await waitFor(() => {
      expect(screen.getByText("Live Wordsmith Title")).toBeTruthy();
      expect(screen.getByText("Live Wordsmith Paragraph")).toBeTruthy();
    });
  });
});

describe("DatesPage (Card mode) validation, advisories, and submission", () => {
  it("shows missing-dates error, cached min-night advisory, updates guests/ADA/promo, and persists URL on submit", async () => {
    window.history.replaceState(null, "", "/?in=2027-06-01&out=2027-06-02&adults=2");
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/mews/calendar")) {
        return new Response(
          JSON.stringify({
            dates: {
              "2027-06-01": { amount: 0, currency: "USD", available: true, minNights: 3 },
            },
            generatedAt: new Date().toISOString(),
            stale: false,
            refreshing: false,
          }),
          { status: 200 },
        );
      }
      if (url.includes("/api/content/locations")) {
        return new Response(
          JSON.stringify({
            locations: {
              hotel: {
                id: "loc-1",
                fullLocationName: "Catskills",
                enableEventDatesQuickSelection: true,
                featureSectionEnabled: false,
                features: [],
                city: "Big Indian",
                state: "NY",
                privacyPolicyUrl: null,
                termsConditionsUrl: null,
                accessibilityUrl: null,
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    render(
      <BookingProvider>
        <DatesPage />
      </BookingProvider>,
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Calendar guidance currently shows a minimum 3-night stay/),
      ).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /Guests/ }));
    fireEvent.click(screen.getByRole("button", { name: "Increase adult guests" }));
    fireEvent.click(screen.getByRole("switch"));

    fireEvent.click(screen.getByRole("button", { name: /Promo/ }));
    fireEvent.change(screen.getByPlaceholderText("Promo/Group Code"), {
      target: { value: "SAVE20" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply promo code" }));

    fireEvent.click(screen.getByRole("button", { name: "Search accommodations" }));
    await waitFor(() => {
      const qs = new URLSearchParams(window.location.search);
      expect(qs.get("step")).toBe("results");
      expect(qs.get("adults")).toBe("3");
      expect(qs.get("accessible")).toBe("1");
      expect(qs.get("voucher")).toBe("SAVE20");
    });
  });

  it("blocks submit when dates are missing", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ dates: {}, generatedAt: null, stale: false, refreshing: false }), {
        status: 200,
      }),
    );

    render(
      <BookingProvider>
        <DatesPage />
      </BookingProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Search accommodations" }));
    expect(screen.getByRole("alert").textContent).toBe("Choose your check-in and check-out dates.");
  });

  it("skips duplicate siteSettings fetches when props are provided and resets local form state on resetAll()", async () => {
    window.history.replaceState(null, "", "/?in=2027-06-01&out=2027-06-03&adults=3");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ dates: {}, generatedAt: null, stale: false, refreshing: false }), {
        status: 200,
      }),
    );

    function ResetHarness() {
      const { resetAll, resetVersion } = useBooking();
      return (
        <>
          <button type="button" onClick={resetAll}>
            Reset Home
          </button>
          <DatesPage
            key={resetVersion}
            showQuickSelect
            location={{
              id: "loc-1",
              fullLocationName: "Catskills",
              enableEventDatesQuickSelection: true,
              featureSectionEnabled: false,
              features: [],
              city: "Big Indian",
              state: "NY",
              privacyPolicyUrl: null,
              termsConditionsUrl: null,
              accessibilityUrl: null,
            }}
          />
        </>
      );
    }

    render(
      <BookingProvider>
        <ResetHarness />
      </BookingProvider>,
    );

    expect(screen.getByText(/2 nights · 3 guests/)).toBeTruthy();
    const calledSiteSettings = fetchMock.mock.calls.some(([url]) =>
      String(url).includes("/api/content/site-settings"),
    );
    expect(calledSiteSettings).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Reset Home" }));
    await waitFor(() => {
      expect(screen.queryByText(/2 nights · 3 guests/)).toBeNull();
    });
  });
});
