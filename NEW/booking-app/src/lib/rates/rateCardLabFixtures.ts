import type { LabRateOption } from "@/types/rate-card";
import type { CancellationTimeline, PhaseKind } from "./cancellationTimeline";

export const LAB_POLICY = { freeCancelDays: 14, balanceDueDays: 5, depositShare: 0.5 };
export const LAB_NIGHTS = 2;
export const LAB_SUBTOTAL = 1230;
export const LAB_TAXES = 147.6;
export const LAB_TOTAL = LAB_SUBTOTAL + LAB_TAXES;
export const LAB_ARRIVAL = "2027-06-20";
export const LAB_ROOM_PRICE = 615;
export const LAB_TAX_RATE = 0.13;

export const LAB_SCENARIOS = [
  { id: "365", label: "365 days out", days: 365 },
  { id: "62", label: "62 days out", days: 62 },
  { id: "20", label: "20 days out", days: 20 },
  { id: "10", label: "10 days out", days: 10 },
  { id: "3", label: "3 days out", days: 3 },
] as const;

export type RateCardLabScenario = (typeof LAB_SCENARIOS)[number]["id"];
export type RateCardLabMode = "single" | "drawer" | "tray";

export const LAB_MODES: ReadonlyArray<{ id: RateCardLabMode; label: string }> = [
  { id: "single", label: "Single card" },
  { id: "drawer", label: "Option 1 · Slide-up drawer" },
  { id: "tray", label: "Option 2 · Full-width tray" },
];

export const LAB_RATE_OPTIONS: readonly LabRateOption[] = [
  {
    id: "ride-easy",
    title: "Ride Easy",
    subtitle: "Keep your options open",
    eyebrow: "Keep your options open",
    description:
      "Lock in your cabin with half down and keep your plans loose with free cancellation before arrival.",
    rateMultiplier: 1,
    inclusions: [
      "Full flexibility with 14-day cancellation window",
      "Half due today, balance charged 5 days prior",
      "Complimentary access to property trails & cedar sauna",
      "Nightly campfire gathering & s'mores",
    ],
  },
  {
    id: "sunup",
    title: "Sunup Before the Trail",
    subtitle: "Start Slow. Eat Well.",
    eyebrow: "Room + Breakfast",
    description: "Start the day slowly with your room and breakfast wrapped into one easy stay.",
    rateMultiplier: 1.14,
    inclusions: [
      "Daily farm-to-table breakfast for two at The Dining Parlor",
      "Pour-over craft coffee, house sourdough, and fresh eggs",
      "Complimentary trail snack pack for afternoon hikes",
      "Free cancellation up to 14 days before check-in",
    ],
  },
  {
    id: "plan-ahead",
    title: "Plan Ahead. Save a Little.",
    subtitle: "Book Early & Save",
    eyebrow: "Commit to the Cowboy",
    description:
      "Know when you're coming? Book ahead and enjoy a better rate for making the call early.",
    rateMultiplier: 0.86,
    inclusions: [
      "Guaranteed lowest non-member rate (save ~14%)",
      "Locked-in dates for high-demand mountain weekends",
      "Welcome draught cider upon arrival",
      "Immediate reservation confirmation",
    ],
  },
  {
    id: "stay-while",
    title: "Stay a While & Unclinch",
    subtitle: "Extended Mountain Immersion",
    eyebrow: "Stay 4+ Nights",
    description:
      "Slip away for slower mornings, quieter trails, and a better reason to stay out a little longer.",
    rateMultiplier: 0.8,
    minNights: 4,
    inclusions: [
      "Best value extended stay discount (save 20%)",
      "$75 credit toward the Dining Parlor or Bar",
      "One complimentary private 90-minute sauna session",
      "Mid-stay bath botanical refresh",
    ],
  },
];

export function minusDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

export function formatLabMoney(n: number): string {
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  });
}

export function labPhaseCopy(
  kind: PhaseKind,
  kept: number,
): { title: string; line: string } {
  switch (kind) {
    case "refundable":
      return { title: "Full refund", line: "Cancel and get your deposit back" };
    case "deposit-kept":
      return { title: "Deposit kept", line: `Cancel and ${formatLabMoney(kept)} is kept` };
    case "locked":
      return { title: "Nothing back", line: "Stay is fully paid and locked" };
  }
}

export function labPhaseSummaryColor(kind: PhaseKind): string {
  switch (kind) {
    case "refundable":
      return "text-lake-forest-fade";
    case "deposit-kept":
      return "text-copper";
    case "locked":
      return "text-oxblood";
  }
}

export function labPhaseBarColor(kind: PhaseKind): string {
  switch (kind) {
    case "refundable":
      return "bg-lake-forest-fade";
    case "deposit-kept":
      return "bg-copper";
    case "locked":
      return "bg-oxblood";
  }
}

export function ratesForLabStay(nights: number): LabRateOption[] {
  const thirdId = nights >= 5 ? "stay-while" : "plan-ahead";
  return ["ride-easy", "sunup", thirdId]
    .map((id) => LAB_RATE_OPTIONS.find((r) => r.id === id))
    .filter((rate): rate is LabRateOption => Boolean(rate));
}

export function priceLabStay(basePrice: number, multiplier: number, nights: number) {
  const nightly = Math.round(basePrice * multiplier);
  const subtotal = nightly * nights;
  const taxes = Math.round(subtotal * LAB_TAX_RATE);
  return { nightly, subtotal, taxes, total: subtotal + taxes };
}

export function phaseLabelForLab(timeline: CancellationTimeline, kind: PhaseKind): string {
  if (kind === "deposit-kept") return `${LAB_POLICY.freeCancelDays} days before`;
  if (kind === "locked") return `${LAB_POLICY.balanceDueDays} days before`;
  return timeline.currentPhase === "refundable" ? "You are here" : "";
}
