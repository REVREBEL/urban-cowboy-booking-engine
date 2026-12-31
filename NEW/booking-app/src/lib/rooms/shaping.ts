import { loc } from "@lib/formatting/format";
import { isSystemFeeProductId, knownAddOnKey, knownRateGroupKey } from "./catskillsMewsIds";
import { resolveRoomMerchandising } from "./roomMerchandising";
import type {
  AvailabilityResponse,
  HotelConfig,
  MewsAmount,
  MultiCurrencyAmount,
  Product,
  RateGroup,
  ShapedProduct,
  ShapedRate,
  ShapedRoom,
} from "@/types/mews";

type MoneyParts = {
  currency: string;
  gross: number | null;
  net: number | null;
  tax: number | null;
  source: MewsAmount | null;
};

function amountFor(amount: MultiCurrencyAmount | undefined | null, preferredCurrency: string): MoneyParts {
  const entries = amount ? (Object.entries(amount).filter(([, v]) => Boolean(v)) as [string, MewsAmount][]) : [];
  const preferred = amount?.[preferredCurrency];
  const selected: [string, MewsAmount] | null = preferred
    ? [preferredCurrency, preferred]
    : (entries[0] ?? null);
  if (!selected) {
    return { currency: preferredCurrency, gross: null, net: null, tax: null, source: null };
  }
  const [currency, source] = selected;
  const gross = typeof source.GrossValue === "number" ? source.GrossValue : null;
  const net = typeof source.NetValue === "number" ? source.NetValue : null;
  const taxValues = Array.isArray(source.TaxValues) ? source.TaxValues : [];
  const taxFromValues = taxValues.reduce((sum, item) => sum + (typeof item?.Value === "number" ? item.Value : 0), 0);
  const tax =
    taxValues.length > 0
      ? +taxFromValues.toFixed(2)
      : gross != null && net != null
        ? +(gross - net).toFixed(2)
        : null;
  return { currency, gross, net, tax, source };
}

function taxeSejourGross(source: MewsAmount | null): number | null {
  const items = source?.Breakdown?.Items;
  if (!Array.isArray(items)) return null;
  const gross = items
    .filter((i) => typeof i?.TaxRateCode === "string" && /-0%$/.test(i.TaxRateCode))
    .reduce((s, i) => s + (i.NetValue ?? 0) + (i.TaxValue ?? 0), 0);
  return gross > 0 ? +gross.toFixed(2) : null;
}

const EXCLUDED_RATE = /\bcse\b|partenaire|\bcos\b/i;
export const isBookingExcludedRate = (name: string): boolean => EXCLUDED_RATE.test(name);

export function buildRooms(avail: AvailabilityResponse, hotel: HotelConfig | null): ShapedRoom[] {
  const rateById = new Map((avail.Rates ?? []).map((r) => [r.Id, r]));
  const groupById = new Map<string, RateGroup>((avail.RateGroups ?? []).map((g) => [g.Id, g]));
  const categoryById = new Map((hotel?.RoomCategories ?? []).map((c) => [c.Id, c]));
  const currency = hotel?.DefaultCurrencyCode || "USD";
  const rooms: ShapedRoom[] = [];

  for (const rca of avail.RoomCategoryAvailabilities ?? []) {
    const byRate = new Map<
      string,
      {
        currency: string;
        totalGross: number | null;
        totalNet: number | null;
        totalTax: number | null;
        perNightGross: number | null;
        perNightNet: number | null;
        perNightTax: number | null;
        maxGross: number | null;
        maxNet: number | null;
        maxTax: number | null;
        citySejour: number | null;
      }
    >();

    for (const occ of rca.RoomOccupancyAvailabilities ?? []) {
      for (const p of occ.Pricing ?? []) {
        const total = amountFor(p.Price?.TotalAmount, currency);
        if (total.gross == null) continue;
        const perNight = amountFor(
          p.Price?.AverageAmountPerTimeUnit ?? p.Price?.AverageAmountPerNight,
          total.currency,
        );
        const max = amountFor(p.MaxPrice?.TotalAmount, total.currency);
        const prev = byRate.get(p.RateId);
        if (!prev || (prev.totalGross != null && total.gross < prev.totalGross)) {
          byRate.set(p.RateId, {
            currency: total.currency,
            totalGross: total.gross,
            totalNet: total.net,
            totalTax: total.tax,
            perNightGross: perNight.gross,
            perNightNet: perNight.net,
            perNightTax: perNight.tax,
            maxGross: max.gross,
            maxNet: max.net,
            maxTax: max.tax,
            citySejour: taxeSejourGross(total.source),
          });
        }
      }
    }

    const rates: ShapedRate[] = [];
    for (const [rateId, price] of byRate) {
      const rate = rateById.get(rateId);
      const name = loc(rate?.Name, "Rate");
      if (isBookingExcludedRate(name)) continue;
      const group = rate ? groupById.get(rate.RateGroupId) : undefined;
      const useMax = price.maxGross != null && price.totalGross != null && price.maxGross > price.totalGross;
      rates.push({
        rateId,
        rateGroupId: rate?.RateGroupId ?? "",
        knownRateGroup: rate?.RateGroupId ? knownRateGroupKey(rate.RateGroupId) : null,
        name,
        description: loc(rate?.Description ?? null, ""),
        isPrivate: rate?.IsPrivate ?? false,
        currency: price.currency,
        totalGross: price.totalGross,
        totalNet: price.totalNet,
        totalTax: price.totalTax,
        perNightGross: price.perNightGross,
        perNightNet: price.perNightNet,
        perNightTax: price.perNightTax,
        maxGross: useMax ? price.maxGross : null,
        maxNet: useMax ? price.maxNet : null,
        maxTax: useMax ? price.maxTax : null,
        citySejour: price.citySejour,
        settlement: {
          type: group?.SettlementType ?? "Automatic",
          action: group?.SettlementAction ?? "ChargeCreditCard",
          isAutomatic: (group?.SettlementType ?? "Automatic") === "Automatic",
          trigger: group?.SettlementTrigger ?? null,
          offset: group?.SettlementOffset ?? null,
          value: group?.SettlementValue ?? null,
          flatValue: group?.SettlementFlatValue ?? null,
          currencyCode: group?.SettlementCurrencyCode ?? null,
          maximumTimeUnits: group?.SettlementMaximumTimeUnits ?? null,
        },
      });
    }

    const payableRates = rates.filter((r) => r.settlement.isAutomatic);
    if (!payableRates.length) continue;
    payableRates.sort((a, b) => (a.totalGross ?? Infinity) - (b.totalGross ?? Infinity));
    const cat = categoryById.get(rca.RoomCategoryId);
    if (!cat) continue;
    const roomName = loc(cat.Name, "Room");
    const merchandisingResolution = resolveRoomMerchandising(rca.RoomCategoryId, roomName);
    rooms.push({
      roomTypeId: rca.RoomCategoryId,
      categoryId: rca.RoomCategoryId,
      name: roomName,
      description: loc(cat.Description ?? null, ""),
      imageIds: cat.ImageIds ?? [],
      normalBedCount: cat.NormalBedCount ?? 0,
      extraBedCount: cat.ExtraBedCount ?? 0,
      roomClass: cat.SpaceType ?? "Room",
      spaceType: cat.SpaceType ?? "Room",
      availableRoomCount: rca.AvailableRoomCount,
      capacity: (cat.NormalBedCount ?? 0) + (cat.ExtraBedCount ?? 0),
      rates: payableRates,
      fromGross: payableRates[0]?.totalGross ?? null,
      property: cat.Property ?? null,
      merchandising: merchandisingResolution?.merchandising ?? null,
      merchandisingSource: merchandisingResolution?.source ?? null,
    });
  }

  rooms.sort((a, b) => (a.fromGross ?? Infinity) - (b.fromGross ?? Infinity));
  return rooms;
}

export function shapeProducts(hotel: HotelConfig | null): ShapedProduct[] {
  if (!hotel?.Products) return [];
  const currency = hotel.DefaultCurrencyCode || "USD";
  return hotel.Products.filter(
    (p: Product) =>
      !p.AlwaysIncluded &&
      !isSystemFeeProductId(p.Id) &&
      typeof p.Prices?.[currency] === "number" &&
      (p.Prices[currency] ?? 0) > 0,
  )
    .map((p) => ({
      id: p.Id,
      knownAddOn: knownAddOnKey(p.Id),
      name: loc(p.Name, "Extra").trim(),
      description: loc(p.Description ?? null, ""),
      price: p.Prices[currency] as number,
      currency,
      chargingMode: p.ChargingMode ?? "",
      imageId: p.ImageId,
      property: p.Property ?? null,
    }))
    .sort((a, b) => a.price - b.price);
}
