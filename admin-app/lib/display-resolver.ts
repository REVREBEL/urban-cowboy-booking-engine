/**
 * Display Resolver & Audit Inventory
 *
 * Implements architectural decision D07 from docs/admin-blueprint/v2.9/schema-decisions.md:
 * "Buildings/rooms resolve names from canonical same-tenant records; missing
 *  location/amenity/bed/Mews category labels explicitly flagged as Name unavailable,
 *  with raw key in metadata, not a made-up name. Require complete valid lookups for
 *  new writes/publication; legacy unresolved rows remain viewable for reconciliation."
 *
 * Enforces that raw database/API IDs are NEVER used as primary display labels.
 * If a reference cannot be resolved against authoritative, tenant-scoped records,
 * the primary text is strictly "Name unavailable" and the raw key is retained in secondary metadata/tooltips.
 * Does NOT use synthetic fallback dictionaries for tenant data.
 */

export const NAME_UNAVAILABLE_LABEL = "Name unavailable";

export type ReferenceDomain =
  | "locations"
  | "rooms"
  | "room_types"
  | "amenities_features"
  | "ref_amenity_feature_categories"
  | "ref_amenity_feature_types"
  | "ref_bed_types"
  | "ref_bed_configurations"
  | "ref_colors"
  | "ref_fonts"
  | "ref_font_pairs"
  | "ref_themes"
  | "ref_outlet_types"
  | "ref_room_classes"
  | "ref_review_sources"
  | "rates"
  | "products"
  | "policies"
  | (string & {});

export interface ReferenceEntry {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly tenantId?: string;
  readonly metadata?: Record<string, unknown>;
}

export interface ResolvedDisplayItem {
  /**
   * Primary display text. Always human-readable or "Name unavailable".
   * NEVER a raw ID!
   */
  readonly label: string;
  /**
   * Whether this item was missing or could not be resolved against authoritative reference records.
   */
  readonly isUnavailable: boolean;
  /**
   * The underlying raw ID/key, retained internally and for secondary metadata.
   */
  readonly rawId?: string;
  /**
   * The reference domain queried.
   */
  readonly domain: string;
  /**
   * Optional human-readable description if available from reference registry.
   */
  readonly description?: string;
  /**
   * Secondary metadata, such as color hex, bed count, category, etc.
   */
  readonly metadata?: Record<string, unknown>;
}

/**
 * Authoritative Scoped Reference Store.
 * Enforces tenant isolation: records are partitioned by domain and tenant.
 */
export interface ScopedReferenceStore {
  readonly tenantId?: string;
  readonly records: Record<string, Record<string, ReferenceEntry>>;
}

/**
 * Creates a scoped reference store from authoritative tenant records.
 * If tenantId is provided, records belonging to other tenants are strictly excluded.
 */
export function createScopedReferenceStore(
  tenantId?: string,
  initialRecords?: Array<{
    domain?: string;
    id: string;
    name: string;
    description?: string;
    tenantId?: string;
    tenant_id?: string;
    metadata?: Record<string, unknown>;
  }>,
): ScopedReferenceStore {
  const store: ScopedReferenceStore = {
    tenantId,
    records: {},
  };

  if (initialRecords) {
    for (const rec of initialRecords) {
      const recTenant = rec.tenantId ?? rec.tenant_id;
      // Cross-tenant & unverified protection: if store is scoped to a tenant,
      // require verified tenant ownership (or explicit global reference).
      if (tenantId) {
        if (!recTenant || (recTenant !== tenantId && recTenant !== "global")) {
          continue;
        }
      }
      const dom = rec.domain ?? "general";
      if (!store.records[dom]) {
        store.records[dom] = {};
      }
      store.records[dom][rec.id] = {
        id: rec.id,
        name: rec.name,
        description: rec.description,
        tenantId: recTenant ?? tenantId,
        metadata: rec.metadata,
      };
    }
  }

  return store;
}

export interface DisplayResolverOptions {
  /**
   * Authoritative scoped reference store for the active tenant.
   */
  readonly store?: ScopedReferenceStore;
  /**
   * Explicit local dictionary override for targeted components.
   */
  readonly customDictionary?: Record<string, string | ReferenceEntry>;
  /**
   * Tenant ID to verify against if not already in store.
   */
  readonly tenantId?: string;
}

/**
 * Resolves a raw foreign reference key into a human-readable display item.
 *
 * Implements architectural decision D07:
 * - If reference exists in authoritative same-tenant store or custom dictionary, returns its verified name.
 * - If reference is missing or from another tenant, STRICTLY returns "Name unavailable".
 * - NEVER uses synthetic or unverified fallback dictionaries for tenant data.
 * - NEVER leaks raw ID as the primary label.
 */
export function resolveDisplayLabel(
  rawId: unknown,
  domain: ReferenceDomain | string = "general",
  options: DisplayResolverOptions = {},
): ResolvedDisplayItem {
  // Empty, null, or non-string reference
  if (rawId === null || rawId === undefined || rawId === "") {
    return {
      label: NAME_UNAVAILABLE_LABEL,
      isUnavailable: true,
      rawId: undefined,
      domain: String(domain),
      metadata: { reason: "empty_reference" },
    };
  }

  const idStr = String(rawId).trim();
  if (!idStr) {
    return {
      label: NAME_UNAVAILABLE_LABEL,
      isUnavailable: true,
      rawId: idStr,
      domain: String(domain),
      metadata: { rawId: idStr, reason: "empty_reference" },
    };
  }

  const requiredTenant = options.tenantId ?? options.store?.tenantId;

  // 1. Check explicit local dictionary override
  if (options.customDictionary && idStr in options.customDictionary) {
    const entry = options.customDictionary[idStr];
    if (requiredTenant) {
      // Per D07: custom dictionaries cannot bypass tenant verification.
      // String entries lack tenant evidence. Object entries must have verified tenantId or "global".
      if (typeof entry === "string") {
        return {
          label: NAME_UNAVAILABLE_LABEL,
          isUnavailable: true,
          rawId: idStr,
          domain: String(domain),
          metadata: { rawId: idStr, reason: "custom_dictionary_missing_tenant_evidence" },
        };
      }
      if (
        typeof entry === "object" &&
        entry &&
        entry.name &&
        entry.name.trim().length > 0
      ) {
        if (!entry.tenantId || (entry.tenantId !== requiredTenant && entry.tenantId !== "global")) {
          return {
            label: NAME_UNAVAILABLE_LABEL,
            isUnavailable: true,
            rawId: idStr,
            domain: String(domain),
            metadata: { rawId: idStr, reason: "tenant_scope_mismatch" },
          };
        }
        return {
          label: entry.name.trim(),
          isUnavailable: false,
          rawId: idStr,
          domain: String(domain),
          description: entry.description,
          metadata: { ...entry.metadata, rawId: idStr, tenantId: entry.tenantId },
        };
      }
    } else {
      if (typeof entry === "string" && entry.trim().length > 0) {
        return {
          label: entry.trim(),
          isUnavailable: false,
          rawId: idStr,
          domain: String(domain),
          metadata: { rawId: idStr },
        };
      }
      if (typeof entry === "object" && entry && entry.name && entry.name.trim().length > 0) {
        return {
          label: entry.name.trim(),
          isUnavailable: false,
          rawId: idStr,
          domain: String(domain),
          description: entry.description,
          metadata: { ...entry.metadata, rawId: idStr },
        };
      }
    }
  }

  // 2. Check authoritative scoped reference store
  if (options.store?.records[domain]) {
    // If caller specified a tenantId and store has a different tenantId, reject cross-tenant store
    if (options.tenantId && options.store.tenantId && options.store.tenantId !== options.tenantId) {
      return {
        label: NAME_UNAVAILABLE_LABEL,
        isUnavailable: true,
        rawId: idStr,
        domain: String(domain),
        metadata: { rawId: idStr, reason: "tenant_scope_mismatch" },
      };
    }

    const entry = options.store.records[domain][idStr];
    if (entry && entry.name && entry.name.trim().length > 0) {
      if (!requiredTenant || entry.tenantId === "global" || (entry.tenantId && entry.tenantId === requiredTenant)) {
        return {
          label: entry.name.trim(),
          isUnavailable: false,
          rawId: idStr,
          domain: String(domain),
          description: entry.description,
          metadata: { ...entry.metadata, rawId: idStr, tenantId: entry.tenantId },
        };
      }
    }
  }

  // 3. STRICT D07: If reference cannot be verified against authoritative tenant records,
  // it is strictly "Name unavailable". Raw key is preserved ONLY in metadata.
  return {
    label: NAME_UNAVAILABLE_LABEL,
    isUnavailable: true,
    rawId: idStr,
    domain: String(domain),
    description: undefined,
    metadata: {
      rawId: idStr,
      domain: String(domain),
      unresolved: true,
    },
  };
}

/**
 * Checks whether an item is valid for a new write/publication.
 * Legacy unresolved rows remain viewable, but cannot be selected for new writes.
 */
export function isReferenceSelectableForNewWrite(item: ResolvedDisplayItem): boolean {
  return !item.isUnavailable;
}

/**
 * Formats secondary metadata string, showing the raw key for unresolvable references
 * or domain-specific attributes.
 */
export function formatSecondaryMetadata(item: ResolvedDisplayItem): string {
  if (item.isUnavailable) {
    return item.rawId ? `Raw ID: ${item.rawId}` : "Reference missing";
  }
  if (item.metadata?.hex) {
    return String(item.metadata.hex);
  }
  return item.rawId ? `ID: ${item.rawId}` : "";
}

/**
 * Curried resolver helper for a specific domain and authoritative store.
 */
export function createDisplayResolver(
  domain: ReferenceDomain | string,
  options: DisplayResolverOptions = {},
) {
  return (rawId: unknown): ResolvedDisplayItem =>
    resolveDisplayLabel(rawId, domain, options);
}

export interface UnresolvedReferenceItem {
  readonly recordId: string;
  readonly fieldName: string;
  readonly foreignKey: string;
  readonly domain: string;
}

export interface ReferenceAuditSummary {
  readonly totalReferences: number;
  readonly resolvedCount: number;
  readonly unresolvedCount: number;
  readonly resolutionRate: number; // 0 to 100 percentage
  readonly unresolvedItems: readonly UnresolvedReferenceItem[];
  readonly lookupUnavailableDomains: readonly string[];
  readonly lookupUnavailableCount: number;
}

function snakeToCamelCase(str: string): string {
  return str.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

/**
 * Audits a collection of records for unresolvable foreign references.
 *
 * Implements architectural decision D07:
 * "Missing location/amenity/bed/Mews category labels explicitly flagged as Name unavailable,
 *  with raw key in metadata, not a made-up name. Require complete valid lookups for
 *  new writes/publication; legacy unresolved rows remain viewable for reconciliation."
 */
export function auditUnresolvedReferences<T extends Record<string, unknown>>(
  records: readonly T[],
  referenceFields: readonly {
    readonly fieldName: keyof T & string;
    readonly domain: ReferenceDomain | string;
  }[],
  options: DisplayResolverOptions = {},
): ReferenceAuditSummary {
  let totalReferences = 0;
  let resolvedCount = 0;
  let lookupUnavailableCount = 0;
  const unresolvedItems: UnresolvedReferenceItem[] = [];
  const lookupUnavailableDomainSet = new Set<string>();

  for (const record of records) {
    const recordId = String(record.id ?? record.uuid ?? "unknown_record");

    for (const ref of referenceFields) {
      const rawKey = ref.fieldName;
      const camelKey = snakeToCamelCase(rawKey);
      const rawValue = record[rawKey] ?? record[camelKey];
      if (rawValue === undefined || rawValue === null || rawValue === "") {
        continue;
      }

      totalReferences++;
      const domainName = String(ref.domain);

      // Check if lookup data exists for this domain in store or customDictionary
      const hasDomainLookup = Boolean(
        (options.store?.records[domainName] && Object.keys(options.store.records[domainName]).length > 0) ||
        (options.customDictionary && Object.keys(options.customDictionary).length > 0)
      );

      if (!hasDomainLookup) {
        lookupUnavailableDomainSet.add(domainName);
        lookupUnavailableCount++;
        continue;
      }

      const resolved = resolveDisplayLabel(rawValue, ref.domain, options);

      if (resolved.isUnavailable) {
        unresolvedItems.push({
          recordId,
          fieldName: ref.fieldName,
          foreignKey: String(rawValue),
          domain: ref.domain,
        });
      } else {
        resolvedCount++;
      }
    }
  }

  const unresolvedCount = unresolvedItems.length;
  const verifiedReferences = resolvedCount + unresolvedCount;
  const resolutionRate =
    verifiedReferences === 0
      ? 100
      : Math.round((resolvedCount / verifiedReferences) * 1000) / 10;

  return {
    totalReferences,
    resolvedCount,
    unresolvedCount,
    resolutionRate,
    unresolvedItems,
    lookupUnavailableDomains: Array.from(lookupUnavailableDomainSet),
    lookupUnavailableCount,
  };
}

/**
 * Formats the audit summary into a human-readable report.
 */
export function formatAuditInventorySummary(audit: ReferenceAuditSummary): string {
  if (audit.totalReferences === 0) {
    return "No reference foreign keys present in collection.";
  }

  if (audit.lookupUnavailableDomains.length > 0) {
    const domains = audit.lookupUnavailableDomains.join(", ");
    return `Lookup data unavailable for ${domains}; ${audit.unresolvedCount} missing references verified.`;
  }

  const status =
    audit.unresolvedCount === 0
      ? "All references resolved (100% integrity)"
      : `${audit.unresolvedCount} of ${audit.totalReferences} references unresolvable (${audit.resolutionRate}% resolution)`;

  return status;
}
