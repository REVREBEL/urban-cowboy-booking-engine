import { uiLocale } from "@lib/utils/lang";
import type {
  AddonDeliveryType,
  AddonSchedulePreference,
  AddonStayCriteria,
  MerchandisedAddOn,
} from "@/types/add-on-cms";

export type AddOnKind =
  | "fresh-cut-flowers"
  | "celebration-cake"
  | "wine-bottle"
  | "pup-stay"
  | "hummus-crudites"
  | "chocolate-truffles"
  | "standard";

export type ExtrasFilter = "all" | "dining" | "wellness" | "celebration" | "pets";

export const EXTRAS_FILTERS: ReadonlyArray<{ id: ExtrasFilter; label: string }> = [
  { id: "all", label: "All Add-ons" },
  { id: "dining", label: "Food & Drink" },
  { id: "wellness", label: "Bathing & Spa" },
  { id: "celebration", label: "Celebrations" },
  { id: "pets", label: "Dogs" },
];

export const WINE_PREFERENCES = [
  "Natural Red (Earth & Fruit)",
  "Crisp Mineral White",
  "Sparkling Pet-Nat",
  "Chilled Orange Skin-Contact",
  "Dry Mountain Rosé",
] as const;

export interface AddOnStayDate {
  index: number;
  isoDate: string;
  dayName: string;
  monthDay: string;
  fullDateLabel: string;
  fullLabel: string;
  isArrival: boolean;
  isDepartureNight: boolean;
}

export interface AddOnSmartProfile {
  kind: AddOnKind;
  needsScheduling: boolean;
  supportsGift: boolean;
  supportsNoteCard: boolean;
  customizationLabel: string | null;
  dietaryLabel: string | null;
}

const DEFAULT_CHECK_IN = "2026-10-14";
const FLOWERS_RE = /flower|bouquet|bloom/;
const CAKE_RE = /cake|birthday|anniversary/;
const WINE_RE = /wine|bottle|sommelier/;
const PUP_RE = /pup|pet|dog/;
const HUMMUS_RE = /hummus|crudite/;
const CHOCOLATE_RE = /chocolate|truffle/;

const dateTimeFormatCache = new Map<string, Intl.DateTimeFormat>();

function getDateTimeFormatter(
  locale: string,
  tag: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const cacheKey = `${locale}:${tag}`;
  let fmt = dateTimeFormatCache.get(cacheKey);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, options);
    dateTimeFormatCache.set(cacheKey, fmt);
  }
  return fmt;
}

export function addOnKind(addon: MerchandisedAddOn): AddOnKind {
  if (addon.contentSource !== "d1") {
    if (addon.knownAddOn === "DOG_INCLUSION") return "pup-stay";
    if (addon.knownAddOn === "FLOWER_BOUQUET") return "fresh-cut-flowers";
    if (addon.knownAddOn === "WELCOME_WINE") return "wine-bottle";
    if (addon.knownAddOn === "HUMMUS_AND_CRUDITES") return "hummus-crudites";
    if (addon.knownAddOn === "LETS_EAT_CHOCOLATE_TRUFFLES") return "chocolate-truffles";
  }

  const searchable = `${addon.name} ${addon.description}`.toLowerCase();
  if (FLOWERS_RE.test(searchable)) return "fresh-cut-flowers";
  if (CAKE_RE.test(searchable)) return "celebration-cake";
  if (WINE_RE.test(searchable)) return "wine-bottle";
  if (PUP_RE.test(searchable)) return "pup-stay";
  if (HUMMUS_RE.test(searchable)) return "hummus-crudites";
  if (CHOCOLATE_RE.test(searchable)) return "chocolate-truffles";
  return "standard";
}

export function filterForAddOn(addon: MerchandisedAddOn): Exclude<ExtrasFilter, "all"> | "other" {
  const kind = addOnKind(addon);
  if (kind === "pup-stay") return "pets";
  if (kind === "fresh-cut-flowers" || kind === "celebration-cake") return "celebration";
  if (kind === "wine-bottle" || kind === "hummus-crudites" || kind === "chocolate-truffles") {
    return "dining";
  }
  const hay = `${addon.name} ${addon.description}`.toLowerCase();
  if (/bath|soak|spa|sauna|massage|wellness|ritual|steam/.test(hay)) return "wellness";
  if (/dog|pup|pet/.test(hay)) return "pets";
  if (/flower|bouquet|cake|birthday|anniversary|celebrat|romance/.test(hay)) {
    return "celebration";
  }
  if (/wine|drink|beverage|food|snack|breakfast|dinner|dessert|truffle|hummus|s'more|smore/.test(hay)) {
    return "dining";
  }
  return "other";
}

export function addOnSmartProfile(addon: MerchandisedAddOn): AddOnSmartProfile {
  const kind = addOnKind(addon);
  return {
    kind,
    needsScheduling: kind !== "fresh-cut-flowers",
    supportsGift: kind === "fresh-cut-flowers" || kind === "celebration-cake",
    supportsNoteCard: kind === "fresh-cut-flowers" || kind === "celebration-cake",
    customizationLabel:
      kind === "celebration-cake"
        ? "Cake inscription"
        : kind === "wine-bottle"
          ? "Wine preference"
          : kind === "pup-stay"
            ? "Dog name"
            : null,
    dietaryLabel:
      kind === "pup-stay"
        ? "Breed or weight"
        : kind === "hummus-crudites" || kind === "chocolate-truffles"
          ? "Dietary preferences or allergies"
          : null,
  };
}

export function addOnStayDates(criteria: AddonStayCriteria): AddOnStayDate[] {
  const rawCheckIn = /^\d{4}-\d{2}-\d{2}$/.test(criteria.checkIn)
    ? criteria.checkIn
    : DEFAULT_CHECK_IN;
  const [year, month, day] = rawCheckIn.split("-").map(Number);
  const guess = Date.UTC(year, month - 1, day);
  const startDate = Number.isFinite(guess) ? new Date(guess) : new Date(Date.UTC(2026, 9, 14));
  const nights = Math.max(1, Number.isFinite(criteria.nights) ? Math.trunc(criteria.nights) : 1);

  const locale = uiLocale();
  const dayNameFmt = getDateTimeFormatter(locale, "weekday-long", {
    weekday: "long",
    timeZone: "UTC",
  });
  const monthDayFmt = getDateTimeFormatter(locale, "month-day-2digit", {
    month: "2-digit",
    day: "2-digit",
    timeZone: "UTC",
  });
  const fullDateFmt = getDateTimeFormatter(locale, "full-date-long", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });

  const dates: AddOnStayDate[] = [];
  for (let i = 0; i < nights; i += 1) {
    const d = new Date(startDate);
    d.setUTCDate(startDate.getUTCDate() + i);
    const isoDate = d.toISOString().slice(0, 10);
    const dayName = dayNameFmt.format(d);
    const monthDay = monthDayFmt.format(d);
    const fullDateLabel = fullDateFmt.format(d);
    dates.push({
      index: i,
      isoDate,
      dayName,
      monthDay,
      fullDateLabel,
      fullLabel:
        i === 0
          ? `${fullDateLabel} (Arrival Night)`
          : i === nights - 1
            ? `${fullDateLabel} (Final Night)`
            : fullDateLabel,
      isArrival: i === 0,
      isDepartureNight: i === nights - 1,
    });
  }
  return dates;
}

export function deliveryTimeOptions(date: AddOnStayDate): string[] {
  return [
    date.isArrival
      ? "Waiting in room prior to check-in (4:00 PM)"
      : "Morning delivery (10:00 AM)",
    "Late afternoon refresh (4:30 PM)",
    "Evening service (post-dinner, 8:00 PM)",
    "Late night fireside (9:30 PM)",
    "Other custom time",
  ];
}

export function defaultAddOnPreference(
  addon: MerchandisedAddOn,
  criteria: AddonStayCriteria,
): AddonSchedulePreference {
  const kind = addOnKind(addon);
  const arrival = addOnStayDates(criteria)[0];

  let deliveryType: AddonDeliveryType = "scheduled-day";
  let isGift = false;
  let includeCard = false;
  let selectedTime = "Waiting in room prior to check-in";
  let itemCustomization = "";

  switch (kind) {
    case "fresh-cut-flowers":
      deliveryType = "waiting-in-room";
      selectedTime = "Waiting in room prior to 4:00 PM arrival";
      break;
    case "celebration-cake":
      deliveryType = "scheduled-day";
      isGift = true;
      includeCard = true;
      selectedTime = "Evening service (post-dinner, 8:00 PM)";
      break;
    case "wine-bottle":
      itemCustomization = WINE_PREFERENCES[0];
      selectedTime = "Chilled & waiting in room upon check-in";
      break;
    case "pup-stay":
      selectedTime = "Ready in room prior to arrival";
      break;
    default:
      selectedTime = "Waiting in room prior to check-in";
      break;
  }

  return {
    deliveryType,
    selectedDate: arrival?.fullLabel,
    selectedDateIso: arrival?.isoDate,
    selectedTime,
    customTime: "",
    isGift,
    giftRecipient: "",
    includeCard,
    cardMessage: includeCard ? "" : undefined,
    itemCustomization,
    dietaryNote: "",
  };
}

export function normalizeAddOnPreference(
  addon: MerchandisedAddOn,
  criteria: AddonStayCriteria,
  preference?: AddonSchedulePreference,
): AddonSchedulePreference {
  const normalized = {
    ...defaultAddOnPreference(addon, criteria),
    ...(preference ?? {}),
  };
  return {
    ...normalized,
    selectedTime: normalized.selectedTime?.replace(/\bsuite\b/gi, "room"),
  };
}

export function addOnPreferenceSummary(preference?: AddonSchedulePreference): string {
  if (!preference) return "Ready upon arrival";
  const units =
    preference.requestedUnits && preference.requestedUnits > 1
      ? ` ×${preference.requestedUnits}`
      : "";
  if (preference.isGift) {
    return `Gift surprise${preference.giftRecipient ? ` for ${preference.giftRecipient}` : ""}${units}`;
  }
  if (preference.itemCustomization) return `${preference.itemCustomization}${units}`;
  if (preference.selectedDate) {
    return `${preference.selectedDate.split("(")[0].trim()}${units}`;
  }
  return `${preference.selectedTime || "Ready upon arrival"}${units}`;
}

export function formatAddOnPreferenceNote(
  addOnName: string,
  preference: AddonSchedulePreference | undefined,
): string | null {
  if (!preference) return null;
  const details: string[] = [];
  if (preference.selectedDate) details.push(`date: ${preference.selectedDate}`);
  if (preference.selectedTime) details.push(`time: ${preference.selectedTime}`);
  if (preference.itemCustomization) details.push(`request: ${preference.itemCustomization}`);
  if (preference.dietaryNote) details.push(`notes: ${preference.dietaryNote}`);
  if (preference.requestedUnits && preference.requestedUnits > 1) {
    details.push(
      `quantity requested: ${preference.requestedUnits} (extra units billed by the front desk)`,
    );
  }
  if (preference.isGift) details.push("gift: yes");
  if (preference.giftRecipient) details.push(`recipient: ${preference.giftRecipient}`);
  if (preference.includeCard) details.push("handwritten card: yes");
  if (preference.cardMessage) details.push(`card message: "${preference.cardMessage}"`);
  return details.length ? `${addOnName} — ${details.join("; ")}` : null;
}
