import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { mergeAddOnMerchandising } from "../src/lib/extras/addOnMerchandising";
import {
  addOnKind,
  addOnPreferenceSummary,
  addOnStayDates,
  defaultAddOnPreference,
  filterForAddOn,
} from "../src/lib/extras/addonSmartLogic";
import {
  isHotelIncludedMeal,
  mandatoryReveillon,
  productLineTotal,
  stayCoversNight,
  upgradeBenefits,
  upgradeRooms,
} from "../src/lib/extras/extrasFiltering";
import {
  clampRequestedUnits,
  normalizeExtraQuantity,
} from "../src/lib/extras/extrasMerchandising";
import { ExtrasStep } from "../src/components/pages/extras/ExtrasStep";
import { UpgradePage } from "../src/components/pages/extras/UpgradePage";
import { BookingProvider } from "../src/lib/booking/bookingContext";
import { studioPhotoRoomCatalog } from "../src/lib/rooms/studioFixtures";
import type { AddOnCmsItem, MerchandisedAddOn } from "../src/types/add-on-cms";
import type { ShapedProduct } from "../src/types/mews";

const baseProduct: ShapedProduct = {
  id: "mews-wine",
  knownAddOn: "WELCOME_WINE",
  name: "Native Wine",
  description: "Native wine desc",
  price: 85,
  currency: "USD",
  chargingMode: "Once",
  imageId: null,
  property: "hotel",
};

const pupProduct: ShapedProduct = {
  id: "mews-pup",
  knownAddOn: "DOG_INCLUSION",
  name: "Dog Stay",
  description: "Pet welcome kit",
  price: 95,
  currency: "USD",
  chargingMode: "PerNight",
  imageId: null,
  property: "hotel",
};

const cmsWineA: AddOnCmsItem = {
  id: "cms-wine-a",
  name: "Natural Red",
  itemName: "Natural Red Bottle",
  shortDescription: "Short red",
  longDescription: "Long red desc",
  mewsProductId: "mews-wine",
  imageUrl: "https://cdn.prod.website-files.com/red.jpg",
  sortOrder: 1,
  quantityCap: 3,
  enableQuantity: true,
};

const cmsWineB: AddOnCmsItem = {
  id: "cms-wine-b",
  name: "Mushroom Chocolate",
  itemName: "Alice Mushroom Chocolate",
  shortDescription: "Calm your mind",
  longDescription: null,
  mewsProductId: "mews-wine",
  imageUrl: "https://cdn.prod.website-files.com/choco.jpg",
  sortOrder: 2,
};

describe("extrasMerchandising and addOnMerchandising", () => {
  it("normalizes COW-158 quantity caps conservatively and clamps units", () => {
    expect(normalizeExtraQuantity({ enableQuantity: true, quantityCap: 3 })).toEqual({
      enabled: true,
      cap: 3,
    });
    expect(normalizeExtraQuantity({ enableQuantity: true, quantityCap: 1 })).toEqual({
      enabled: false,
      cap: 1,
    });
    expect(normalizeExtraQuantity({ enableQuantity: false, quantityCap: 5 })).toEqual({
      enabled: false,
      cap: 1,
    });
    expect(clampRequestedUnits({ enabled: true, cap: 3 }, 99)).toBe(3);
    expect(clampRequestedUnits({ enabled: true, cap: 3 }, 0)).toBe(1);
    expect(clampRequestedUnits({ enabled: true, cap: 3 }, "2")).toBe(2);
  });

  it("merges D1 aliases over live products, ignores unbound CMS items, and retains native fallbacks", () => {
    const unbound: AddOnCmsItem = {
      id: "cms-unbound",
      name: "Unbound",
      itemName: "Unbound",
      shortDescription: null,
      longDescription: null,
      mewsProductId: null,
      imageUrl: null,
    };
    const merged = mergeAddOnMerchandising([baseProduct, pupProduct], [cmsWineA, cmsWineB, unbound]);
    expect(merged.map((m) => m.displayId)).toEqual(["cms-wine-a", "cms-wine-b", "mews:mews-pup"]);
    expect(merged[0].contentSource).toBe("d1");
    expect(merged[0].description).toBe("Long red desc");
    expect(merged[2].contentSource).toBe("mews");
  });
});

describe("addonSmartLogic", () => {
  it("keeps D1 alias copy authoritative over underlying knownAddOn key", () => {
    const merged = mergeAddOnMerchandising([baseProduct], [cmsWineB]);
    expect(addOnKind(merged[0])).toBe("chocolate-truffles");
    expect(filterForAddOn(merged[0])).toBe("dining");
  });

  it("guards malformed dates in addOnStayDates and builds default preferences + summaries", () => {
    const dates = addOnStayDates({ checkIn: "bad-date", checkOut: "", nights: 2 });
    expect(dates).toHaveLength(2);
    expect(dates[0].isArrival).toBe(true);

    const wine: MerchandisedAddOn = {
      ...baseProduct,
      displayId: "mews:mews-wine",
      cmsItemId: null,
      imageUrl: null,
      contentSource: "mews",
    };
    const pref = defaultAddOnPreference(wine, {
      checkIn: "2027-01-08",
      checkOut: "2027-01-10",
      nights: 2,
    });
    expect(addOnPreferenceSummary({ ...pref, requestedUnits: 2 })).toContain("×2");
  });
});

describe("extrasFiltering and upgrades", () => {
  it("computes productLineTotal across charging modes", () => {
    expect(productLineTotal(baseProduct, 3, 2)).toBe(85);
    expect(productLineTotal(pupProduct, 3, 2)).toBe(285);
    expect(productLineTotal({ ...baseProduct, chargingMode: "PerPerson" }, 3, 2)).toBe(170);
    expect(productLineTotal({ ...baseProduct, chargingMode: "PerPersonPerNight" }, 3, 2)).toBe(510);
  });

  it("filters included hotel meals and detects mandatory Reveillon nights", () => {
    expect(isHotelIncludedMeal({ ...baseProduct, name: "Breakfast Buffet", description: "" })).toBe(true);
    expect(isHotelIncludedMeal({ ...baseProduct, name: "Floating Breakfast", description: "" })).toBe(false);
    expect(stayCoversNight("2026-12-30", "2027-01-02", 12, 31)).toBe(true);
    expect(stayCoversNight("2026-12-26", "2026-12-30", 12, 31)).toBe(false);

    const gala: ShapedProduct = { ...baseProduct, id: "gala", name: "Réveillon de la Saint-Sylvestre" };
    expect(mandatoryReveillon([gala], "hotel", "sylvestre", "2026-12-30", "2027-01-02")?.id).toBe("gala");
    expect(mandatoryReveillon([gala], "hotel", "sylvestre", "2027-01-02", "2027-01-05")).toBeNull();
  });

  it("selects same-property higher-priced upgradeRooms and computes upgradeBenefits", () => {
    const rooms = studioPhotoRoomCatalog();
    const lowest = rooms.find((r) => r.roomTypeId === "demo-forest")!;
    const ups = upgradeRooms(rooms, lowest, lowest.fromGross ?? 0);
    expect(ups.length).toBeGreaterThan(0);
    expect(ups.every((r) => (r.fromGross ?? 0) > (lowest.fromGross ?? 0))).toBe(true);
    expect(upgradeBenefits(lowest, ups[0]).length).toBeGreaterThan(0);
  });
});

describe("ExtrasStep and UpgradePage rendering", () => {
  it("filters categories, toggles add-ons, and triggers skip/continue", async () => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const onToggle = vi.fn();
    const onProceed = vi.fn();
    const merged = mergeAddOnMerchandising([baseProduct, pupProduct], [cmsWineA]);

    try {
      await act(async () => {
        root.render(
          <ExtrasStep
            products={merged}
            imageBaseUrl=""
            selectedProductIds={[]}
            selectedDisplayByProduct={{}}
            preferences={{}}
            lockedProductIds={new Set()}
            nightsCount={2}
            guestsCount={2}
            checkIn="2027-01-08"
            checkOut="2027-01-10"
            roomName="Alpine Bathing Suite"
            rateName="Flexible Rate"
            extrasTotal={0}
            currency="USD"
            airportTransfer={false}
            onToggleAirportTransfer={() => {}}
            onToggle={onToggle}
            onSavePreference={() => {}}
            onProceedToPay={onProceed}
            onBack={() => {}}
          />,
        );
      });

      expect(container.textContent).toContain("Skip extras");
      const dogsTab = Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "Dogs",
      )!;
      await act(async () => {
        dogsTab.click();
      });
      expect(container.textContent).toContain("Dog Stay");
      expect(container.textContent).not.toContain("Natural Red Bottle");

      const addBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Add to stay"),
      )!;
      await act(async () => {
        addBtn.click();
      });
      expect(onToggle).toHaveBeenCalledTimes(1);

      const skipBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Skip extras"),
      )!;
      await act(async () => {
        skipBtn.click();
      });
      expect(onProceed).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("renders UpgradePage options for studio deep link and supports upgrade + revert", async () => {
    const originalPath = window.location.pathname + window.location.search;
    window.history.replaceState(
      null,
      "",
      "/booking/studio?step=upgrade&cat=demo-forest&rate=demo-flex&in=2027-01-08&out=2027-01-10",
    );
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <BookingProvider>
            <UpgradePage />
          </BookingProvider>,
        );
      });
      expect(container.textContent).toContain("Upgrade Your Stay");
      const upgradeBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Upgrade for"),
      )!;
      expect(upgradeBtn).toBeTruthy();

      await act(async () => {
        upgradeBtn.click();
      });
      expect(container.textContent).toContain("Upgrade selected · Revert");

      const revertBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Revert"),
      )!;
      await act(async () => {
        revertBtn.click();
      });
      expect(container.textContent).toContain("No thanks, keep my room");
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
      window.history.replaceState(null, "", originalPath);
    }
  });
});
