import type { ShapedProduct } from "./mews";

export interface AddOnCmsItem {
  id: string;
  name: string;
  itemName: string | null;
  shortDescription: string | null;
  longDescription: string | null;
  mewsProductId: string | null;
  imageUrl: string | null;
  sortOrder?: number | null;
  quantityCap?: number | null;
  enableQuantity?: boolean | null;
  locationIds?: string[];
}

export interface MerchandisedAddOn extends ShapedProduct {
  /** Unique presentation identity. Different CMS cards may share one Mews product. */
  displayId: string;
  cmsItemId: string | null;
  imageUrl: string | null;
  contentSource: "d1" | "mews";
  sortOrder?: number | null;
  quantityCap?: number | null;
  enableQuantity?: boolean | null;
  locationIds?: string[];
}

export type AddonDeliveryType = "waiting-in-room" | "scheduled-day" | "gift-surprise";

export interface AddonSchedulePreference {
  deliveryType?: AddonDeliveryType;
  selectedDate?: string;
  selectedDateIso?: string;
  selectedTime?: string;
  customTime?: string;
  isGift?: boolean;
  giftRecipient?: string;
  includeCard?: boolean;
  cardMessage?: string;
  itemCustomization?: string;
  dietaryNote?: string;
  /** COW-158 request-only quantity, 1..cap per room per stay. */
  requestedUnits?: number;
  requestedUnitsCap?: number;
}

export interface AddonStayCriteria {
  checkIn: string;
  checkOut: string;
  nights: number;
}

export interface ProductPresentation {
  name: string;
  description: string;
}
