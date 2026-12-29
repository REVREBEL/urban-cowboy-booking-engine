import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Arrive } from "./PhotoArrival";
import { InlineDateRangePicker } from "../components/booking/search/InlineDateRangePicker";

function StayHarness({ initialNights = 0, promoCode = "" }: { initialNights?: number; promoCode?: string }) {
  const [range, setRange] = useState<[string | null, string | null]>(["2027-01-07", initialNights ? "2027-01-09" : null]);
  const nights = range[0] && range[1] ? (Date.parse(range[1]) - Date.parse(range[0])) / 86400000 : 0;
  return <Arrive checkIn={range[0]} checkOut={range[1]} setRange={(start, end) => setRange([start, end])}
    adults={2} children={0} infants={0} setAdults={vi.fn()} setChildren={vi.fn()} setInfants={vi.fn()}
    accessible={false} setAccessible={vi.fn()} location="CATSKILLS" setLocation={vi.fn()}
    promoCode={promoCode} setPromoCode={vi.fn()} activeSection={null} setActiveSection={vi.fn()}
    dailyRates={{}} loadCalendar={vi.fn().mockResolvedValue(undefined)} onMatch={vi.fn()} onBrowse={vi.fn()}
    nights={nights} stories={null} showQuickSelect={false} />;
}

describe("mobile stay calendar review", () => {
  it("reveals only after nights are completed and closes on confirmation", () => {
    render(<StayHarness />);
    expect(screen.queryByRole("region", { name: "Stay calendar" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Number of nights: Select nights" }));
    fireEvent.click(screen.getByRole("button", { name: "Select Nights" }));
    expect(screen.getByRole("region", { name: "Stay calendar" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirm Dates" }));
    expect(screen.queryByRole("region", { name: "Stay calendar" })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Number of nights: 1" }));
  });

  it("preserves the entered nights when another arrival is selected", () => {
    render(<StayHarness initialNights={2} />);
    const calendar = screen.getByRole("region", { name: "Stay calendar" });
    fireEvent.click(within(calendar).getByRole("button", { name: "2027-01-12" }));
    expect(screen.getByRole("button", { name: "Check-in: Jan 12, 2027" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Number of nights: 2" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm Dates" })).toBeEnabled();
  });

  it("omits the promo clause from the calendar summary when no code is applied", () => {
    render(<StayHarness initialNights={2} />);
    const summary = within(screen.getByRole("region", { name: "Stay calendar" })).getByRole("status");
    expect(summary).toHaveTextContent("Based on 2 adults, 0 children and 0 infants.");
    expect(summary).not.toHaveTextContent("promo");
  });

  it("names the applied promo code in the calendar summary", () => {
    render(<StayHarness initialNights={2} promoCode="FALL2026" />);
    expect(within(screen.getByRole("region", { name: "Stay calendar" })).getByRole("status"))
      .toHaveTextContent("Based on 2 adults, 0 children and 0 infants, promo code FALL2026 applied to your search.");
  });

  it("hides the arrival-month title the confirmed range already states", () => {
    render(<StayHarness initialNights={2} />);
    const calendar = screen.getByRole("region", { name: "Stay calendar" });
    expect(within(calendar).queryByText("January 2027")).not.toBeInTheDocument();
    expect(within(calendar).getByRole("grid", { name: "January 2027" })).toBeInTheDocument();
  });

  it("names the month once the guest navigates away from the arrival month", () => {
    render(<StayHarness initialNights={2} />);
    const calendar = screen.getByRole("region", { name: "Stay calendar" });
    fireEvent.click(within(calendar).getByRole("button", { name: "Next month" }));
    expect(within(calendar).getByText("February 2027")).toBeInTheDocument();
  });

  it("does not repeat the derived check-out date under the stay fields", () => {
    render(<StayHarness initialNights={2} />);
    expect(screen.queryByText(/Check-out:/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Number of nights: 2" })).toBeInTheDocument();
  });

  it("keeps month titles in the standard desktop calendar", () => {
    render(<InlineDateRangePicker checkIn="2027-01-07" checkOut="2027-01-09" onChange={vi.fn()} />);
    expect(screen.getByText("January 2027")).toBeInTheDocument();
    expect(screen.getByText("February 2027")).toBeInTheDocument();
  });

  it("does not move a fixed-duration stay past the available date window", () => {
    const onChange = vi.fn();
    render(<InlineDateRangePicker checkIn="2027-01-07" checkOut="2027-01-09" stayNights={2}
      minDate="2027-01-01" maxDate="2027-01-15" onChange={onChange} />);
    const date = screen.getByRole("button", { name: "2027-01-14" });
    expect(date).toBeDisabled();
    fireEvent.click(date);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "2027-01-13" }));
    expect(onChange).toHaveBeenCalledWith("2027-01-13", "2027-01-15");
  });
});