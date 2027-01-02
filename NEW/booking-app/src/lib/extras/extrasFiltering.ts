import { t } from "@lib/content/i18n";
import { getLang } from "@lib/utils/lang";
import type { ShapedProduct, ShapedRoom } from "@/types/mews";

export function productLineTotal(p: ShapedProduct, nights: number, guests: number): number {
  const n = Math.max(1, nights);
  const g = Math.max(1, guests);
  switch (p.chargingMode) {
    case "PerNight":
    case "PerTimeUnit":
      return p.price * n;
    case "PerPerson":
      return p.price * g;
    case "PerPersonPerNight":
    case "PerNightPerPerson":
    case "PerPersonPerTimeUnit":
      return p.price * g * n;
    default:
      return p.price;
  }
}

const CHARGING_LABELS: Record<string, { fr: string; en: string }> = {
  Once: { fr: "une fois", en: "one-time" },
  PerPerson: { fr: "par personne", en: "per person" },
  PerNight: { fr: "par nuit", en: "per night" },
  PerTimeUnit: { fr: "par nuit", en: "per night" },
  PerPersonPerNight: { fr: "par personne / nuit", en: "per person / night" },
  PerNightPerPerson: { fr: "par personne / nuit", en: "per person / night" },
  PerPersonPerTimeUnit: { fr: "par personne / nuit", en: "per person / night" },
};

export function chargingLabel(mode: string): string {
  return CHARGING_LABELS[mode]?.[getLang()] ?? "";
}

const MEAL_KEEP = /flottant|floating|plage|beach/i;
const BREAKFAST_OR_DINNER = /petit.?d[ée]j|breakfast|fr[üu]hst[üu]ck|d[îi]ner|dinner/i;

export function isHotelIncludedMeal(p: ShapedProduct): boolean {
  const hay = `${p.name} ${p.description}`;
  if (MEAL_KEEP.test(hay)) return false;
  return BREAKFAST_OR_DINNER.test(hay);
}

const REVEILLON_NOEL = /r[ée]veillon.*no[eë]l/i;
const REVEILLON_SYLVESTRE = /r[ée]veillon.*sylvestre/i;

export const isReveillonProduct = (p: ShapedProduct): boolean =>
  REVEILLON_NOEL.test(p.name) || REVEILLON_SYLVESTRE.test(p.name);

const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);

export function stayCoversNight(
  checkIn: string,
  checkOut: string,
  month: number,
  day: number,
): boolean {
  if (!/^\d{4}-\d{2}-\d{2}/.test(checkIn) || !/^\d{4}-\d{2}-\d{2}/.test(checkOut)) return false;
  if (checkIn >= checkOut) return false;
  const startYear = Number.parseInt(checkIn.slice(0, 4), 10);
  const endYear = Number.parseInt(checkOut.slice(0, 4), 10);
  const targetMD = `${pad2(month)}-${pad2(day)}`;
  for (let y = startYear; y <= endYear; y++) {
    const testDate = new Date(Date.UTC(y, month - 1, day));
    if (testDate.getUTCMonth() + 1 !== month) continue;
    const targetIso = `${y}-${targetMD}`;
    if (targetIso >= checkIn && targetIso < checkOut) return true;
  }
  return false;
}

export function mandatoryReveillon(
  products: readonly ShapedProduct[],
  property: string | null,
  kind: "noel" | "sylvestre",
  checkIn: string,
  checkOut: string,
): ShapedProduct | null {
  if (!stayCoversNight(checkIn, checkOut, 12, kind === "noel" ? 24 : 31)) return null;
  const re = kind === "noel" ? REVEILLON_NOEL : REVEILLON_SYLVESTRE;
  return products.find((p) => (!p.property || p.property === property) && re.test(p.name)) ?? null;
}

const SPACE_LABELS: Record<string, { fr: string; en: string }> = {
  Room: { fr: "Chambre", en: "Room" },
  Apartment: { fr: "Appartement", en: "Apartment" },
  Villa: { fr: "Villa", en: "Villa" },
  Bed: { fr: "Lit", en: "Bed" },
  Dorm: { fr: "Dortoir", en: "Dorm" },
  Suite: { fr: "Suite", en: "Suite" },
  Cabin: { fr: "Cabine", en: "Cabin" },
};

export function spaceLabel(s: string): string {
  return SPACE_LABELS[s]?.[getLang()] ?? s;
}

export function upgradeRooms(
  rooms: readonly ShapedRoom[],
  current: ShapedRoom | null,
  currentTotal: number,
): ShapedRoom[] {
  if (!current) return [];
  return rooms
    .filter(
      (r) =>
        r.roomTypeId !== current.roomTypeId &&
        r.property === current.property &&
        r.fromGross != null &&
        r.fromGross > currentTotal + 0.5,
    )
    .sort((a, b) => (a.fromGross ?? 0) - (b.fromGross ?? 0))
    .slice(0, 4);
}

const SPACE_RANK: Record<string, number> = {
  Bed: 0,
  Room: 1,
  Suite: 2,
  Cabin: 2,
  Apartment: 3,
  Villa: 4,
};

export function upgradeBenefits(from: ShapedRoom, to: ShapedRoom): string[] {
  const out: string[] = [];
  if ((SPACE_RANK[to.spaceType] ?? 1) > (SPACE_RANK[from.spaceType] ?? 1)) {
    out.push(t("upgradeBenefit.space", { label: spaceLabel(to.spaceType) }));
  }
  const capDelta = to.capacity - from.capacity;
  if (capDelta > 0) {
    out.push(t("upgradeBenefit.capacity", { count: to.capacity, delta: capDelta }));
  }
  const bedDelta = to.normalBedCount + to.extraBedCount - (from.normalBedCount + from.extraBedCount);
  if (bedDelta > 0) {
    out.push(t("upgradeBenefit.beds", { count: bedDelta }));
  }
  if (!out.length) {
    out.push(t("upgradeBenefit.comfort"));
  }
  return out.slice(0, 3);
}
