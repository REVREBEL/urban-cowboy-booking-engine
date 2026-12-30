export type Localized = Record<string, string>;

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

export interface ShapedRoomRef {
  roomTypeId: string;
  name: string;
  property?: string | null;
}
