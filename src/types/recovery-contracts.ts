/**
 * Zod contracts for Messaging and Booking Recovery (COW-164).
 * Covers purpose-specific consent, encrypted contacts, recovery campaigns,
 * booking carts, rooms, extras, hashed recovery tokens, encrypted reservation links,
 * saved room matches, and idempotent email deliveries.
 */
import { z } from "zod";

export const CONSENT_PURPOSES = [
  "saved_match_email",
  "booking_recovery",
  "marketing",
  "analytics",
] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

export const CAMPAIGN_PURPOSES = [
  "saved_match_email",
  "booking_recovery",
  "marketing",
] as const;
export type CampaignPurpose = (typeof CAMPAIGN_PURPOSES)[number];

export const CONSENT_DECISIONS = ["granted", "withdrawn", "denied"] as const;
export type ConsentDecision = (typeof CONSENT_DECISIONS)[number];

export const CAMPAIGN_STATUSES = ["draft", "active", "paused", "archived"] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const CART_STATUSES = [
  "open",
  "abandoned",
  "recovered",
  "completed",
  "expired",
] as const;
export type CartStatus = (typeof CART_STATUSES)[number];

export const DELIVERY_STATUSES = [
  "queued",
  "simulated",
  "sent",
  "failed",
  "cancelled",
] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const SAVED_MATCH_PARTY_TYPES = [
  "partner",
  "friends",
  "family",
  "solo",
] as const;
export type SavedMatchPartyType = (typeof SAVED_MATCH_PARTY_TYPES)[number];

const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Must be YYYY-MM-DD");

const isoDateTime = z
  .string()
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), "Must be a valid ISO timestamp");

export const recoveryCampaignPayloadSchema = z.object({
  id: z.string().trim().min(1).max(200).optional(),
  templateKey: z.string().trim().min(1).max(200),
  purpose: z.enum(CAMPAIGN_PURPOSES).default("booking_recovery"),
  status: z.enum(CAMPAIGN_STATUSES).default("draft"),
});
export type RecoveryCampaignPayload = z.infer<typeof recoveryCampaignPayloadSchema>;

export const guestContactCaptureSchema = z.object({
  contactId: z.string().trim().min(1).max(200).optional(),
  sessionId: z.string().trim().min(1).max(200),
  locationId: z.string().trim().min(1).max(200),
  anonymousId: z.string().trim().min(1).max(200).default("anon"),
  email: z.string().trim().email().max(320),
  source: z.string().trim().min(1).max(200).default("checkout"),
  verifiedAt: isoDateTime.nullable().optional(),
  expiresAt: isoDateTime.optional(),
  consent: z
    .object({
      purpose: z.enum(CONSENT_PURPOSES),
      decision: z.enum(CONSENT_DECISIONS),
      noticeVersion: z.string().trim().min(1).max(100),
      source: z.string().trim().min(1).max(200).optional(),
      occurredAt: isoDateTime.optional(),
      expiresAt: isoDateTime.nullable().optional(),
    })
    .optional(),
});
export type GuestContactCapturePayload = z.infer<typeof guestContactCaptureSchema>;

export const guestConsentEventSchema = z.object({
  id: z.string().trim().min(1).max(200).optional(),
  contactId: z.string().trim().min(1).max(200),
  sessionId: z.string().trim().min(1).max(200).nullable().optional(),
  purpose: z.enum(CONSENT_PURPOSES),
  decision: z.enum(CONSENT_DECISIONS),
  noticeVersion: z.string().trim().min(1).max(100),
  source: z.string().trim().min(1).max(200),
  occurredAt: isoDateTime.optional(),
  expiresAt: isoDateTime.nullable().optional(),
});
export type GuestConsentEventPayload = z.infer<typeof guestConsentEventSchema>;

export const guestSelfConsentPayloadSchema = z.object({
  sessionId: z.string().trim().min(1).max(200).optional(),
  sessionToken: z.string().trim().min(16).max(512).optional(),
  recoveryToken: z.string().trim().min(16).max(512).optional(),
  purpose: z.enum(CONSENT_PURPOSES),
  decision: z.enum(CONSENT_DECISIONS),
  noticeVersion: z.string().trim().min(1).max(100).default("v1"),
  source: z.string().trim().min(1).max(200).default("guest_portal"),
  expiresAt: isoDateTime.nullable().optional(),
});
export type GuestSelfConsentPayload = z.infer<typeof guestSelfConsentPayloadSchema>;

export const guestSavedMatchPayloadSchema = z
  .object({
    id: z.string().trim().min(1).max(200).optional(),
    sessionId: z.string().trim().min(1).max(200),
    locationId: z.string().trim().min(1).max(200),
    anonymousId: z.string().trim().min(1).max(200).default("anon"),
    email: z.string().trim().email().max(320),
    roomCategoryId: z.string().trim().min(1).max(200),
    checkIn: isoDate,
    checkOut: isoDate,
    adults: z.number().int().min(1).max(20).default(2),
    children: z.number().int().min(0).max(20).default(0),
    partyType: z.enum(SAVED_MATCH_PARTY_TYPES).default("partner"),
    dog: z.boolean().default(false),
    algorithmVersion: z.string().trim().max(100).nullable().optional(),
    expiresAt: isoDateTime.optional(),
    consent: z
      .object({
        decision: z.enum(CONSENT_DECISIONS).default("granted"),
        noticeVersion: z.string().trim().min(1).max(100).default("v1"),
        source: z.string().trim().min(1).max(200).default("room_match_save"),
        expiresAt: isoDateTime.nullable().optional(),
      })
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.checkOut <= data.checkIn) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["checkOut"],
        message: "checkOut must be after checkIn",
      });
    }
  });
export type GuestSavedMatchPayload = z.infer<typeof guestSavedMatchPayloadSchema>;

export const bookingCartRoomSchema = z.object({
  position: z.number().int().min(1),
  mewsRoomCategoryId: z.string().trim().min(1).max(200),
  mewsRateId: z.string().trim().min(1).max(200).nullable().optional(),
  adults: z.number().int().min(1).max(20),
  children: z.number().int().min(0).max(20).default(0),
});
export type BookingCartRoomInput = z.infer<typeof bookingCartRoomSchema>;

export const bookingCartExtraSchema = z.object({
  mewsProductId: z.string().trim().min(1).max(200),
  quantity: z.number().int().min(1).max(100),
});
export type BookingCartExtraInput = z.infer<typeof bookingCartExtraSchema>;

export const bookingCartPayloadSchema = z
  .object({
    id: z.string().trim().min(1).max(200).optional(),
    locationId: z.string().trim().min(1).max(200),
    sessionId: z.string().trim().min(1).max(200),
    status: z.enum(CART_STATUSES).default("open"),
    lastStep: z.string().trim().max(200).nullable().optional(),
    checkIn: isoDate.nullable().optional(),
    checkOut: isoDate.nullable().optional(),
    adults: z.number().int().min(1).max(20).nullable().optional(),
    children: z.number().int().min(0).max(20).nullable().optional(),
    locale: z.string().trim().max(50).nullable().optional(),
    utmSource: z.string().trim().max(200).nullable().optional(),
    utmMedium: z.string().trim().max(200).nullable().optional(),
    utmCampaign: z.string().trim().max(200).nullable().optional(),
    utmTerm: z.string().trim().max(200).nullable().optional(),
    utmContent: z.string().trim().max(200).nullable().optional(),
    gclid: z.string().trim().max(200).nullable().optional(),
    fbclid: z.string().trim().max(200).nullable().optional(),
    lastSeenAt: isoDateTime.optional(),
    expiresAt: isoDateTime.optional(),
    rooms: z.array(bookingCartRoomSchema).max(20).optional(),
    extras: z.array(bookingCartExtraSchema).max(50).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.checkIn && data.checkOut && data.checkOut <= data.checkIn) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["checkOut"],
        message: "checkOut must be after checkIn",
      });
    }
  });
export type BookingCartPayload = z.infer<typeof bookingCartPayloadSchema>;

export const issueRecoveryTokenSchema = z.object({
  expiresAt: isoDateTime.optional(),
  revokeExisting: z.boolean().default(false),
});

export const saveReservationLinkSchema = z.object({
  reservationGroupId: z.string().trim().min(1).max(300),
  keyVersion: z.string().trim().min(1).max(100).optional(),
  expiresAt: isoDateTime.optional(),
});

export const queueDeliveryPayloadSchema = z
  .object({
    id: z.string().trim().min(1).max(200).optional(),
    contactId: z.string().trim().min(1).max(200),
    campaignId: z.string().trim().min(1).max(200),
    cartId: z.string().trim().min(1).max(200).nullable().optional(),
    matchId: z.string().trim().min(1).max(200).nullable().optional(),
    idempotencyKey: z.string().trim().min(1).max(200),
    scheduledAt: isoDateTime.optional(),
    expiresAt: isoDateTime.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.cartId && data.matchId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["matchId"],
        message: "A delivery may reference at most one of cartId or matchId",
      });
    }
  });
export type QueueDeliveryPayload = z.infer<typeof queueDeliveryPayloadSchema>;

export const redeemRecoveryTokenSchema = z
  .object({
    token: z.string().trim().min(16).max(512),
  })
  .strict();
export type RedeemRecoveryTokenPayload = z.infer<typeof redeemRecoveryTokenSchema>;
