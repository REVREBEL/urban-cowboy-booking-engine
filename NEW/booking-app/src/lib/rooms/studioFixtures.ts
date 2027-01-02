import { ROOM_IMAGE_ASSETS } from "./roomImagePlaceholders";
import { resolveRoomMerchandising } from "./roomMerchandising";
import type { RoomTypeGroupKey } from "@/types/accommodations";
import type { AvailabilityResponse, HotelConfig, ShapedRoom } from "@/types/mews";
import { buildRooms } from "./shaping";

export type DemoScenario = "default" | "soldout" | "family" | "dog" | "nonrefundable" | "member" | "error";

export function getDemoScenario(): DemoScenario {
  if (typeof window === "undefined") return "default";
  const raw = new URLSearchParams(window.location.search).get("scenario");
  if (
    raw === "soldout" ||
    raw === "family" ||
    raw === "dog" ||
    raw === "nonrefundable" ||
    raw === "member" ||
    raw === "error"
  ) {
    return raw;
  }
  return "default";
}

export const STUDIO_HOTEL: HotelConfig = {
  Id: "studio-location-hotel",
  ImageBaseUrl: "",
  Name: { en: "Urban Cowboy Lodge · DEMO" },
  Description: { en: "Simulated booking data. No reservations are created." },
  DefaultCurrencyCode: "USD",
  PaymentGateway: null,
  RoomCategories: [
    {
      Id: "demo-alpine",
      Name: { en: "Alpine Bathing Suite" },
      Description: { en: "Iconic indoor soaking tub and forest views." },
      ImageIds: [
        ROOM_IMAGE_ASSETS.ALPINE_BATHING_SUITE,
        ROOM_IMAGE_ASSETS.ALPINE_HEADBOARD,
        ROOM_IMAGE_ASSETS.ALPINE_PENTHOUSE_COPPER_TUB,
      ],
      NormalBedCount: 1,
      ExtraBedCount: 0,
      SpaceType: "Suite",
      Property: "hotel",
    },
    {
      Id: "demo-forest",
      Name: { en: "Forest House King" },
      Description: { en: "Cozy Catskills comfort tucked among the pines." },
      ImageIds: [
        ROOM_IMAGE_ASSETS.LODGE_PENTHOUSE_BEDROOM,
        ROOM_IMAGE_ASSETS.LODGE_PENTHOUSE_LIVING_ROOM,
      ],
      NormalBedCount: 2,
      ExtraBedCount: 0,
      SpaceType: "Room",
      Property: "hotel",
    },
    {
      Id: "demo-opa-cabin",
      Name: { en: "Opa's Cabin 2 Bedroom" },
      Description: {
        en: "Demo only: two bedrooms, a vaulted living room, river-stone hearth, and full kitchen.",
      },
      ImageIds: [
        "https://cdn.prod.website-files.com/6abc810fd801e90511049adb/6ac89730346974fa55ed2a44_Opas%20Cabing%20Living%20Room-2.jpg",
      ],
      NormalBedCount: 2,
      ExtraBedCount: 0,
      SpaceType: "Suite",
      Property: "hotel",
    },
    {
      Id: "demo-cabin",
      Name: { en: "The Cabin" },
      Description: { en: "Your own secluded mountain hideaway." },
      ImageIds: [
        ROOM_IMAGE_ASSETS.CABIN_BEDS,
        ROOM_IMAGE_ASSETS.CABIN_SITTING_AREA_SOAKING_TUB,
        ROOM_IMAGE_ASSETS.CABIN_SIDE_VIEW_SITTING_AREA,
      ],
      NormalBedCount: 1,
      ExtraBedCount: 0,
      SpaceType: "Cabin",
      Property: "hotel",
    },
  ],
  Products: [
    {
      Id: "demo-flowers",
      Name: { en: "Fresh Cut Flowers" },
      Description: { en: "Local seasonal botanical bouquet arranged in a glass vase for arrival." },
      CategoryId: null,
      ImageId: ROOM_IMAGE_ASSETS.ALPINE_BATHING_SUITE,
      AlwaysIncluded: false,
      Prices: { USD: 75 },
      ChargingMode: "Once",
      Property: "hotel",
    },
    {
      Id: "demo-wine",
      Name: { en: "Welcome Wine Bottle" },
      Description: { en: "Curated natural bottle chilled and waiting in your room on arrival." },
      CategoryId: null,
      ImageId: ROOM_IMAGE_ASSETS.LODGE_PENTHOUSE_LIVING_ROOM,
      AlwaysIncluded: false,
      Prices: { USD: 85 },
      ChargingMode: "Once",
      Property: "hotel",
    },
    {
      Id: "demo-truffles",
      Name: { en: "Chocolate Truffles" },
      Description: { en: "Six handpicked Catskills artisan chocolate truffles waiting in your room." },
      CategoryId: null,
      ImageId: ROOM_IMAGE_ASSETS.WALDEN_SUNRISE_BATHING_SUITE,
      AlwaysIncluded: false,
      Prices: { USD: 45 },
      ChargingMode: "Once",
      Property: "hotel",
    },
    {
      Id: "demo-pup",
      Name: { en: "Bring Your Pup" },
      Description: { en: "Plush dog bed, ceramic water bowl, and house-made treats waiting for your dog." },
      CategoryId: null,
      ImageId: ROOM_IMAGE_ASSETS.CABIN_SIDE_VIEW_SITTING_AREA,
      AlwaysIncluded: false,
      Prices: { USD: 95 },
      ChargingMode: "Once",
      Property: "hotel",
    },
  ],
  Properties: [{ key: "hotel", label: "Urban Cowboy Lodge Catskills" }],
};

export function studioAvailability(): AvailabilityResponse {
  const scenario = getDemoScenario();
  if (scenario === "error") throw new Error("studio_simulated_availability_error");
  const sold = scenario === "soldout";
  const nonref = scenario === "nonrefundable";
  const rateId = nonref ? "demo-advance" : scenario === "member" ? "demo-member" : "demo-flex";
  return {
    RateGroups: [
      {
        Id: "demo-group",
        SettlementType: "Automatic",
        SettlementAction: "ChargeCreditCard",
        SettlementTrigger: "Confirmation",
        SettlementValue: 0.5,
      },
    ],
    Rates: [
      {
        Id: rateId,
        Name: {
          en: nonref
            ? "Plan Ahead · Non-refundable"
            : scenario === "member"
              ? "Member Rate"
              : "Flexible Rate",
        },
        Description: {
          en: nonref
            ? "Non-refundable demo rate"
            : "Free cancellation according to the displayed policy",
        },
        RateGroupId: "demo-group",
        IsPrivate: false,
      },
    ],
    RoomCategoryAvailabilities: STUDIO_HOTEL.RoomCategories.map((room, index) => {
      const available =
        !sold &&
        (scenario !== "family" || room.Id !== "demo-alpine") &&
        (scenario !== "dog" || room.Id === "demo-cabin" || room.Id === "demo-opa-cabin");
      const gross = [975, 675, 825, 825][index];
      const amount = (n: number) => ({
        USD: { Currency: "USD", GrossValue: n, NetValue: Math.round((n / 1.1) * 100) / 100 },
      });
      return {
        RoomCategoryId: room.Id,
        AvailableRoomCount: available ? index + 1 : 0,
        RoomOccupancyAvailabilities: available
          ? [
              {
                AdultCount: 2,
                ChildCount: scenario === "family" ? 1 : 0,
                OccupancyData: [],
                Pricing: [
                  {
                    RateId: rateId,
                    Price: { TotalAmount: amount(gross), AverageAmountPerTimeUnit: amount(gross / 3) },
                  },
                ],
              },
            ]
          : [],
      };
    }),
  };
}

export function studioPhotoRoomCatalog(): ShapedRoom[] {
  return buildRooms(studioAvailability(), STUDIO_HOTEL).map((room) => {
    if (room.merchandising) return room;
    const fallback = resolveRoomMerchandising(room.roomTypeId, room.name);
    if (fallback) return { ...room, merchandising: fallback.merchandising, merchandisingSource: fallback.source };
    const groupById: Record<string, RoomTypeGroupKey> = {
      "demo-alpine": "alpine",
      "demo-forest": "forest-house",
      "demo-opa-cabin": "opas",
      "demo-cabin": "cabin",
    };
    const g = groupById[room.roomTypeId];
    return g ? room : room;
  });
}
