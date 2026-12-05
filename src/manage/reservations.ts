// Prototype data + policy rules for the Manage Reservation journey.
// All bookings here are SAMPLE data. In production these fields come from the
// reservation lookup (rate policy, penalties, restrictions) — never hard-coded.

export interface RoomOption {
  id: string;
  name: string;
  nightly: number;
  maxGuests: number;
  photo: string;
}

export interface AddOn {
  id: string;
  name: string;
  price: number;
  unit: "stay" | "night";
}

export interface RatePolicy {
  rateName: string;
  /** ISO datetime (property time) after which penalties apply. null = non-refundable from booking. */
  freeChangeDeadline: string | null;
  /** Cancellation penalty after the deadline, as a share of the stay total (0–1). */
  cancelPenaltyShare: number;
  /** Flat fee for a modification made after the deadline. */
  lateChangeFee: number;
  /** Fields the rate does not allow guests to change themselves. */
  locked: Array<"dates" | "room" | "guests">;
  summary: string;
}

export interface Reservation {
  confirmation: string;
  lastName: string;
  email: string;
  firstName: string;
  phone: string;
  property: string;
  arrival: string; // YYYY-MM-DD
  departure: string;
  adults: number;
  children: number;
  roomId: string;
  addOnIds: string[];
  policy: RatePolicy;
  currency: "USD";
  taxRate: number;
}

export const ROOMS: RoomOption[] = [
  { id: "lodge-queen", name: "Lodge Queen", nightly: 289, maxGuests: 2, photo: "/img/properties/hotel.webp" },
  { id: "hearth-king", name: "Hearth King with Fireplace", nightly: 379, maxGuests: 2, photo: "/img/properties/creole.webp" },
  { id: "bunk-suite", name: "Bunk Suite", nightly: 449, maxGuests: 4, photo: "/img/properties/villas.webp" },
];

export const ADD_ONS: AddOn[] = [
  { id: "breakfast", name: "Breakfast for two", price: 48, unit: "night" },
  { id: "late-checkout", name: "Late check-out (2pm)", price: 60, unit: "stay" },
  { id: "firewood", name: "Firewood bundle", price: 25, unit: "stay" },
  { id: "dog", name: "Dog-friendly room", price: 75, unit: "stay" },
];

export const SAMPLE_RESERVATIONS: Reservation[] = [
  {
    confirmation: "UC-48213",
    lastName: "Rivera",
    firstName: "Maya",
    email: "maya.rivera@example.com",
    phone: "+1 (845) 555-0142",
    property: "Urban Cowboy Lodge Catskills",
    arrival: "2026-12-24",
    departure: "2026-12-27",
    adults: 2,
    children: 0,
    roomId: "hearth-king",
    addOnIds: ["breakfast"],
    currency: "USD",
    taxRate: 0.1325,
    policy: {
      rateName: "Flexible",
      freeChangeDeadline: "2026-12-21T15:00:00",
      cancelPenaltyShare: 0.33,
      lateChangeFee: 50,
      locked: [],
      summary: "Change or cancel free until 3pm, 3 days before arrival. After that, cancelling costs one night.",
    },
  },
  {
    confirmation: "UC-51907",
    lastName: "Okafor",
    firstName: "James",
    email: "j.okafor@example.com",
    phone: "+1 (212) 555-0199",
    property: "Urban Cowboy Lodge Catskills",
    arrival: "2026-11-13",
    departure: "2026-11-15",
    adults: 2,
    children: 1,
    roomId: "bunk-suite",
    addOnIds: ["firewood"],
    currency: "USD",
    taxRate: 0.1325,
    policy: {
      rateName: "Plan Ahead (non-refundable)",
      freeChangeDeadline: null,
      cancelPenaltyShare: 1,
      lateChangeFee: 0,
      locked: ["dates", "room"],
      summary: "Prepaid and non-refundable. Dates and room can't be changed online; guest details and add-ons can.",
    },
  },
];

/** Prototype "today" so penalty windows behave predictably in the demo. */
export const PROTOTYPE_NOW = "2026-11-06T12:00:00";

export const nightsBetween = (a: string, b: string) =>
  Math.max(0, Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000));

export interface StayPrice {
  nights: number;
  room: number;
  addOns: number;
  subtotal: number;
  taxes: number;
  total: number;
}

export function priceStay(r: Pick<Reservation, "arrival" | "departure" | "roomId" | "addOnIds" | "taxRate">): StayPrice {
  const nights = nightsBetween(r.arrival, r.departure);
  const room = (ROOMS.find((x) => x.id === r.roomId)?.nightly ?? 0) * nights;
  const addOns = r.addOnIds.reduce((sum, id) => {
    const a = ADD_ONS.find((x) => x.id === id);
    return a ? sum + a.price * (a.unit === "night" ? nights : 1) : sum;
  }, 0);
  const subtotal = room + addOns;
  const taxes = Math.round(subtotal * r.taxRate * 100) / 100;
  return { nights, room, addOns, subtotal, taxes, total: Math.round((subtotal + taxes) * 100) / 100 };
}

export const insideFreeWindow = (p: RatePolicy, now = PROTOTYPE_NOW) =>
  p.freeChangeDeadline !== null && Date.parse(now) < Date.parse(p.freeChangeDeadline);

export function cancellationFee(r: Reservation, now = PROTOTYPE_NOW): number {
  if (insideFreeWindow(r.policy, now)) return 0;
  return Math.round(priceStay(r).total * r.policy.cancelPenaltyShare * 100) / 100;
}

export function modificationFee(r: Reservation, now = PROTOTYPE_NOW): number {
  return insideFreeWindow(r.policy, now) ? 0 : r.policy.lateChangeFee;
}

const norm = (s: string) => s.trim().toLowerCase();

export function findByConfirmation(confirmation: string, lastName: string) {
  return SAMPLE_RESERVATIONS.find(
    (r) => norm(r.confirmation) === norm(confirmation) && norm(r.lastName) === norm(lastName),
  );
}

export function findByArrivalAndEmail(arrival: string, email: string) {
  return SAMPLE_RESERVATIONS.find((r) => r.arrival === arrival && norm(r.email) === norm(email));
}

/** Prototype verification code — production sends a one-time code by email. */
export const SAMPLE_CODE = "246810";

export const money = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);

export const longDate = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });

export const deadlineLabel = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
