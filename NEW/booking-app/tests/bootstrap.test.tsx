import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { bootstrapApi, resetLocationsCache } from "@/lib/api/transport";
import App from "@/App";

describe("COW-233 bootstrap transport & Studio states", () => {
  beforeEach(() => {
    resetLocationsCache();
    window.history.replaceState(null, "", "/");
    Object.defineProperty(window, "scrollTo", { value: vi.fn(), writable: true, configurable: true });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("retries bootstrapApi.locations() after a failed fetch and caches only success", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new TypeError("network down"))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            locations: {
              hotel: {
                id: "loc-1",
                fullLocationName: "Urban Cowboy Lodge",
                enableEventDatesQuickSelection: false,
                featureSectionEnabled: false,
                features: [],
                city: "Big Indian",
                state: "NY",
                privacyPolicyUrl: null,
                termsConditionsUrl: null,
                accessibilityUrl: null,
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    const first = await bootstrapApi.locations();
    expect(first).toEqual({});

    const second = await bootstrapApi.locations();
    expect(second.hotel?.fullLocationName).toBe("Urban Cowboy Lodge");

    const third = await bootstrapApi.locations();
    expect(third.hotel?.id).toBe("loc-1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("renders disabled state instead of endless spinner when Studio config rejects (503)", async () => {
    window.history.replaceState(null, "", "/booking/studio");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "d1_not_configured" }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      }),
    );

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText("Booking Studio is disabled for this location.")).toBeTruthy();
    });
    expect(screen.queryByText("Loading booking configuration…")).toBeNull();
  });

  it("renders disabled state when Studio config returns enabled: false", async () => {
    window.history.replaceState(null, "", "/booking/studio");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ enabled: false, demoLayout: "card" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText("Booking Studio is disabled for this location.")).toBeTruthy();
    });
  });

  it("renders Photo shell when Studio config returns enabled: true and demoLayout: photo", async () => {
    window.history.replaceState(null, "", "/booking/studio");
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/studio/config")) {
        return new Response(JSON.stringify({ enabled: true, demoLayout: "photo" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: "not_found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    });

    const { container } = render(<App />);
    await waitFor(() => {
      expect(container.querySelector("[data-photo-journey-header]")).not.toBeNull();
    });
    expect(screen.getByText("Photo journey")).toBeTruthy();
  });
});
