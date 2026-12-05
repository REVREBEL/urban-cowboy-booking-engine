import { describe, expect, it } from "vitest";
import { wheelDate, pickerYears, stayDeparture, remainingNights } from "./dateWheel";

describe("date wheel", () => {
  it("clamps a 31st to the selected month's last day", () => {
    expect(wheelDate(2027, 4, 31, "2026-11-29")).toBe("2027-04-30");
  });
  it("preserves February 29 only in a leap year", () => {
    expect(wheelDate(2028, 2, 29, "2026-11-29")).toBe("2028-02-29");
    expect(wheelDate(2027, 2, 29, "2026-11-29")).toBe("2027-02-28");
  });
  it("does not select a date before the supplied minimum", () => {
    expect(wheelDate(2026, 11, 28, "2026-11-29")).toBe("2026-11-29");
    expect(wheelDate(2026, 12, 9, "2026-12-10")).toBe("2026-12-10");
  });
});
describe("hotel date entry window", () => {
  it("offers exactly three discrete years", () => {
    expect(pickerYears(2026)).toEqual([2026, 2027, 2028]);
  });
  it("bounds custom arrival entry to the 365-day forward window", () => {
    const end = stayDeparture("2026-11-29", 365);
    expect(end).toBe("2027-11-29");
    expect(wheelDate(2028, 1, 1, "2026-11-29", end)).toBe("2027-11-29");
  });
  it("derives checkout from nights across year and DST boundaries", () => {
    expect(stayDeparture("2026-12-30", 3)).toBe("2027-01-02");
    expect(stayDeparture("2027-03-13", 3)).toBe("2027-03-16");
    expect(remainingNights("2027-11-27", "2027-11-29")).toBe(2);
  });
});
