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
 * If a reference cannot be resolved, primary text is explicitly "Name unavailable"
 * and the raw key is retained in secondary metadata/tooltips.
 */

export const NAME_UNAVAILABLE_LABEL = "Name unavailable";

export type ReferenceDomain =
  | "locations"
  | "rooms"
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
  readonly metadata?: Record<string, unknown>;
}

export interface ResolvedDisplayItem {
  /**
   * Primary display text. Always human-readable or "Name unavailable".
   * NEVER a raw ID!
   */
  readonly label: string;
  /**
   * Whether this item was missing or could not be resolved against reference records.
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
 * Standard seed reference dictionaries derived from v2.9 blueprint and M4/D07 definitions.
 * Can be augmented or overridden per-tenant at runtime.
 */
export const CANONICAL_REFERENCE_SEEDS: Record<string, Record<string, ReferenceEntry>> = {
  locations: {
    nashville: { id: "nashville", name: "Urban Cowboy Nashville", description: "East Nashville boutique hotel and parlor bar" },
    catskills: { id: "catskills", name: "The Urban Cowboy Lodge (Catskills)", description: "Big Indian, NY wilderness retreat" },
    brooklyn: { id: "brooklyn", name: "Urban Cowboy Brooklyn", description: "Williamsburg, Brooklyn heritage townhome" },
    denver: { id: "denver", name: "Urban Cowboy Denver", description: "Historic George Schleier Mansion" },
  },
  ref_amenity_feature_categories: {
    rooms: { id: "rooms", name: "In-Room Comforts", description: "Private room amenities, clawfoot tubs, and bedding" },
    property: { id: "property", name: "Property Amenities", description: "Grounds, lounges, saunas, and guest spaces" },
    outlet: { id: "outlet", name: "Food & Beverage", description: "Parlor Bar, Public House, and dining offerings" },
    location: { id: "location", name: "Neighborhood & Surroundings", description: "Local surroundings, nature trails, and attractions" },
    other: { id: "other", name: "General Services", description: "Concierge, parking, and miscellaneous amenities" },
    wellness: { id: "wellness", name: "Spa & Wellness", description: "Banya, cedar soaking tubs, and massage" },
    dining: { id: "dining", name: "Dining & Libations", description: "Artisan cocktails and wood-fired dining" },
  },
  ref_amenity_feature_types: {
    standard: { id: "standard", name: "Standard Amenity" },
    signature: { id: "signature", name: "Signature Feature" },
    premium: { id: "premium", name: "Premium Feature" },
    seasonal: { id: "seasonal", name: "Seasonal Offering" },
  },
  ref_bed_types: {
    king: { id: "king", name: "King Bed" },
    queen: { id: "queen", name: "Queen Bed" },
    full: { id: "full", name: "Full Bed" },
    twin: { id: "twin", name: "Twin Bed" },
    bunk: { id: "bunk", name: "Bunk Beds" },
    sofa_bed: { id: "sofa_bed", name: "Sofa Sleeper" },
  },
  ref_bed_configurations: {
    "1_king": { id: "1_king", name: "1 King Bed" },
    "1_queen": { id: "1_queen", name: "1 Queen Bed" },
    "2_queen": { id: "2_queen", name: "2 Queen Beds" },
    "1_king_1_sofa": { id: "1_king_1_sofa", name: "1 King Bed + 1 Sofa Sleeper" },
    "bunk_room": { id: "bunk_room", name: "Custom Built-in Bunk Beds" },
  },
  ref_colors: {
    sage: { id: "sage", name: "Sagebrush Green", metadata: { hex: "#8A9A86" } },
    rust: { id: "rust", name: "Cowboy Rust", metadata: { hex: "#B7410E" } },
    charcoal: { id: "charcoal", name: "Smoked Charcoal", metadata: { hex: "#2B2B2B" } },
    cream: { id: "cream", name: "Linen Cream", metadata: { hex: "#FDFBF7" } },
    brass: { id: "brass", name: "Aged Brass", metadata: { hex: "#C5A059" } },
    forest: { id: "forest", name: "Catskills Forest", metadata: { hex: "#1C3322" } },
    navy: { id: "navy", name: "Midnight Navy", metadata: { hex: "#1B263B" } },
    ochre: { id: "ochre", name: "Warm Ochre", metadata: { hex: "#CC7722" } },
  },
  ref_fonts: {
    vintage_serif: { id: "vintage_serif", name: "Vintage Serif", description: "High-contrast editorial serif" },
    editorial_sans: { id: "editorial_sans", name: "Editorial Sans", description: "Refined geometric grotesque" },
    display_heavy: { id: "display_heavy", name: "Billboard Display", description: "Bold western-grotesque display font" },
    mono_accent: { id: "mono_accent", name: "Typewriter Mono", description: "Technical monospace typography" },
  },
  ref_font_pairs: {
    editorial_classic: { id: "editorial_classic", name: "Editorial Classic (Serif + Sans)" },
    modern_rustic: { id: "modern_rustic", name: "Modern Rustic (Sans + Serif)" },
    billboard_display: { id: "billboard_display", name: "Billboard Bold (Display + Sans)" },
  },
  ref_themes: {
    rustic_luxury: { id: "rustic_luxury", name: "Rustic Luxury", description: "Warm wood tones, aged brass accents and dark leather" },
    western_noir: { id: "western_noir", name: "Western Noir", description: "High contrast monochrome with midnight accents" },
    desert_rose: { id: "desert_rose", name: "Desert Rose", description: "Terracotta, dusty blush, and bleached timber" },
    lodge_classic: { id: "lodge_classic", name: "Catskills Lodge Classic", description: "Plaid accents, cedar greens and hearth warmth" },
  },
  ref_outlet_types: {
    bar: { id: "bar", name: "Cocktail Bar & Lounge" },
    restaurant: { id: "restaurant", name: "Restaurant & Dining Room" },
    sauna: { id: "sauna", name: "Forest Banya & Bathhouse" },
    cafe: { id: "cafe", name: "Artisan Coffee Bar" },
  },
  ref_room_classes: {
    cabin: { id: "cabin", name: "Freestanding Cabin" },
    suite: { id: "suite", name: "Signature Suite" },
    lodge_room: { id: "lodge_room", name: "Lodge King Room" },
    chalet: { id: "chalet", name: "Alpine Chalet" },
  },
  ref_review_sources: {
    tripadvisor: { id: "tripadvisor", name: "TripAdvisor" },
    google: { id: "google", name: "Google Reviews" },
    michelin: { id: "michelin", name: "Michelin Guide" },
    editorial: { id: "editorial", name: "Editorial Press" },
  },
  rates: {
    best_available: { id: "best_available", name: "Best Flexible Rate", description: "Standard daily rate with flexible cancellation" },
    advance_purchase: { id: "advance_purchase", name: "Advance Purchase Non-Refundable", description: "Discounted non-refundable reservation" },
    local_resident: { id: "local_resident", name: "Neighbors & Locals Rate", description: "Special rate for regional residents" },
  },
  rooms: {
    penthouse: { id: "penthouse", name: "The Penthouse Suite", description: "Top floor panoramic view with freestanding soaking tub" },
    cabin_1: { id: "cabin_1", name: "The Walden Cabin", description: "Private creek-side cabin nestled in hemlocks" },
    lion_den: { id: "lion_den", name: "The Lion's Den", description: "Opulent custom velvet furnishings and copper tub" },
    the_lodge: { id: "the_lodge", name: "The Main Lodge", description: "Classic Catskills cedar interior" },
  },
  amenities_features: {
    clawfoot_tub: { id: "clawfoot_tub", name: "Freestanding Clawfoot Soaking Tub" },
    potbelly_stove: { id: "potbelly_stove", name: "Vintage Potbelly Fireplace" },
    turntable: { id: "turntable", name: "Vinyl Record Player & Curated Collection" },
    private_deck: { id: "private_deck", name: "Private Forest Deck" },
    banya: { id: "banya", name: "Outdoor Estonian Sauna" },
  },
};

export interface ResolveOptions {
  /**
   * Custom dictionary to inspect in addition to or ahead of canonical seeds.
   */
  readonly customDictionary?: Record<string, string | ReferenceEntry>;
  /**
   * Optional fallback label if value is missing/empty. Defaults to "Name unavailable".
   */
  readonly fallbackLabel?: string;
}

/**
 * Resolves a given raw ID into a human-readable display item.
 *
 * GUARANTEES:
 * 1. The returned label is NEVER a raw ID or guess.
 * 2. If the ID is unknown or empty, label is strictly "Name unavailable" (isUnavailable: true).
 * 3. The raw ID is preserved in rawId for secondary metadata or audit trail.
 */
export function resolveDisplayLabel(
  id: string | null | undefined,
  domain: ReferenceDomain | string,
  options?: ResolveOptions,
): ResolvedDisplayItem {
  const domainKey = String(domain);
  const fallback = options?.fallbackLabel ?? NAME_UNAVAILABLE_LABEL;

  if (!id || typeof id !== "string" || !id.trim()) {
    return {
      label: fallback,
      isUnavailable: true,
      rawId: undefined,
      domain: domainKey,
    };
  }

  const trimmedId = id.trim();

  // Check custom dictionary first
  if (options?.customDictionary) {
    const customEntry = options.customDictionary[trimmedId];
    if (customEntry) {
      if (typeof customEntry === "string") {
        return {
          label: customEntry,
          isUnavailable: false,
          rawId: trimmedId,
          domain: domainKey,
        };
      }
      return {
        label: customEntry.name,
        isUnavailable: false,
        rawId: trimmedId,
        domain: domainKey,
        description: customEntry.description,
        metadata: customEntry.metadata,
      };
    }
  }

  // Check canonical seed dictionaries
  const seedDict = CANONICAL_REFERENCE_SEEDS[domainKey];
  if (seedDict) {
    // Try exact match or lowercase match
    const entry = seedDict[trimmedId] ?? seedDict[trimmedId.toLowerCase()];
    if (entry) {
      return {
        label: entry.name,
        isUnavailable: false,
        rawId: trimmedId,
        domain: domainKey,
        description: entry.description,
        metadata: entry.metadata,
      };
    }
  }

  // Unresolved! D07 explicitly forbids synthetic or guessed names.
  // Flag as "Name unavailable" and preserve the raw key in metadata.
  return {
    label: NAME_UNAVAILABLE_LABEL,
    isUnavailable: true,
    rawId: trimmedId,
    domain: domainKey,
  };
}

/**
 * Returns formatted secondary metadata (e.g. "ID: loc_123") suitable for tooltips or badges.
 */
export function formatSecondaryMetadata(item: ResolvedDisplayItem): string {
  if (!item.rawId) return "";
  return `ID: ${item.rawId}`;
}

export interface DisplayResolver {
  resolve(
    id: string | null | undefined,
    domain: ReferenceDomain | string,
    options?: ResolveOptions,
  ): ResolvedDisplayItem;
  register(
    domain: ReferenceDomain | string,
    entries: Record<string, string | ReferenceEntry>,
  ): void;
}

/**
 * Creates an instance of DisplayResolver with customizable runtime dictionaries.
 */
export function createDisplayResolver(
  initialDictionaries?: Record<string, Record<string, string | ReferenceEntry>>,
): DisplayResolver {
  const store: Record<string, Record<string, string | ReferenceEntry>> = {
    ...initialDictionaries,
  };

  return {
    resolve(id, domain, options) {
      const mergedCustom = {
        ...store[domain],
        ...options?.customDictionary,
      };
      return resolveDisplayLabel(id, domain, {
        ...options,
        customDictionary: mergedCustom,
      });
    },
    register(domain, entries) {
      store[domain] = {
        ...store[domain],
        ...entries,
      };
    },
  };
}

/* ========================================================================= */
/* AUDIT INVENTORY                                                           */
/* ========================================================================= */

export interface UnresolvedAuditItem {
  readonly recordId: string;
  readonly field: string;
  readonly rawId: string;
  readonly domain: string;
  readonly isUnavailable: true;
}

export interface DomainAuditStats {
  readonly total: number;
  readonly resolved: number;
  readonly unresolved: number;
}

export interface AuditInventoryReport {
  readonly totalRecords: number;
  readonly totalReferences: number;
  readonly resolvedCount: number;
  readonly unresolvedCount: number;
  readonly resolutionRatePercent: number;
  readonly unresolvedInventory: readonly UnresolvedAuditItem[];
  readonly domainStats: Readonly<Record<string, DomainAuditStats>>;
}

export interface AuditOptions {
  readonly customDictionaries?: Record<string, Record<string, string | ReferenceEntry>>;
  readonly idField?: string;
}

/**
 * Audits a collection of database or API records for unresolved foreign keys / references.
 * Implements the D07 Audit Inventory requirement:
 * "missing location/amenity/bed/Mews category labels explicitly flagged as Name unavailable,
 *  with raw key in metadata, not a made-up name. ... legacy unresolved rows remain viewable for reconciliation."
 *
 * @param records Array of records (rows) to audit
 * @param fieldMappings Map of fieldName -> ReferenceDomain to check
 * @param options Custom dictionaries and idField configuration
 */
export function auditUnresolvedReferences(
  records: readonly Record<string, unknown>[],
  fieldMappings: Record<string, ReferenceDomain | string>,
  options?: AuditOptions,
): AuditInventoryReport {
  const idField = options?.idField ?? "id";
  const unresolvedList: UnresolvedAuditItem[] = [];
  const domainStatsMap: Record<string, { total: number; resolved: number; unresolved: number }> = {};

  let totalReferences = 0;
  let resolvedCount = 0;
  let unresolvedCount = 0;

  for (const record of records) {
    const recordId = String(record[idField] ?? "unknown");

    for (const [field, domain] of Object.entries(fieldMappings)) {
      const rawValue = record[field];
      if (rawValue === undefined || rawValue === null || rawValue === "") {
        continue;
      }

      const stringValue = String(rawValue);
      totalReferences++;

      if (!domainStatsMap[domain]) {
        domainStatsMap[domain] = { total: 0, resolved: 0, unresolved: 0 };
      }
      domainStatsMap[domain].total++;

      const resolved = resolveDisplayLabel(stringValue, domain, {
        customDictionary: options?.customDictionaries?.[domain],
      });

      if (resolved.isUnavailable) {
        unresolvedCount++;
        domainStatsMap[domain].unresolved++;
        unresolvedList.push({
          recordId,
          field,
          rawId: stringValue,
          domain,
          isUnavailable: true,
        });
      } else {
        resolvedCount++;
        domainStatsMap[domain].resolved++;
      }
    }
  }

  const rate =
    totalReferences > 0
      ? Math.round((resolvedCount / totalReferences) * 1000) / 10
      : 100;

  return {
    totalRecords: records.length,
    totalReferences,
    resolvedCount,
    unresolvedCount,
    resolutionRatePercent: rate,
    unresolvedInventory: unresolvedList,
    domainStats: domainStatsMap,
  };
}

/**
 * Generates an accessible, human-readable summary of the audit inventory report.
 */
export function formatAuditInventorySummary(report: AuditInventoryReport): string {
  const lines: string[] = [
    `Reference Audit Inventory: ${report.resolvedCount}/${report.totalReferences} resolved (${report.resolutionRatePercent}%).`,
  ];

  if (report.unresolvedCount === 0) {
    lines.push("All reference keys resolved successfully. Zero 'Name unavailable' records.");
  } else {
    lines.push(
      `Found ${report.unresolvedCount} unresolved reference(s) flagged as "${NAME_UNAVAILABLE_LABEL}":`,
    );
    for (const item of report.unresolvedInventory) {
      lines.push(
        `  - Record [${item.recordId}] field '${item.field}' -> raw key "${item.rawId}" in domain '${item.domain}'`,
      );
    }
  }

  return lines.join("\n");
}
