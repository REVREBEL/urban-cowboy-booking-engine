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
  /**
   * COW-158 request-only quantity, 1..cap per room per stay. Mews still books
   * and prices one unit; extra units are an operations request billed by the
   * front desk.
   */
  requestedUnits?: number;
  /** Ceiling in force when requestedUnits was saved, revalidated at cart build. */
  requestedUnitsCap?: number;
}

export interface AddonStayCriteria {
  checkIn: string;
  checkOut: string;
  nights: number;
}
