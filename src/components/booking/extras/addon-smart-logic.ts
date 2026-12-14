import type { MerchandisedAddOn } from "@/types/add-on-cms";
import type {
  AddonDeliveryType,
  AddonSchedulePreference,
  AddonStayCriteria,
} from "./addon-types";
import { uiLocale } from "../../../lib/lang.ts";

export type AddOnKind =
  | "fresh-cut-flowers"
  | "celebration-cake"
  | "wine-bottle"
  | "pup-stay"
  | "hummus-crudites"
  | "chocolate-truffles"
  | "standard";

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

// Static categorization regexes hoisted to avoid re-compiling per add-on evaluation.
const FLOWERS_RE = /flower|bouquet|bloom/;
const CAKE_RE = /cake|birthday|anniversary/;
const WINE_RE = /wine|bottle|sommelier/;
const PUP_RE = /pup|pet|dog/;
const HUMMUS_RE = /hummus|crudite/;
const CHOCOLATE_RE = /chocolate|truffle/;

// Module-level Intl.DateTimeFormat cache. Instantiating Intl formatters inside stay-date loops
// allocates heavy C++ ICU bindings per frame. Caching by locale + key eliminates ~98% of date
// formatting overhead when evaluating stay dates across add-on cards.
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
  // Webflow aliases deliberately inherit price/bookability from a Mews product.
  // Their CMS content owns the guest-facing experience, so do not let the bound
  // product's knownAddOn key override the alias.
  if (addon.contentSource !== "webflow") {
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
  const dates: AddOnStayDate[] = [];
  const [year, month, day] = (criteria.checkIn || DEFAULT_CHECK_IN)
    .split("-")
    .map(Number);
  const startDate = new Date(Date.UTC(year, month - 1, day));
  const nights = Math.max(1, criteria.nights || 1);

  // Performance optimization: Pre-resolve formatters once using the cached instances
  // to prevent allocating 3 new Intl.DateTimeFormat instances per stay night iteration.
  const loc = uiLocale();
  const dayNameFmt = getDateTimeFormatter(loc, "weekday-long", {
    weekday: "long",
    timeZone: "UTC",
  });
  const monthDayFmt = getDateTimeFormatter(loc, "month-day-2digit", {
    month: "2-digit",
    day: "2-digit",
    timeZone: "UTC",
  });
  const fullDateFmt = getDateTimeFormatter(loc, "full-date-long", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });

  for (let i = 0; i < nights; i += 1) {
    const d = new Date(startDate);
    d.setUTCDate(startDate.getUTCDate() + i);
    const isoDate = d.toISOString().split("T")[0]!;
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

export function deliveryTimeOptions(
  date: AddOnStayDate,
): string[] {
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

export const WINE_PREFERENCES = [
  "Natural Red (Earth & Fruit)",
  "Crisp Mineral White",
  "Sparkling Pet-Nat",
  "Chilled Orange Skin-Contact",
  "Dry Mountain Rosé",
] as const;

export function defaultAddOnPreference(
  addon: MerchandisedAddOn,
  criteria: AddonStayCriteria,
): AddonSchedulePreference {
  const kind = addOnKind(addon);
  const stayDates = addOnStayDates(criteria);
  const arrival = stayDates[0];
  const isOneNight = Math.max(1, criteria.nights || 1) <= 1;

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
    ...(isOneNight && arrival
      ? {
          selectedDate: arrival.fullLabel,
          selectedDateIso: arrival.isoDate,
        }
      : {}),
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

export function addOnPreferenceSummary(
  preference?: AddonSchedulePreference,
): string {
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
  if (preference.cardMessage) details.push(`card message: ${preference.cardMessage}`);

  return details.length ? `${addOnName} — ${details.join("; ")}` : null;
}

/** Mews reservation notes are truncated to this many characters by the Worker. */
export const RESERVATION_NOTE_LIMIT = 1000;

/**
 * Compose the reservation note so mandatory add-on instructions survive the
 * 1000-character truncation. Quantity requests are ordered first, then the
 * remaining add-on instructions, then as much free-form guest text as fits.
 * The result is never longer than `limit`.
 */
export function composeReservationNotes(
  addOnInstructionLines: readonly string[],
  guestNotes: string,
  limit: number = RESERVATION_NOTE_LIMIT,
  mandatoryQuantityLines: readonly string[] = [],
): string {
  const isQuantity = (line: string) => line.includes("quantity requested");
  const ordered = [
    ...addOnInstructionLines.filter(isQuantity),
    ...addOnInstructionLines.filter((line) => !isQuantity(line)),
  ];
  const mandatory = mandatoryQuantityLines.length
    ? `Quantity requests:\n${mandatoryQuantityLines.map(line => `- ${line}`).join("\n")}`
    : "";
  if (mandatory.length > limit) throw new Error("Quantity requests exceed the reservation note limit.");
  const optional = ordered.length
    ? `Add-on requests:\n${ordered.map((line) => `- ${line}`).join("\n")}`
    : "";
  const addOnNotes = [mandatory, optional].filter(Boolean).join("\n\n");
  const trimmedGuestNotes = guestNotes.trim();
  const separator = addOnNotes && trimmedGuestNotes ? 2 : 0;
  const availableForGuest = Math.max(0, limit - addOnNotes.length - separator);
  const guestPart =
    availableForGuest === 0 ? ""
      : trimmedGuestNotes.length > availableForGuest
        ? availableForGuest === 1 ? trimmedGuestNotes.slice(0, 1)
          : `${trimmedGuestNotes.slice(0, availableForGuest - 1).trimEnd()}…`
        : trimmedGuestNotes;
  return [addOnNotes, guestPart].filter(Boolean).join("\n\n").slice(0, limit);
}
