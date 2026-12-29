import { describe, expect, it } from "vitest";
import { arrivalRange, validArrivalGuests } from "./arrivalFields";

describe("mobile arrival fields", () => {
  it("preserves the guest selector's minimum adult count", () => {
    expect(validArrivalGuests(1, 0, 0)).toBe(true);
    expect(validArrivalGuests(0, 0, 0)).toBe(false);
    expect(validArrivalGuests(Number.NaN, 0, 0)).toBe(false);
  });
  it("accepts only nonnegative whole child counts", () => {
    expect(validArrivalGuests(2, 3, 0)).toBe(true);
    expect(validArrivalGuests(2, -1, 0)).toBe(false);
    expect(validArrivalGuests(2, 1.5, 0)).toBe(false);
  });
  it("retains the existing infant limit of ten", () => {
    expect(validArrivalGuests(2, 0, 10)).toBe(true);
    expect(validArrivalGuests(2, 0, 11)).toBe(false);
  });
  it("clears departure when arrival is moved to or beyond it", () => {
    expect(arrivalRange("2026-12-12", "2026-12-12")).toEqual(["2026-12-12", null]);
    expect(arrivalRange("2026-12-13", "2026-12-12")).toEqual(["2026-12-13", null]);
    expect(arrivalRange("2026-12-09", "2026-12-12")).toEqual(["2026-12-09", "2026-12-12"]);
  });
});