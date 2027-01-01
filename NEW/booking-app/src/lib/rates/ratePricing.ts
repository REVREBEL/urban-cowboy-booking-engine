import { propertyToday } from "@lib/booking/dateWheel";
import type { ShapedRate } from "@/types/mews";
import type { RateCardConfig } from "@/types/rate-card";
import { buildCancellationTimeline, type CancellationTimeline } from "./cancellationTimeline";
import { resolveRateCardConfig } from "./rateCardConfig";

export const DEFAULT_RATE_POLICY = {
  freeCancelDays: 14,
  balanceDueDays: 5,
  depositShare: 0.5,
};

const PROPERTY_TIME_ZONE = "America/New_York";

const rateSelectionHeadingFmt = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
  timeZone: "UTC",
});

export function formatRateSelectionHeading(checkIn: string, nights: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(checkIn);
  if (!match) {
    return `Rate Selection · ${nights} ${nights === 1 ? "Night" : "Nights"}`;
  }
  const [, y, m, d] = match;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return `Rate Selection, ${rateSelectionHeadingFmt.format(date)} for ${nights} ${nights === 1 ? "Night" : "Nights"}`;
}

export function daysFromWindow(
  amount: number | null | undefined,
  period: "hours" | "days" | null | undefined,
  fallback: number,
): number {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 || !period) {
    return fallback;
  }
  if (period === "days") return amount;
  if (amount % 24 !== 0) return fallback;
  return amount / 24;
}

export function depositShareForRate(rate: ShapedRate): number {
  if (rate.knownRateGroup === "NON_REFUNDABLE") return 1;

  const total = rate.totalGross ?? 0;
  const settlement = rate.settlement;
  if (settlement.trigger === "Confirmation") {
    if (
      typeof settlement.flatValue === "number" &&
      Number.isFinite(settlement.flatValue) &&
      settlement.flatValue > 0 &&
      total > 0
    ) {
      return Math.min(1, Math.max(0, settlement.flatValue / total));
    }

    if (typeof settlement.value === "number" && Number.isFinite(settlement.value)) {
      const normalized = settlement.value > 1 ? settlement.value / 100 : settlement.value;
      return Math.min(1, Math.max(0, normalized));
    }
  }

  return DEFAULT_RATE_POLICY.depositShare;
}

export function pricingForRate(
  rate: ShapedRate,
  nights: number,
): {
  nightly: number | null;
  subtotal: number | null;
  taxes: number | null;
  total: number | null;
} {
  // Never convert an unavailable offer into a valid zero-dollar quote.
  if (rate.totalGross == null) {
    return { nightly: null, subtotal: null, taxes: null, total: null };
  }
  const total = rate.totalGross;
  const taxes = rate.totalTax ?? 0;
  const subtotal = Math.max(0, total - taxes);
  const nightly =
    rate.perNightGross ?? (nights > 0 && total > 0 ? total / nights : total);

  return { nightly, subtotal, taxes, total };
}

export function timelineForRate(
  rate: ShapedRate,
  config: RateCardConfig | null,
  checkIn: string,
  today = propertyToday(PROPERTY_TIME_ZONE),
): CancellationTimeline | null {
  if (rate.knownRateGroup === "NON_REFUNDABLE") return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(checkIn) || !/^\d{4}-\d{2}-\d{2}$/.test(today) || checkIn < today) {
    return null;
  }

  const total = rate.totalGross ?? 0;
  if (total <= 0) return null;

  const freeCancelDays = daysFromWindow(
    config?.cancellationPenaltyWindow,
    config?.cancellationPenaltyWindowPeriod,
    DEFAULT_RATE_POLICY.freeCancelDays,
  );
  const balanceDueDays = daysFromWindow(
    config?.cancellationFullForfeitWindow,
    config?.cancellationFullForfeitWindowPeriod,
    DEFAULT_RATE_POLICY.balanceDueDays,
  );

  if (balanceDueDays > freeCancelDays) return null;

  return buildCancellationTimeline(today, checkIn, total, {
    freeCancelDays,
    balanceDueDays,
    depositShare: depositShareForRate(rate),
  });
}

export function sortRatesByConfig(
  rates: readonly ShapedRate[],
  configs: readonly RateCardConfig[],
): ShapedRate[] {
  return [...rates].sort((a, b) => {
    const configA = resolveRateCardConfig(configs, a.rateId);
    const configB = resolveRateCardConfig(configs, b.rateId);
    const orderA =
      configA?.matchedBy === "mews-rate-id" ? configA.sortOrder : Number.MAX_SAFE_INTEGER;
    const orderB =
      configB?.matchedBy === "mews-rate-id" ? configB.sortOrder : Number.MAX_SAFE_INTEGER;
    if (orderA !== orderB) return orderA - orderB;
    return (a.totalGross ?? Number.MAX_SAFE_INTEGER) - (b.totalGross ?? Number.MAX_SAFE_INTEGER);
  });
}

export function ratePerksFromSupportingText(
  supportingText: string | null | undefined,
): string[] | undefined {
  if (!supportingText) return undefined;
  const perks = supportingText
    .split(/\\n|\n|;|•/)
    .map((entry) => entry.trim())
    .filter(Boolean);
  return perks.length > 0 ? perks : undefined;
}
