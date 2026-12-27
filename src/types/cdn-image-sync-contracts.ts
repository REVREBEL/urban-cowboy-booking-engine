/**
 * COW-212 — Sync CDN Images contract.
 *
 * Shared between the Worker inventory/reconciliation handler and the Admin
 * Portal Data Sync console. The provider is always resolved server-side from
 * the authenticated tenant's `images.storage_provider` setting; a caller may
 * never choose or override the provider.
 */
import { z } from "zod";

export const CDN_IMAGE_SYNC_PROVIDERS = ["squarespace", "cloudinary", "r2"] as const;
export type CdnImageSyncProvider = (typeof CDN_IMAGE_SYNC_PROVIDERS)[number];

export const cdnImageSyncRequestSchema = z.strictObject({
  locationId: z.string().trim().min(1).max(120).nullable().optional(),
  /** Optional assertion that the caller expects this configured provider. */
  expectedProvider: z.enum(CDN_IMAGE_SYNC_PROVIDERS).optional(),
});
export type CdnImageSyncRequest = z.infer<typeof cdnImageSyncRequestSchema>;

export const cdnImageSyncStatusSchema = z.enum([
  "added",
  "updated",
  "unchanged",
  "missing",
  "failed",
]);
export type CdnImageSyncStatus = z.infer<typeof cdnImageSyncStatusSchema>;

export interface CdnImageSyncItem {
  providerId: string;
  mediaAssetId: string | null;
  filename: string | null;
  url: string | null;
  status: CdnImageSyncStatus;
  error?: string;
  message?: string;
}

export interface CdnImageSyncCounts {
  totalProviderImages: number;
  added: number;
  updated: number;
  unchanged: number;
  missing: number;
  failed: number;
}

export interface CdnImageSyncResponse {
  ok: boolean;
  provider: CdnImageSyncProvider;
  locationId: string | null;
  storageProviderSetting: string;
  syncedAt: string;
  auditId: string | null;
  auditError?: string;
  counts: CdnImageSyncCounts;
  items: {
    added: CdnImageSyncItem[];
    updated: CdnImageSyncItem[];
    unchanged: CdnImageSyncItem[];
    missing: CdnImageSyncItem[];
    failed: CdnImageSyncItem[];
  };
}
