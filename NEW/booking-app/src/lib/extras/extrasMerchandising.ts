export interface ExtraQuantityPolicy {
  /** Whether the guest may request more than one unit. */
  enabled: boolean;
  /** Request ceiling for one Mews product, per room per stay. Always >= 1. */
  cap: number;
}

export function normalizeExtraQuantity(extra: {
  enableQuantity?: boolean | null;
  quantityCap?: number | null;
}): ExtraQuantityPolicy {
  const cap = extra.quantityCap == null ? 0 : Math.trunc(extra.quantityCap);
  const enabled = extra.enableQuantity === true && cap > 1;
  return { enabled, cap: enabled ? cap : 1 };
}

export function clampRequestedUnits(
  policy: ExtraQuantityPolicy,
  requested: number | string | null | undefined,
): number {
  const numeric =
    typeof requested === "string" ? (requested.trim() ? Number(requested) : null) : requested;
  const value = numeric == null || !Number.isFinite(numeric) ? 1 : Math.trunc(numeric);
  return Math.min(Math.max(value, 1), Math.max(policy.cap, 1));
}
