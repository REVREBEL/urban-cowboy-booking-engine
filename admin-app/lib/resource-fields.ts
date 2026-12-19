/**
 * Pure envelope/field mapping for the read-only D1 admin sections.
 * Kept separate from React so representative worker responses can be tested
 * directly without a browser.
 */
export interface ResourceField {
  key: string;
  label: string;
}

export interface ResourceSectionConfig {
  path: string;
  label: string;
  /** Some endpoints wrap their payload (e.g. policy language). */
  unwrap?: string;
  fields: readonly ResourceField[];
  /** Explicit candidates for human-readable primary title in preference order. */
  primaryTitleCandidates?: readonly string[];
  referenceFields?: readonly {fieldName:string;domain:string}[];
}

export const RESOURCE_SECTIONS: Readonly<Record<string, ResourceSectionConfig>> = {
  media: {
    path: "/api/admin/media",
    label: "media assets",
    primaryTitleCandidates: ["filename", "altText", "title"],
    referenceFields: [{fieldName:"location_id",domain:"locations"}],
    fields: [
      { key: "location_id", label: "Property" },
      { key: "filename", label: "File" },
      { key: "sourceUrl", label: "Source URL" },
      { key: "altText", label: "Alt text" },
      { key: "width", label: "Width" },
      { key: "height", label: "Height" },
      { key: "id", label: "ID" },
    ],
  },
  rates: {
    path: "/api/content/offers",
    label: "rate offers",
    primaryTitleCandidates: ["name", "headline", "title"],
    referenceFields: [{fieldName:"location_id",domain:"locations"}],
    fields: [
      { key: "location_id", label: "Property" },
      { key: "name", label: "Name" },
      { key: "headline", label: "Headline" },
      { key: "status", label: "Status" },
      { key: "rateProductId", label: "Mews rate" },
      { key: "id", label: "ID" },
    ],
  },
  policies: {
    path: "/api/content/policy-language",
    label: "policy language",
    unwrap: "language",
    primaryTitleCandidates: ["refundableLanguage", "name", "title"],
    fields: [
      { key: "refundableLanguage", label: "Refundable" },
      { key: "refundableLanguageSubTitle", label: "Refundable detail" },
      { key: "partiallyRefundableLanguage", label: "Partially refundable" },
      { key: "partiallyRefundableLanguageSubTitle", label: "Partially refundable detail" },
      { key: "nonRefundableLanguage", label: "Non-refundable" },
      { key: "nonRefundableLanguageSubTitle", label: "Non-refundable detail" },
      { key: "atTimeOfBooking", label: "At booking" },
      { key: "atTimeOfBookingSubTitle", label: "At booking detail" },
      { key: "nextDueDate", label: "Next due" },
      { key: "nextDueDateSubTitle", label: "Next due detail" },
    ],
  },
  "add-ons": {
    path: "/api/d1/add-ons",
    label: "add-ons",
    primaryTitleCandidates: ["itemName", "name", "title"],
    referenceFields: [{fieldName:"locationIds",domain:"locations"}],
    fields: [
      { key: "name", label: "Name" },
      { key: "itemName", label: "Menu name" },
      { key: "slug", label: "Slug" },
      { key: "shortDescription", label: "Short description" },
      { key: "description", label: "Description" },
      { key: "status", label: "Status" },
      { key: "mewsProductId", label: "Mews product" },
      { key: "iconMediaAssetId", label: "Icon asset" },
      { key: "quantityCap", label: "Quantity cap" },
      { key: "enableQuantity", label: "Quantity enabled" },
      { key: "sortOrder", label: "Sort order" },
      { key: "locationIds", label: "Property assignments" },
      { key: "id", label: "ID" },
    ],
  },
  upgrades: {
    path: "/api/content/upgrades",
    label: "upgrades",
    primaryTitleCandidates: ["name", "title"],
    referenceFields: [{fieldName:"location_id",domain:"locations"}],
    fields: [
      { key: "location_id", label: "Property" },
      { key: "name", label: "Name" },
      { key: "description", label: "Description" },
      { key: "priority", label: "Priority" },
      { key: "audienceRule", label: "Audience rule" },
      { key: "roomRule", label: "Room rule" },
      { key: "mediaAssetId", label: "Media asset" },
      { key: "status", label: "Status" },
      { key: "id", label: "ID" },
    ],
  },
  recovery: {
    path: "/api/recovery",
    label: "recovery records",
    primaryTitleCandidates: ["guest_name", "guest_email", "email", "guestName", "name", "title"],
    fields: [
      // One canonical key per semantic field: displayFields falls back between
      // snake_case and camelCase, so listing both would duplicate the label.
      { key: "cart_id", label: "Cart" },
      { key: "status", label: "Status" },
      { key: "created_at", label: "Created" },
      { key: "id", label: "ID" },
    ],
  },
  analytics: {
    path: "/api/analytics/summary",
    label: "analytics",
    primaryTitleCandidates: ["metric", "title"],
    referenceFields: [{fieldName:"location_id",domain:"locations"}],
    fields: [
      { key: "location_id", label: "Property" },
      { key: "day", label: "Day" },
      { key: "metric", label: "Metric" },
      { key: "currency", label: "Currency" },
      { key: "value", label: "Value" },
      { key: "tenant_id", label: "Tenant" },
    ],
  },
  locations: {
    path: "/api/d1/locations",
    label: "locations",
    primaryTitleCandidates: ["name", "code", "slug"],
    fields: [
      { key: "name", label: "Name" },
      { key: "code", label: "Code" },
      { key: "slug", label: "Slug" },
      { key: "id", label: "ID" },
    ],
  },
  rooms: {
    path: "/api/d1/rooms",
    label: "rooms",
    primaryTitleCandidates: ["name"],
    referenceFields: [{fieldName:"location_id",domain:"locations"},{fieldName:"room_type_id",domain:"room_types"}],
    fields: [
      { key: "location_id", label: "Property" },
      { key: "name", label: "Name" },
      { key: "room_type_id", label: "Room Type" },
      { key: "id", label: "ID" },
    ],
  },
  outlets: {
    path: "/api/admin/outlets",
    label: "outlets",
    unwrap: "outlets",
    primaryTitleCandidates: ["name", "slug"],
    referenceFields: [{fieldName:"location_id",domain:"locations"}],
    fields: [
      { key: "location_id", label: "Property" },
      { key: "name", label: "Name" },
      { key: "slug", label: "Slug" },
      { key: "status", label: "Status" },
      { key: "outletTypeId", label: "Outlet type" },
      { key: "shortDescription", label: "Short description" },
      { key: "hoursOfOperation", label: "Hours" },
      { key: "addressLine1", label: "Address" },
      { key: "city", label: "City" },
      { key: "state", label: "State" },
      { key: "postalCode", label: "Postal code" },
      { key: "latitude", label: "Latitude" },
      { key: "longitude", label: "Longitude" },
      { key: "id", label: "ID" },
    ],
  },
  events: {
    path: "/api/admin/events",
    label: "events",
    unwrap: "events",
    primaryTitleCandidates: ["title", "slug"],
    referenceFields: [{fieldName:"location_id",domain:"locations"}],
    fields: [
      { key: "location_id", label: "Property" },
      { key: "title", label: "Title" },
      { key: "slug", label: "Slug" },
      { key: "status", label: "Status" },
      { key: "venueType", label: "Venue type" },
      { key: "venueName", label: "Venue" },
      { key: "venueAddress", label: "Venue address" },
      { key: "startsAt", label: "Starts" },
      { key: "recurrenceType", label: "Recurrence" },
      { key: "weekdays", label: "Weekdays" },
      { key: "id", label: "ID" },
    ],
  },
  "local-insights": {
    path: "/api/admin/activities",
    label: "local insights",
    unwrap: "activities",
    primaryTitleCandidates: ["name", "slug"],
    referenceFields: [{fieldName:"locationIds",domain:"locations"}],
    fields: [
      { key: "name", label: "Name" },
      { key: "slug", label: "Slug" },
      { key: "shortDescription", label: "Description" },
      { key: "sortOrder", label: "Sort order" },
      { key: "locationIds", label: "Property assignments" },
      { key: "id", label: "ID" },
    ],
  },
};

type RecordValue = Record<string, unknown>;

function isRecord(value: unknown): value is RecordValue {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function camelToSnake(key: string): string {
  return key.replace(/([A-Z]|\d+)/g, (match) => `_${match.toLowerCase()}`);
}

function snakeToCamel(key: string): string {
  return key.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());
}

/** Normalise the endpoint envelopes ({items}, wrapped payload, object) to rows. */
export function recordsFromResponse(value: unknown, config: ResourceSectionConfig): RecordValue[] {
  const payload =
    config.unwrap && isRecord(value) && config.unwrap in value
      ? (value as RecordValue)[config.unwrap]
      : value;
  const source = isRecord(payload) && Array.isArray(payload.items) ? payload.items : payload;
  if (Array.isArray(source)) return source.filter(isRecord);
  return isRecord(source) ? [source] : [];
}

export interface DisplayField {
  key: string;
  label: string;
  value: string;
}

/** Render the fields the endpoint actually returns, not an opaque id. */
export function displayFields(record: RecordValue, config: ResourceSectionConfig): DisplayField[] {
  const result: DisplayField[] = [];
  const seen = new Set<string>();
  for (const field of config.fields) {
    const raw =
      record[field.key] ??
      record[camelToSnake(field.key)] ??
      record[snakeToCamel(field.key)];
    if (raw === null || raw === undefined || raw === "") continue;
    // Defensive dedupe: labels are used as React keys in the panel.
    if (seen.has(field.label)) continue;
    seen.add(field.label);
    const text = typeof raw === "object" ? JSON.stringify(raw) : String(raw);
    result.push({ key: field.key, label: field.label, value: text.length > 240 ? `${text.slice(0, 240)}…` : text });
  }
  return result;
}

export function recordLabel(record: RecordValue, config: ResourceSectionConfig): string {
  // Check explicit descriptive candidates first if defined
  if (config.primaryTitleCandidates && config.primaryTitleCandidates.length > 0) {
    for (const key of config.primaryTitleCandidates) {
      const raw =
        record[key] ??
        record[camelToSnake(key)] ??
        record[snakeToCamel(key)];
      if (typeof raw === "string" && raw.trim()) {
        return raw.trim();
      }
      if (typeof raw === "number") {
        return String(raw);
      }
    }
    // Explicit candidates exist but none had a valid descriptive title.
    // Strictly return "Name unavailable" rather than promoting foreign keys or IDs.
    return "Name unavailable";
  }

  // Fallback for sections without explicit candidates: find first non-id/uuid/foreign-key field
  const fields = displayFields(record, config);
  const descriptive = fields.find((f) => {
    const l = f.label.toLowerCase();
    const isIdOrKey =
      l === "id" ||
      l === "uuid" ||
      l === "raw id" ||
      l.endsWith(" id") ||
      l.endsWith("_id") ||
      l === "cart" ||
      l === "mews rate" ||
      l === "mews product" ||
      l === "tenant";
    return !isIdOrKey && f.value && f.value.trim();
  });

  if (descriptive && descriptive.value && descriptive.value.trim()) {
    return descriptive.value;
  }
  return "Name unavailable";
}

export function recordTitleKey(record: RecordValue, config: ResourceSectionConfig): string | undefined {
  return config.primaryTitleCandidates?.find(key => {
    const raw = record[key] ?? record[camelToSnake(key)] ?? record[snakeToCamel(key)];
    return typeof raw === "string" && Boolean(raw.trim()) || typeof raw === "number";
  });
}
