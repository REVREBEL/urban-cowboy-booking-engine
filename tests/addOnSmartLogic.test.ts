import assert from "node:assert/strict";
import test from "node:test";
import {
  addOnKind,
  addOnStayDates,
  composeReservationNotes,
  defaultAddOnPreference,
  deliveryTimeOptions,
  formatAddOnPreferenceNote,
  RESERVATION_NOTE_LIMIT,
} from "../src/components/booking/extras/addon-smart-logic.ts";
import type { MerchandisedAddOn } from "../src/types/add-on-cms.ts";

const base: MerchandisedAddOn = {
  id: "mews-product-1",
  displayId: "cms-1",
  cmsItemId: "cms-1",
  knownAddOn: "FLOWER_BOUQUET",
  name: "Fresh Cut Flowers",
  description: "Flowers in your room.",
  price: 50,
  currency: "USD",
  chargingMode: "Once",
  imageId: null,
  imageUrl: null,
  property: "hotel",
  contentSource: "webflow",
};

test("Webflow content determines smart behavior even when it borrows another Mews product", () => {
  const cake: MerchandisedAddOn = {
    ...base,
    displayId: "cms-cake",
    name: "Celebration Cake",
    description: "Birthday and anniversary cake.",
  };

  assert.equal(addOnKind(cake), "celebration-cake");

  const preference = defaultAddOnPreference(cake, {
    checkIn: "2026-10-15",
    checkOut: "2026-10-17",
    nights: 2,
  });

  assert.equal(preference.isGift, true);
  assert.equal(preference.includeCard, true);
  assert.equal(preference.selectedTime, "Evening service (post-dinner, 8:00 PM)");
});

test("known Mews add-on identity remains a fallback when no Webflow alias is present", () => {
  const mewsFlower: MerchandisedAddOn = {
    ...base,
    displayId: "mews:mews-product-1",
    cmsItemId: null,
    contentSource: "mews",
    name: "Anything",
    description: "",
  };

  assert.equal(addOnKind(mewsFlower), "fresh-cut-flowers");
});

test("wine gets a useful default selection and arrival delivery", () => {
  const wine: MerchandisedAddOn = {
    ...base,
    knownAddOn: "WELCOME_WINE",
    displayId: "cms-wine",
    name: "Let's Drink Wine",
    description: "Bottle waiting in your room.",
  };

  const preference = defaultAddOnPreference(wine, {
    checkIn: "2026-10-15",
    checkOut: "2026-10-16",
    nights: 1,
  });

  assert.equal(preference.itemCustomization, "Natural Red (Earth & Fruit)");
  assert.equal(preference.selectedDateIso, "2026-10-15");
  assert.equal(preference.selectedTime, "Chilled & waiting in room upon check-in");
});

test("multi-night stays produce one scheduling choice per night", () => {
  const dates = addOnStayDates({
    checkIn: "2026-10-15",
    checkOut: "2026-10-18",
    nights: 3,
  });

  assert.deepEqual(dates.map((date) => date.isoDate), [
    "2026-10-15",
    "2026-10-16",
    "2026-10-17",
  ]);
  assert.equal(dates[0]?.isArrival, true);
  assert.equal(dates[2]?.isDepartureNight, true);
  assert.match(deliveryTimeOptions(dates[0]!)[0]!, /check-in/);
  assert.match(deliveryTimeOptions(dates[1]!)[0]!, /Morning/);
});

test("reservation note formatter preserves operational smart-form instructions", () => {
  const line = formatAddOnPreferenceNote("Celebration Cake", {
    selectedDate: "Friday, 10/16",
    selectedTime: "Evening service (post-dinner, 8:00 PM)",
    itemCustomization: "Happy Birthday Alex!",
    dietaryNote: "Nut allergy",
    isGift: true,
    giftRecipient: "Alex",
    includeCard: true,
    cardMessage: "See you by the fire.",
  });

  assert.match(line ?? "", /Celebration Cake/);
  assert.match(line ?? "", /Happy Birthday Alex!/);
  assert.match(line ?? "", /Nut allergy/);
  assert.match(line ?? "", /recipient: Alex/);
  assert.match(line ?? "", /See you by the fire/);
});

test("requested quantity is an operations note, never a price line", () => {
  const line = formatAddOnPreferenceNote("Chocolate Truffles", {
    selectedDate: "Friday, 10/16",
    requestedUnits: 3,
  });
  assert.match(line ?? "", /quantity requested: 3/);
  assert.match(line ?? "", /billed by the front desk/);
  assert.doesNotMatch(line ?? "", /\$/);

  // A single unit adds no noise.
  assert.doesNotMatch(
    formatAddOnPreferenceNote("Chocolate Truffles", { selectedDate: "Friday, 10/16", requestedUnits: 1 }) ?? "",
    /quantity requested/,
  );
});

test("mandatory quantity instructions survive reservation note truncation", () => {
  const quantity = formatAddOnPreferenceNote("Chocolate Truffles", { requestedUnits: 3 })!;
  const longGuestNote = "Please make the stay special. ".repeat(120);
  const note = composeReservationNotes([quantity], longGuestNote);

  assert.ok(note.length <= RESERVATION_NOTE_LIMIT);
  assert.match(note, /quantity requested: 3/);
  assert.ok(note.indexOf("quantity requested") < note.indexOf("Please make"));

  // Quantity lines are ordered ahead of non-quantity add-on lines too.
  const other = formatAddOnPreferenceNote("Fresh Cut Flowers", { selectedDate: "Friday" })!;
  const crowded = composeReservationNotes([other, quantity], "guest text");
  assert.ok(crowded.indexOf("quantity requested") < crowded.indexOf("Fresh Cut Flowers"));
});

test("reservation note composition keeps short notes intact and caps long ones", () => {
  assert.equal(
    composeReservationNotes([], "  Hello front desk  "),
    "Hello front desk",
  );
  assert.equal(composeReservationNotes([], ""), "");
  const long = composeReservationNotes([], "x".repeat(5000));
  assert.equal(long.length, RESERVATION_NOTE_LIMIT);
});

test("all mandatory quantity requests precede even oversized optional details", () => {
  const mandatory = ["Wine: quantity requested: 3", "Flowers: quantity requested: 2"];
  const note = composeReservationNotes(["customization: " + "x".repeat(4000)], "y".repeat(4000), 1000, mandatory);
  assert.ok(note.length <= 1000);
  for (const line of mandatory) assert.ok(note.includes(line));
  assert.throws(() => composeReservationNotes([], "", 10, mandatory), /Quantity requests exceed/);
});

test("guest notes preserve a single available character and omit an empty suffix", () => {
  const base = composeReservationNotes(["instruction"], "");
  assert.equal(composeReservationNotes(["instruction"], "abc", base.length + 2), base);
  assert.equal(composeReservationNotes(["instruction"], "abc", base.length + 3), base + "\n\na");
});
