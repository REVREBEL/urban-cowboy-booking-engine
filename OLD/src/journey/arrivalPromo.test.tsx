import { beforeAll, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Arrive } from "./PhotoArrival";

// The promo panel keeps itself in view on a bottom-anchored form; jsdom has no
// real scrolling.
beforeAll(() => {
  Object.defineProperty(window, "scrollBy", { writable: true, value: () => {} });
});

type ArriveProps = Parameters<typeof Arrive>[0];

const arrivalProps = (overrides: Partial<ArriveProps> = {}): ArriveProps => ({
  checkIn: null,
  checkOut: null,
  setRange: vi.fn(),
  adults: 2,
  children: 0,
  infants: 0,
  setAdults: vi.fn(),
  setChildren: vi.fn(),
  setInfants: vi.fn(),
  accessible: false,
  setAccessible: vi.fn(),
  location: "urban-cowboy",
  setLocation: vi.fn(),
  promoCode: "",
  setPromoCode: vi.fn(),
  activeSection: null,
  setActiveSection: vi.fn(),
  dailyRates: {},
  loadCalendar: vi.fn().mockResolvedValue(undefined),
  onMatch: vi.fn(),
  onBrowse: vi.fn(),
  nights: 0,
  stories: null,
  showQuickSelect: false,
  ...overrides,
});

const renderArrive = (overrides: Partial<ArriveProps> = {}) => render(<Arrive {...arrivalProps(overrides)} />);

describe("mobile promo code expandable dropdown", () => {
  it("starts collapsed and points its trigger at the panel it controls", () => {
    renderArrive();
    const trigger = screen.getByRole("button", { name: "Promo code (optional)" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveAttribute("aria-controls", "arrival-mobile-promo");
    expect(document.getElementById("arrival-mobile-promo")).toBeNull();
  });

  it("reveals the promo entry panel and announces the expanded state", () => {
    renderArrive();
    const trigger = screen.getByRole("button", { name: "Promo code (optional)" });
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById("arrival-mobile-promo")).not.toBeNull();
    expect(screen.getByRole("dialog", { name: "Promo code entry" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Promo/Group Code")).toBeInTheDocument();
  });

  it("closes on Escape and returns focus to the trigger", () => {
    renderArrive();
    const trigger = screen.getByRole("button", { name: "Promo code (optional)" });
    fireEvent.click(trigger);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.getElementById("arrival-mobile-promo")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("keeps an entered code visible on the collapsed trigger", () => {
    renderArrive({ promoCode: "FALL2026" });
    const trigger = screen.getByRole("button", { name: "Promo code: FALL2026" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    expect(screen.getByPlaceholderText("Promo/Group Code")).toHaveValue("FALL2026");
  });
});
