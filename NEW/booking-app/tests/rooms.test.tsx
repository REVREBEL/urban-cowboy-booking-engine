import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { toPropertyUtc } from "../src/lib/formatting/format";
import { buildRooms } from "../src/lib/rooms/shaping";
import { isRoomRecommendationEligible, rankRecommendedRooms } from "../src/lib/rooms/roomMatching";
import { toDetailRoom } from "../src/lib/rooms/photoTourRooms";
import { getRoomImagesByRoomId } from "../src/lib/rooms/roomImagePlaceholders";
import { buildTopMatchCopy, parseRecommendationPreferences } from "../src/lib/rooms/topMatch";
import { cmsHighlightsForPhoto, roomAmenities } from "../src/lib/rooms/cmsTour";
import { groupBuildingRows, packBuildingRows } from "../src/lib/rooms/roomView";
import { STUDIO_HOTEL, studioAvailability } from "../src/lib/rooms/studioFixtures";
import { HelpMeChooseModal } from "../src/components/pages/rooms/HelpMeChooseModal";
import type { AvailabilityResponse, HotelConfig } from "../src/types/mews";

const ALPINE_MEWS_ID = "9cbb022a-742f-4abe-9586-b10600706caf";
const CABIN_MEWS_ID = "e90c2a72-1cf8-4246-84d7-b10600706caf";
const WALDEN_NO_DOG_ID = "a9deaf36-5ab1-47ce-ac68-b10600706caf";

const testHotel: HotelConfig = {
  ...STUDIO_HOTEL,
  RoomCategories: [
    { Id: ALPINE_MEWS_ID, Name: { en: "Alpine Bathing Suite" }, Description: { en: "Indoor clawfoot tub." }, ImageIds: ["img-1"], NormalBedCount: 1, ExtraBedCount: 0, SpaceType: "Suite", Property: "hotel" },
    { Id: CABIN_MEWS_ID, Name: { en: "The Cabin" }, Description: { en: "Standalone cabin." }, ImageIds: ["img-2"], NormalBedCount: 1, ExtraBedCount: 0, SpaceType: "Cabin", Property: "hotel" },
    { Id: WALDEN_NO_DOG_ID, Name: { en: "Walden Forest Bathing Suite with Den" }, Description: { en: "No dogs." }, ImageIds: ["img-3"], NormalBedCount: 1, ExtraBedCount: 0, SpaceType: "Suite", Property: "hotel" },
  ],
};

const testAvailability: AvailabilityResponse = {
  RateGroups: [
    { Id: "rg-auto", SettlementType: "Automatic", SettlementAction: "ChargeCreditCard" },
    { Id: "rg-manual", SettlementType: "Manual", SettlementAction: "CreatePreauthorization" },
  ],
  Rates: [
    { Id: "r-flex", Name: { en: "Flexible" }, RateGroupId: "rg-auto", IsPrivate: false },
    { Id: "r-manual", Name: { en: "Pay at Hotel" }, RateGroupId: "rg-manual", IsPrivate: false },
  ],
  RoomCategoryAvailabilities: [
    {
      RoomCategoryId: ALPINE_MEWS_ID,
      AvailableRoomCount: 2,
      RoomOccupancyAvailabilities: [
        {
          AdultCount: 2,
          ChildCount: 0,
          OccupancyData: [],
          Pricing: [
            { RateId: "r-flex", Price: { TotalAmount: { USD: { GrossValue: 900 } }, AverageAmountPerTimeUnit: { USD: { GrossValue: 450 } } } },
            { RateId: "r-manual", Price: { TotalAmount: { USD: { GrossValue: 500 } }, AverageAmountPerTimeUnit: { USD: { GrossValue: 250 } } } },
          ],
        },
      ],
    },
    {
      RoomCategoryId: CABIN_MEWS_ID,
      AvailableRoomCount: 1,
      RoomOccupancyAvailabilities: [
        {
          AdultCount: 2,
          ChildCount: 0,
          OccupancyData: [],
          Pricing: [
            { RateId: "r-flex", Price: { TotalAmount: { USD: { GrossValue: 1100 } }, AverageAmountPerTimeUnit: { USD: { GrossValue: 550 } } } },
          ],
        },
      ],
    },
    {
      RoomCategoryId: WALDEN_NO_DOG_ID,
      AvailableRoomCount: 1,
      RoomOccupancyAvailabilities: [
        {
          AdultCount: 2,
          ChildCount: 0,
          OccupancyData: [],
          Pricing: [
            { RateId: "r-flex", Price: { TotalAmount: { USD: { GrossValue: 800 } }, AverageAmountPerTimeUnit: { USD: { GrossValue: 400 } } } },
          ],
        },
      ],
    },
  ],
};

describe("rooms shaping", () => {
  it("filters out manual rates and sorts rooms by lowest payable gross", () => {
    const rooms = buildRooms(testAvailability, testHotel);
    expect(rooms.map((r) => r.roomTypeId)).toEqual([WALDEN_NO_DOG_ID, ALPINE_MEWS_ID, CABIN_MEWS_ID]);
    expect(rooms.find((r) => r.roomTypeId === ALPINE_MEWS_ID)?.rates.map((r) => r.rateId)).toEqual(["r-flex"]);
  });

  it("converts property-local dates to DST-aware UTC midnight timestamps", () => {
    expect(toPropertyUtc("2027-01-08", "America/New_York")).toBe("2027-01-08T05:00:00.000Z");
    expect(toPropertyUtc("2026-07-10", "America/New_York")).toBe("2026-07-10T04:00:00.000Z");
    expect(toPropertyUtc("2027-01-08T05:00:00.000Z", "America/New_York")).toBe("2027-01-08T05:00:00.000Z");
  });

  it("shapes Studio fixtures cleanly", () => {
    const rooms = buildRooms(studioAvailability(), STUDIO_HOTEL);
    expect(rooms.length).toBeGreaterThan(0);
  });
});

describe("roomMatching and topMatch", () => {
  const rooms = buildRooms(testAvailability, testHotel);

  it("excludes adults-only rooms when children are present", () => {
    const alpine = rooms.find((r) => r.roomTypeId === ALPINE_MEWS_ID)!;
    const cabin = rooms.find((r) => r.roomTypeId === CABIN_MEWS_ID)!;
    expect(isRoomRecommendationEligible(alpine, null, { children: 1, infants: 0 })).toBe(false);
    expect(isRoomRecommendationEligible(cabin, null, { children: 1, infants: 0 })).toBe(true);
  });

  it("excludes non-dog-friendly rooms when dog is requested and ranks top match first", () => {
    const prefs = { party: "partner" as const, dog: true, interests: ["indoor-sanctuaries" as const, "your-own-hideaway" as const] };
    const ranked = rankRecommendedRooms(rooms, prefs, { children: 0, infants: 0 });
    expect(ranked.some((r) => r.roomTypeId === WALDEN_NO_DOG_ID)).toBe(false);
    expect(ranked[0]?.roomTypeId).toBe(CABIN_MEWS_ID);

    const copy = buildTopMatchCopy(ranked[0].name, prefs, "2026-07-10", ranked[0].merchandising);
    expect(copy.match_badge).toBe("YOUR TOP MATCH");
    expect(copy.season_label).toBe("summer");
  });

  it("parses valid recommendation preferences from query string", () => {
    const parsed = parseRecommendationPreferences("?party=solo&dog=yes&interest=indoor-sanctuaries", {
      adults: 1,
      children: 0,
    });
    expect(parsed).toEqual({
      party: "solo",
      dog: true,
      interests: ["indoor-sanctuaries", undefined],
    });
  });
});

describe("cmsTour hotspots and restricted amenities", () => {
  it("matches hotspots by photo file id and enforces restricted visibility rule", () => {
    const photoUrl =
      "https://cdn.prod.website-files.com/6abc810fd801e90511049adb/6ac89730346974fa55ed2a44_alpine.jpg";
    const amenities = [
      { id: "am-1", name: "Clawfoot Tub", shortName: "Clawfoot Tub", shortDescription: "Soak", longDescription: null, iconPath: "/assets/icons/icons-simple/tub.svg", restricted: false },
      { id: "am-2", name: "Hidden Detail", shortName: "Hidden Detail", shortDescription: "Only on hotspot", longDescription: null, iconPath: null, restricted: true },
      { id: "am-3", name: "Secret Unpinned", shortName: "Secret Unpinned", shortDescription: "Must stay hidden", longDescription: null, iconPath: null, restricted: true },
    ];
    const hotspots = {
      "file:6ac89730346974fa55ed2a44": [
        { id: "hs-1", amenityId: "am-2", photoKey: "file:6ac89730346974fa55ed2a44", x: 50, y: 40, order: 0 },
      ],
    };

    const highlights = cmsHighlightsForPhoto(photoUrl, amenities, hotspots);
    expect(highlights).toHaveLength(1);
    expect(highlights[0].title).toBe("Hidden Detail");

    const visibleAmenities = roomAmenities(
      {
        id: ALPINE_MEWS_ID,
        name: "Alpine Bathing Suite",
        building: "Alpine Haus",
        eyebrow: "Alpine Haus",
        tagline: "",
        description: "",
        basePrice: 450,
        squareFeet: 0,
        bedType: "1 bed",
        maxGuests: 2,
        dogFriendly: true,
        adultsOnly: true,
        quiet: 3,
        features: [],
        highlights: [],
        cmsAmenities: amenities,
        images: [photoUrl],
        isMock: false,
      },
      new Set(["am-2"]),
    );
    expect(visibleAmenities.map((a) => a.id)).toEqual(["am-1", "am-2"]);
  });
});

describe("room view grid packing", () => {
  it("groups adjacent single-room buildings without splitting", () => {
    expect(groupBuildingRows([1, 1, 3, 1])).toEqual([[0, 1], [2], [3]]);
  });

  it("packs blocks into rows keeping order deterministic", () => {
    const packed = packBuildingRows(
      [
        { id: "a", size: 3 },
        { id: "b", size: 2 },
        { id: "c", size: 1 },
      ],
      4,
    );
    expect(packed.map((item) => item.block.id)).toEqual(["a", "c", "b"]);
    expect(packed[0].startsRow).toBe(true);
    expect(packed[1].startsRow).toBe(false);
    expect(packed[2].startsRow).toBe(true);
  });
});

describe("browse eligibility, detail images, and modal sync", () => {
  const rooms = buildRooms(testAvailability, testHotel);

  it("excludes 21+ rooms with children and preserves price order when preferences is null", () => {
    const eligible = rankRecommendedRooms(rooms, null, { children: 1, infants: 0 });
    expect(eligible.some((r) => r.roomTypeId === ALPINE_MEWS_ID)).toBe(false);
    expect(eligible.some((r) => r.roomTypeId === CABIN_MEWS_ID)).toBe(true);
    const prices = eligible.map((r) => r.fromGross ?? Infinity);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
  });

  it("excludes non-dog-friendly rooms when dogRequested is true even with null preferences", () => {
    const eligible = rankRecommendedRooms(rooms, null, {
      children: 0,
      infants: 0,
      dogRequested: true,
    });
    expect(eligible.some((r) => r.roomTypeId === WALDEN_NO_DOG_ID)).toBe(false);
    expect(eligible.some((r) => r.roomTypeId === CABIN_MEWS_ID)).toBe(true);
  });

  it("uses published CMS gallery images in toDetailRoom and falls back to room-specific assets", () => {
    const cabin = rooms.find((r) => r.roomTypeId === CABIN_MEWS_ID)!;
    const cabinNoMewsImages = { ...cabin, imageIds: [] };
    const cmsUrl = "https://cdn.prod.website-files.com/example/cabin-cms.jpg";

    const withGallery = toDetailRoom(
      cabinNoMewsImages,
      "",
      { roomTypeId: CABIN_MEWS_ID, images: [cmsUrl] },
      "editorial",
    );
    expect(withGallery.images).toEqual([cmsUrl]);

    const withFallback = toDetailRoom(cabinNoMewsImages, "");
    expect(withFallback.images).toEqual(getRoomImagesByRoomId(cabin.merchandising?.key ?? ""));
  });

  it("syncs HelpMeChooseModal state when re-opened after initialPreferences changes or clears", async () => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const renderModal = async (
      isOpen: boolean,
      initialPreferences?: { party: "solo" | "partner"; dog: boolean; interests: ["indoor-sanctuaries"] },
    ) => {
      await act(async () => {
        root.render(
          <HelpMeChooseModal
            isOpen={isOpen}
            onClose={() => {}}
            onSubmit={() => {}}
            initialPreferences={initialPreferences}
          />,
        );
      });
    };

    try {
      await renderModal(false, undefined);
      await renderModal(true, { party: "solo", dog: true, interests: ["indoor-sanctuaries"] });
      const soloBtn = Array.from(document.body.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "Solo",
      );
      expect(soloBtn?.getAttribute("aria-pressed")).toBe("true");

      await renderModal(false, undefined);
      await renderModal(true, undefined);
      const soloBtnAfterClear = Array.from(document.body.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "Solo",
      );
      expect(soloBtnAfterClear?.getAttribute("aria-pressed")).toBe("false");
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});
