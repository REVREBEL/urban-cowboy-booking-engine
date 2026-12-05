import { describe, expect, it } from "vitest";
import { SAMPLE_RESERVATIONS, cancellationFee, modificationFee, priceStay, findByConfirmation } from "./reservations";

const [flex, prepaid] = SAMPLE_RESERVATIONS;

describe("manage reservation policy", () => {
  it("cancelling a flexible booking before the deadline is free", () => {
    expect(cancellationFee(flex, "2026-12-20T12:00:00")).toBe(0);
  });
  it("cancelling a flexible booking after the deadline charges the rate's penalty share", () => {
    expect(cancellationFee(flex, "2026-12-22T12:00:00")).toBe(Math.round(priceStay(flex).total * 0.33 * 100) / 100);
  });
  it("non-refundable bookings forfeit the full total", () => {
    expect(cancellationFee(prepaid, "2026-11-01T00:00:00")).toBe(priceStay(prepaid).total);
  });
  it("late changes on a flexible rate carry the flat fee", () => {
    expect(modificationFee(flex, "2026-12-22T12:00:00")).toBe(50);
  });
  it("lookup needs both confirmation number and last name", () => {
    expect(findByConfirmation("uc-48213", "rivera")?.firstName).toBe("Maya");
    expect(findByConfirmation("UC-48213", "Okafor")).toBeUndefined();
  });
});
