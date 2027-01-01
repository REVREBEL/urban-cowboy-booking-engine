import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { buildCancellationTimeline } from "../src/lib/rates/cancellationTimeline";
import { resolvePolicyLanguage } from "../src/lib/rates/policyLanguage";
import { resolveRateCardConfig } from "../src/lib/rates/rateCardConfig";
import { cancellationConfirmation } from "../src/lib/rates/rateCardLiveContent";
import {
  depositShareForRate,
  pricingForRate,
  sortRatesByConfig,
  timelineForRate,
} from "../src/lib/rates/ratePricing";
import { ProductionRateTray } from "../src/components/pages/rates/ProductionRateTray";
import { RateCardLab } from "../src/components/pages/rates/RateCardLab";
import { BasicPolicyTimeline } from "../src/components/pages/rates/BasicPolicyTimeline";
import { BookingProvider, useBooking } from "../src/lib/booking/bookingContext";
import { studioPhotoRoomCatalog } from "../src/lib/rooms/studioFixtures";
import type { ShapedRate } from "../src/types/mews";
import type { RateCardConfig } from "../src/types/rate-card";

const flexRate: ShapedRate = {
  rateId: "r-flex",
  rateGroupId: "rg-flex",
  knownRateGroup: "FLEXIBLE",
  name: "Flexible Rate",
  description: "Change plans freely.",
  isPrivate: false,
  currency: "USD",
  totalGross: 1000,
  totalNet: 880,
  totalTax: 120,
  perNightGross: 500,
  perNightNet: 440,
  perNightTax: 60,
  maxGross: null,
  maxNet: null,
  maxTax: null,
  citySejour: null,
  settlement: {
    type: "Automatic",
    action: "ChargeCreditCard",
    isAutomatic: true,
    trigger: "Confirmation",
    offset: null,
    value: 50,
    flatValue: null,
    currencyCode: "USD",
    maximumTimeUnits: null,
  },
};

const nonRefRate: ShapedRate = {
  ...flexRate,
  rateId: "r-nr",
  knownRateGroup: "NON_REFUNDABLE",
  name: "Non-Refundable",
  totalGross: 850,
  totalTax: 100,
  perNightGross: 425,
};

const unavailableRate: ShapedRate = {
  ...flexRate,
  rateId: "r-unavail",
  name: "Unavailable Rate",
  totalGross: null,
  totalNet: null,
  totalTax: null,
  perNightGross: null,
};

const flexConfig: RateCardConfig = {
  id: "rc-flex",
  name: "Ride Easy",
  mewsRateId: "r-flex",
  isDefault: false,
  active: true,
  sortOrder: 1,
  desktopArtworkUrl: null,
  mobileArtworkUrl: null,
  horizontalArtworkUrl: null,
  desktopOverlayPosition: "normal",
  mobileOverlayPosition: "normal",
  buttonStyle: "filled",
  buttonColor: "lake-forest",
  textColor: "paper",
  borderStyle: "none",
  fontPair: "brothers-bianco",
  headline: "Ride Easy",
  description: "Half down today, balance 5 days before arrival.",
  cancellationPenaltyWindow: 14,
  cancellationPenaltyWindowPeriod: "days",
  cancellationFullForfeitWindow: 5,
  cancellationFullForfeitWindowPeriod: "days",
};

const memberConfig: RateCardConfig = {
  ...flexConfig,
  id: "rc-member",
  name: "Member Exclusive",
  mewsRateId: "r-member",
  memberOnly: true,
  sortOrder: 2,
  headline: "Welcome to the Outfit",
};

const defaultConfig: RateCardConfig = {
  ...flexConfig,
  id: "rc-default",
  name: "Default Card",
  mewsRateId: null,
  isDefault: true,
  sortOrder: 99,
  headline: "Direct Booking",
};

describe("cancellationTimeline", () => {
  const policy = { freeCancelDays: 14, balanceDueDays: 5, depositShare: 0.5 };

  it("produces 3 phases with compressed flag far from arrival", () => {
    const tl = buildCancellationTimeline("2026-06-20", "2027-06-20", 1000, policy);
    expect(tl.currentPhase).toBe("refundable");
    expect(tl.phases.map((p) => p.kind)).toEqual(["refundable", "deposit-kept", "locked"]);
    expect(tl.phases[0].compressed).toBe(true);
    expect(tl.dueToday).toBe(500);
    expect(tl.refundIfCancelToday).toBe(500);
    expect(tl.warning).toBeNull();
  });

  it("enters deposit-kept within 14 days and locked within 5 days", () => {
    const mid = buildCancellationTimeline("2027-06-10", "2027-06-20", 1000, policy);
    expect(mid.currentPhase).toBe("deposit-kept");
    expect(mid.refundIfCancelToday).toBe(0);
    expect(mid.warning).toContain("14 days");

    const locked = buildCancellationTimeline("2027-06-17", "2027-06-20", 1000, policy);
    expect(locked.currentPhase).toBe("locked");
    expect(locked.charges).toHaveLength(1);
    expect(locked.dueToday).toBe(1000);
    expect(locked.warning).toContain("5 days");
  });
});

describe("policyLanguage and rateCardConfig", () => {
  it("inherits defaults when overrides are missing or blank", () => {
    const resolved = resolvePolicyLanguage({
      refundableLanguage: "Free Cancel",
      nonRefundableLanguage: "   ",
    });
    expect(resolved.refundableLanguage).toBe("Free Cancel");
    expect(resolved.nonRefundableLanguage).toBe("Nothing back");
  });

  it("matches by mewsRateId, falls back to default, and skips inactive/incomplete", () => {
    const inactive: RateCardConfig = { ...flexConfig, id: "rc-dead", active: false, sortOrder: 0 };
    expect(resolveRateCardConfig([inactive, defaultConfig, flexConfig], "r-flex")?.matchedBy).toBe("mews-rate-id");
    expect(resolveRateCardConfig([inactive, defaultConfig, flexConfig], "other-id")?.matchedBy).toBe("default");
    expect(resolveRateCardConfig([inactive], "r-flex")).toBeNull();
  });
});

describe("rateCardLiveContent and ratePricing", () => {
  it("formats cancellationConfirmation across all windows", () => {
    expect(
      cancellationConfirmation(nonRefRate, flexConfig, "2027-06-20", new Date("2027-01-01T12:00:00Z")),
    ).toBe("Full Prepay Non Refundable");
    expect(
      cancellationConfirmation(flexRate, flexConfig, "2027-06-20", new Date("2027-05-01T12:00:00Z")),
    ).toBe("Free Cancellation until Jun 06, 2027");
    expect(
      cancellationConfirmation(flexRate, flexConfig, "2027-06-20", new Date("2027-06-10T12:00:00Z")),
    ).toBe("Partially Refundable until Jun 15, 2027");
    expect(
      cancellationConfirmation(flexRate, flexConfig, "2027-06-20", new Date("2027-06-17T12:00:00Z")),
    ).toBe("Full Prepay Non Refundable");
    expect(
      cancellationConfirmation(
        flexRate,
        {
          ...flexConfig,
          cancellationPenaltyWindow: 36,
          cancellationPenaltyWindowPeriod: "hours",
          cancellationFullForfeitWindow: null,
          cancellationFullForfeitWindowPeriod: null,
        },
        "2027-06-20",
        new Date("2027-05-01T12:00:00Z"),
      ),
    ).toBe("Free Cancellation until 36 hours before arrival");
  });

  it("computes deposit share, pricing, timeline, and sort order safely", () => {
    expect(depositShareForRate(nonRefRate)).toBe(1);
    expect(depositShareForRate(flexRate)).toBe(0.5);
    expect(pricingForRate(unavailableRate, 2)).toEqual({
      nightly: null,
      subtotal: null,
      taxes: null,
      total: null,
    });
    expect(pricingForRate(flexRate, 2)).toEqual({
      nightly: 500,
      subtotal: 880,
      taxes: 120,
      total: 1000,
    });
    expect(timelineForRate(nonRefRate, flexConfig, "2027-06-20", "2027-05-01")).toBeNull();
    const sorted = sortRatesByConfig([nonRefRate, flexRate], [flexConfig]);
    expect(sorted.map((r) => r.rateId)).toEqual(["r-flex", "r-nr"]);
  });
});

describe("ProductionRateTray and RateCardLab rendering", () => {
  it("opens details sheet, selects a rate, disables unverified member/unavailable rates, and handles empty state", async () => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const onSelect = vi.fn();
    const onChangeRoom = vi.fn();

    const memberRate: ShapedRate = { ...flexRate, rateId: "r-member", name: "Member Rate" };

    try {
      await act(async () => {
        root.render(
          <ProductionRateTray
            roomName="Alpine Bathing Suite"
            checkIn="2027-06-20"
            nights={2}
            rates={[flexRate, memberRate, unavailableRate]}
            configs={[flexConfig, memberConfig]}
            onSelectRate={onSelect}
            onChangeRoom={onChangeRoom}
          />,
        );
      });

      const detailsBtn = Array.from(container.querySelectorAll("button")).find(
        (b) => b.getAttribute("aria-label") === "View Details for Ride Easy",
      )!;
      await act(async () => {
        detailsBtn.click();
      });
      expect(document.body.textContent).toContain("Stay Pricing");

      const confirmBtns = Array.from(document.body.querySelectorAll("button")).filter((b) =>
        b.textContent?.includes("Confirm rate"),
      );
      await act(async () => {
        confirmBtns[0].click();
      });
      expect(onSelect).toHaveBeenCalledWith(flexRate);

      const unlockBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Unlock this rate"),
      );
      expect(unlockBtn?.disabled).toBe(true);

      await act(async () => {
        root.render(
          <ProductionRateTray
            roomName="Alpine Bathing Suite"
            checkIn="2027-06-20"
            nights={2}
            rates={[]}
            configs={[]}
            onSelectRate={onSelect}
            onChangeRoom={onChangeRoom}
          />,
        );
      });
      expect(container.textContent).toContain("No rates are available for this room on these dates.");
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("switches RateCardLab modes and scenarios", async () => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(<RateCardLab initialMode="single" initialScenario="365" />);
      });
      expect(container.textContent).toContain("Ride Easy");
      expect(container.textContent).toContain("Free cancellation");

      const lockedScenarioBtn = Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "3 days out",
      )!;
      await act(async () => {
        lockedScenarioBtn.click();
      });
      expect(container.textContent).toContain("Non-refundable · paid in full");

      const trayModeBtn = Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent?.includes("Full-width tray"),
      )!;
      await act(async () => {
        trayModeBtn.click();
      });
      expect(container.textContent).toContain("Sunup Before the Trail");
      expect(container.querySelectorAll('[role="radio"]')).toHaveLength(0);
      expect(container.querySelectorAll('[role="group"]')).toHaveLength(2);
      expect(trayModeBtn.getAttribute("aria-pressed")).toBe("true");
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});

describe("PR #734 review regressions (#1-#7)", () => {
  it("guards buildCancellationTimeline and timelineForRate against past or malformed dates", () => {
    const policy = { freeCancelDays: 14, balanceDueDays: 5, depositShare: 0.5 };
    const pastTl = buildCancellationTimeline("2027-06-25", "2027-06-20", 1000, policy);
    expect(pastTl.currentPhase).toBe("locked");
    expect(pastTl.daysToArrival).toBe(0);

    const badTl = buildCancellationTimeline("not-a-date", "also-bad", 1000, policy);
    expect(badTl.phases.length).toBeGreaterThan(0);
    expect(badTl.charges[0].date).toBe("1970-01-01");

    expect(timelineForRate(flexRate, flexConfig, "2027-06-20", "2027-06-25")).toBeNull();
    expect(timelineForRate(flexRate, flexConfig, "bad-date", "2027-06-01")).toBeNull();
  });

  it("prevents default RateCardConfig from overwriting unmapped Mews rates, order, or gating", async () => {
    const leakyDefault: RateCardConfig = {
      ...defaultConfig,
      sortOrder: 0,
      memberOnly: true,
      headline: "Wrong Default Headline",
      description: "Wrong default description",
    };
    const sorted = sortRatesByConfig([nonRefRate, flexRate], [leakyDefault, flexConfig]);
    expect(sorted.map((r) => r.rateId)).toEqual(["r-flex", "r-nr"]);

    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const onSelect = vi.fn();

    try {
      await act(async () => {
        root.render(
          <ProductionRateTray
            roomName="Alpine Bathing Suite"
            checkIn="2027-06-20"
            nights={2}
            rates={[nonRefRate, flexRate]}
            configs={[leakyDefault, flexConfig]}
            onSelectRate={onSelect}
            onChangeRoom={() => {}}
          />,
        );
      });

      expect(container.textContent).not.toContain("Wrong Default Headline");
      expect(container.textContent).not.toContain("Unlock this rate");
      expect(container.textContent).toContain("Non-Refundable");
      expect(container.textContent).toContain("Ride Easy");
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("displays days-before labels in BasicPolicyTimeline instead of duplicating subtitles", async () => {
    const policy = { freeCancelDays: 14, balanceDueDays: 5, depositShare: 0.5 };
    const tl = buildCancellationTimeline("2027-05-01", "2027-06-20", 1000, policy);
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <BasicPolicyTimeline timeline={tl} currency="USD" arrivalDate="2027-06-20" />,
        );
      });
      expect(container.textContent).toContain("14 days before");
      expect(container.textContent).toContain("5 days before");
      const matches = container.textContent?.match(/Cancellation fee applies/g) ?? [];
      expect(matches).toHaveLength(1);
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("rehydrates studio deep links and does not pre-select rateId in selectRoom", async () => {
    const originalPath = window.location.pathname + window.location.search;
    window.history.replaceState(null, "", "/booking/studio?step=rates&cat=demo-alpine");
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    let capturedSelectRoom: ((room: ReturnType<typeof studioPhotoRoomCatalog>[number]) => void) | null = null;
    function Probe() {
      const ctx = useBooking();
      capturedSelectRoom = ctx.selectRoom;
      return (
        <div
          data-hydrating={String(ctx.hydrating)}
          data-room={ctx.selectedRoom?.name ?? ""}
          data-rate={ctx.rateId ?? ""}
        />
      );
    }

    try {
      await act(async () => {
        root.render(
          <BookingProvider>
            <Probe />
          </BookingProvider>,
        );
      });
      const probe = container.querySelector("div")!;
      expect(probe.getAttribute("data-hydrating")).toBe("false");
      expect(probe.getAttribute("data-room")).toBe("Alpine Bathing Suite");

      await act(async () => {
        capturedSelectRoom!(studioPhotoRoomCatalog()[0]);
      });
      expect(probe.getAttribute("data-rate")).toBe("");
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
      window.history.replaceState(null, "", originalPath);
    }
  });
});
