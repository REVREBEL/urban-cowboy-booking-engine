export type Localized = Record<string, string>;

export interface MewsTaxValue {
  TaxRateCode?: string | null;
  Value: number;
}

export interface MewsBreakdownItem {
  TaxRateCode?: string | null;
  NetValue?: number | null;
  TaxValue?: number | null;
}

export interface MewsAmount {
  Currency?: string;
  GrossValue: number | null;
  NetValue: number | null;
  TaxValues?: MewsTaxValue[];
  Breakdown?: { Items?: MewsBreakdownItem[] };
}

export type MultiCurrencyAmount = Record<string, MewsAmount | undefined>;

export interface RoomCategory {
  Id: string;
  Name: Localized;
  Description: Localized | null;
  ImageIds: string[];
  NormalBedCount: number;
  ExtraBedCount: number;
  SpaceType: string;
  Property?: string | null;
}

export interface Product {
  Id: string;
  Name: Localized;
  Description: Localized | null;
  CategoryId: string | null;
  ImageId: string | null;
  IncludedByDefault?: boolean;
  AlwaysIncluded: boolean;
  Prices: Record<string, number | null>;
  ChargingMode?: string;
  Property?: string | null;
}

export interface PaymentGateway {
  PaymentGatewayType: string;
  PublicKey?: string;
  SupportedCreditCardTypes?: string[];
}

export interface HotelConfig {
  ImageBaseUrl: string;
  Id: string;
  Name: Localized;
  Description: Localized | null;
  DefaultCurrencyCode: string;
  RoomCategories: RoomCategory[];
  Products: Product[];
  PaymentGateway: PaymentGateway | null;
  TermsAndConditionsUrl?: string | null;
  Properties?: { key: string; label: string }[];
}

export interface RateGroup {
  Id: string;
  SettlementType: "Automatic" | "Manual" | string;
  SettlementAction: "ChargeCreditCard" | "CreatePreauthorization" | string;
  SettlementTrigger?: "Confirmation" | "Start" | "End" | "StartDate" | "EndDate" | string;
  SettlementOffset?: string | null;
  SettlementValue?: number | null;
  SettlementFlatValue?: number | null;
  SettlementCurrencyCode?: string | null;
  SettlementMaximumTimeUnits?: number | null;
}

export interface Rate {
  Id: string;
  Name: Localized;
  Description?: Localized | null;
  RateGroupId: string;
  IsPrivate: boolean;
  Ordering?: number;
}

export interface PriceBlock {
  TotalAmount?: MultiCurrencyAmount;
  AverageAmountPerTimeUnit?: MultiCurrencyAmount;
  AverageAmountPerNight?: MultiCurrencyAmount;
}

export interface RatePricing {
  RateId: string;
  Price: PriceBlock;
  MaxPrice?: PriceBlock | null;
}

export interface RoomOccupancyAvailability {
  Pricing: RatePricing[];
  AdultCount: number;
  ChildCount: number;
  OccupancyData: { AgeCategoryId: string; PersonCount: number }[];
}

export interface RoomCategoryAvailability {
  RoomCategoryId: string;
  AvailableRoomCount: number;
  RoomOccupancyAvailabilities: RoomOccupancyAvailability[];
}

export interface AvailabilityRequest {
  startUtc: string;
  endUtc: string;
  adults?: number;
  children?: number;
  infants?: number;
  properties?: string[];
  voucherCode?: string;
  languageCode?: string;
  currencyCode?: string;
}

export interface AvailabilityResponse {
  RateGroups: RateGroup[];
  Rates: Rate[];
  RoomCategoryAvailabilities: RoomCategoryAvailability[];
  ViolatedRestrictions?: unknown[];
}

export interface ShapedRate {
  rateId: string;
  rateGroupId: string;
  knownRateGroup: string | null;
  name: string;
  description: string;
  isPrivate: boolean;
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
  settlement: {
    type: string;
    action: string;
    isAutomatic: boolean;
    trigger: string | null;
    offset: string | null;
    value: number | null;
    flatValue: number | null;
    currencyCode: string | null;
    maximumTimeUnits: number | null;
  };
}

export interface ShapedRoomRef {
  roomTypeId: string;
  name: string;
  property?: string | null;
}

export interface ShapedRoom {
  roomTypeId: string;
  categoryId: string;
  name: string;
  description: string;
  cmsShortDescription?: string | null;
  cmsLongDescription?: string | null;
  imageIds: string[];
  normalBedCount: number;
  extraBedCount: number;
  roomClass: string;
  spaceType: string;
  availableRoomCount: number;
  capacity: number;
  rates: ShapedRate[];
  fromGross: number | null;
  property?: string | null;
  merchandising: import("./merchandising").RoomMerchandising | null;
  merchandisingSource: import("./merchandising").MerchandisingBindingSource | null;
}

export interface ShapedProduct {
  id: string;
  knownAddOn: string | null;
  name: string;
  description: string;
  price: number;
  currency: string;
  chargingMode: string;
  imageId: string | null;
  property: string | null;
}

export interface SearchCriteria {
  property: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  guests: number;
  children?: number;
  accessible?: boolean;
  rooms: number;
  promoCode?: string;
}

export interface RoomType {
  id: string;
  buildingId: string;
  buildingName: string;
  name: string;
  eyebrow: string;
  tagline: string;
  description: string;
  longDescription: string;
  basePrice: number;
  squareFeet: number;
  bedType: string;
  maxGuests: number;
  isDogFriendly: boolean;
  ageRestricted21: boolean;
  soakType: "clawfoot-window" | "copper-tub-fireplace" | "outdoor-cedar-tub" | "copper-den" | "soaking-porch";
  soakHighlight: string;
  images: string[];
  features: string[];
  tags: string[];
}
