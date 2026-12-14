/**
 * COW-157 shared contracts for policy definitions, assignments and rate geo targeting.
 *
 * The database is the final authority for referential scope (composite foreign
 * keys and CHECKs in migration 0014). These pure helpers are the application
 * boundary: they reject a bad target type, incomplete window/unit pair, an
 * inverted date/time range or an ambiguous priority before any D1 write, and
 * they are shared by the Worker API and the admin editors so both report the
 * same issue codes.
 */

export const POLICY_TYPES = ["property", "room_type", "rate"] as const;
export type PolicyType = (typeof POLICY_TYPES)[number];

export const POLICY_AVAILABILITY_SCOPES = ["unknown", "tenant", "location"] as const;
export type PolicyAvailabilityScope = (typeof POLICY_AVAILABILITY_SCOPES)[number];

/** Global assignments have no target row; the other kinds match a policy type. */
export const POLICY_TARGET_TYPES = ["global", "property", "room_type", "rate"] as const;
export type PolicyTargetType = (typeof POLICY_TARGET_TYPES)[number];

export const GEO_TARGET_MODES = [
  "none",
  "exclude_us",
  "exclude_north_america",
  "international_all",
  "international_selected",
] as const;
export type GeoTargetMode = (typeof GEO_TARGET_MODES)[number];

/**
 * The M4 system region vocabulary. `sys_geo_regions` is the runtime authority;
 * this list types the contract and lets pure tests run without D1.
 */
export const GEO_REGION_CODES = ["europe", "asia", "mexico", "canada", "united_states"] as const;
export type GeoRegionCode = (typeof GEO_REGION_CODES)[number];

export const POLICY_WINDOW_FIELDS = [
  "bookingStartDate",
  "bookingStartTime",
  "bookingEndDate",
  "bookingEndTime",
  "stayStartDate",
  "stayStartTime",
  "stayEndDate",
  "stayEndTime",
] as const;

export interface PolicyIssue {
  readonly code: string;
  readonly field?: string;
  readonly message: string;
}

export interface PolicyAssignmentInput {
  targetType: PolicyTargetType;
  targetId?: string | null;
  enabled?: boolean;
  memberOnly?: boolean;
  displayOrder?: number;
  overridePriority?: number;
  bookingStartDate?: string | null;
  bookingStartTime?: string | null;
  bookingEndDate?: string | null;
  bookingEndTime?: string | null;
  stayStartDate?: string | null;
  stayStartTime?: string | null;
  stayEndDate?: string | null;
  stayEndTime?: string | null;
}

export interface PolicyDefinitionInput {
  typeId: PolicyType;
  name: string;
  slug?: string | null;
  availabilityScope?: PolicyAvailabilityScope;
  active?: boolean;
  sortOrder?: number;
  cancellationPenaltyWindow?: number | null;
  cancellationPenaltyTimelineId?: string | null;
  cancellationFullForfeitWindow?: number | null;
  cancellationFullForfeitTimelineId?: string | null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
const SLUG_RE = /^[a-z0-9][a-z0-9_]*$/;

export function isValidDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function isValidTime(value: string): boolean {
  if (!TIME_RE.test(value)) return false;
  const [hour, minute] = value.split(":").map(Number);
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59;
}

/** Epoch-like comparable string; date-only bounds cover the whole day. */
export function windowBound(date: string, time: string | null | undefined, edge: "start" | "end"): string {
  const fallback = edge === "start" ? "00:00" : "23:59";
  return `${date}T${time && isValidTime(time) ? time : fallback}`;
}

export function validateWindow(
  startDate: string | null | undefined,
  startTime: string | null | undefined,
  endDate: string | null | undefined,
  endTime: string | null | undefined,
  prefix: "booking" | "stay",
): PolicyIssue[] {
  const issues: PolicyIssue[] = [];
  const label = prefix === "booking" ? "Booking" : "Stay";
  const fields = {
    startDate: `${prefix}StartDate`,
    startTime: `${prefix}StartTime`,
    endDate: `${prefix}EndDate`,
    endTime: `${prefix}EndTime`,
  } as const;
  if (startDate && !isValidDate(startDate)) issues.push({ code: "invalid_date", field: fields.startDate, message: `${label} start date must be YYYY-MM-DD.` });
  if (endDate && !isValidDate(endDate)) issues.push({ code: "invalid_date", field: fields.endDate, message: `${label} end date must be YYYY-MM-DD.` });
  if (startTime && !isValidTime(startTime)) issues.push({ code: "invalid_time", field: fields.startTime, message: `${label} start time must be HH:MM.` });
  if (endTime && !isValidTime(endTime)) issues.push({ code: "invalid_time", field: fields.endTime, message: `${label} end time must be HH:MM.` });
  if (startTime && !startDate) issues.push({ code: "time_without_date", field: fields.startTime, message: `${label} start time requires a start date.` });
  if (endTime && !endDate) issues.push({ code: "time_without_date", field: fields.endTime, message: `${label} end time requires an end date.` });
  if (startDate && endDate && isValidDate(startDate) && isValidDate(endDate) && (!startTime || isValidTime(startTime)) && (!endTime || isValidTime(endTime))) {
    if (windowBound(startDate, startTime, "start") > windowBound(endDate, endTime, "end")) {
      issues.push({ code: "inverted_window", field: fields.endDate, message: `${label} window ends before it starts.` });
    }
  }
  return issues;
}

/** A policy assignment must name exactly one target level allowed by its type. */
export function validatePolicyAssignment(
  policyType: PolicyType | string,
  input: PolicyAssignmentInput,
): PolicyIssue[] {
  const issues: PolicyIssue[] = [];
  if (!POLICY_TARGET_TYPES.includes(input.targetType)) {
    issues.push({ code: "invalid_target_type", field: "targetType", message: "Target must be global, property, room_type or rate." });
    return issues;
  }
  if (input.targetType === "global") {
    if (input.targetId) issues.push({ code: "target_not_allowed", field: "targetId", message: "A global assignment has no target id." });
  } else {
    if (!input.targetId?.trim()) issues.push({ code: "target_required", field: "targetId", message: "A non-global assignment requires a target id." });
    if (input.targetType !== policyType) {
      issues.push({
        code: "target_type_mismatch",
        field: "targetType",
        message: `A ${policyType} policy cannot be assigned to ${input.targetType}.`,
      });
    }
  }
  for (const value of [input.displayOrder, input.overridePriority]) {
    if (value !== undefined && (!Number.isInteger(value) || value < 0)) {
      issues.push({ code: "invalid_number", field: value === input.displayOrder ? "displayOrder" : "overridePriority", message: "Order and priority must be non-negative integers." });
    }
  }
  issues.push(...validateWindow(input.bookingStartDate, input.bookingStartTime, input.bookingEndDate, input.bookingEndTime, "booking"));
  issues.push(...validateWindow(input.stayStartDate, input.stayStartTime, input.stayEndDate, input.stayEndTime, "stay"));
  return issues;
}

/**
 * Definition fields. Cancellation threshold/unit pairs are all-or-nothing and
 * only rate policies carry cancellation data; existing non-rate rows are
 * preserved by the migration but new writes are rejected.
 */
export function validatePolicyDefinition(input: PolicyDefinitionInput): PolicyIssue[] {
  const issues: PolicyIssue[] = [];
  if (!POLICY_TYPES.includes(input.typeId)) {
    issues.push({ code: "invalid_policy_type", field: "typeId", message: "Policy type must be property, room_type or rate." });
  }
  if (!input.name?.trim()) issues.push({ code: "name_required", field: "name", message: "Policy name is required." });
  else if (input.name.trim().length > 200) issues.push({ code: "name_too_long", field: "name", message: "Policy name is limited to 200 characters." });
  if (input.slug && !SLUG_RE.test(input.slug)) {
    issues.push({ code: "invalid_slug", field: "slug", message: "Slug uses lowercase letters, digits and underscores." });
  }
  if (input.availabilityScope && !POLICY_AVAILABILITY_SCOPES.includes(input.availabilityScope)) {
    issues.push({ code: "invalid_availability_scope", field: "availabilityScope", message: "Availability must be unknown, tenant or location." });
  }
  if (input.sortOrder !== undefined && (!Number.isInteger(input.sortOrder) || input.sortOrder < 0)) {
    issues.push({ code: "invalid_sort_order", field: "sortOrder", message: "Sort order must be a non-negative integer." });
  }
  const pairs = [
    ["cancellationPenaltyWindow", "cancellationPenaltyTimelineId"],
    ["cancellationFullForfeitWindow", "cancellationFullForfeitTimelineId"],
  ] as const;
  for (const [windowField, unitField] of pairs) {
    const window = input[windowField];
    const unit = input[unitField];
    if (window !== null && window !== undefined && (!Number.isInteger(window) || window < 0)) {
      issues.push({ code: "invalid_cancellation_window", field: windowField, message: "Cancellation window must be a non-negative integer." });
    }
    if ((window === null || window === undefined) !== (unit === null || unit === undefined)) {
      issues.push({ code: "incomplete_window_unit", field: unitField, message: "Cancellation window and time unit must be set together." });
    }
    if (input.typeId !== "rate" && (window !== null && window !== undefined || unit !== null && unit !== undefined)) {
      issues.push({ code: "cancellation_rate_only", field: windowField, message: "Cancellation windows belong to rate policies." });
    }
  }
  return issues;
}

export function validateGeoRule(
  input: { mode: GeoTargetMode | string; regionIds?: readonly string[] | null },
  allowedRegions: readonly string[] = GEO_REGION_CODES,
): PolicyIssue[] {
  const issues: PolicyIssue[] = [];
  if (!GEO_TARGET_MODES.includes(input.mode as GeoTargetMode)) {
    issues.push({ code: "invalid_geo_mode", field: "mode", message: "Unknown geographic targeting mode." });
    return issues;
  }
  const regions = input.regionIds ?? [];
  if (input.mode !== "international_selected" && regions.length) {
    issues.push({ code: "regions_require_selected_mode", field: "regionIds", message: "Regions apply only to international_selected." });
  }
  const seen = new Set<string>();
  for (const region of regions) {
    if (!allowedRegions.includes(region)) issues.push({ code: "invalid_region", field: "regionIds", message: `Unknown region ${region}.` });
    if (seen.has(region)) issues.push({ code: "duplicate_region", field: "regionIds", message: `Region ${region} is selected twice.` });
    seen.add(region);
  }
  return issues;
}

/** Human-readable target for admin rows and embedded assignment lists. */
export function policyTargetLabel(target: {
  isGlobal?: boolean | number;
  locationId?: string | null;
  roomTypeId?: string | null;
  rateId?: string | null;
}): string {
  if (target.isGlobal === true || target.isGlobal === 1) return "All properties";
  if (target.locationId) return `Property ${target.locationId}`;
  if (target.roomTypeId) return `Room type ${target.roomTypeId}`;
  if (target.rateId) return `Rate ${target.rateId}`;
  return "Unassigned";
}

/**
 * Region eligibility implied by a mode. `none` and the exclusion modes are
 * complete policies; `international_selected` is the only mode whose result
 * depends on the selected region rows.
 */
export function rateRegionEligible(mode: GeoTargetMode, region: string, selectedRegions: readonly string[] = []): boolean {
  switch (mode) {
    case "none":
      return true;
    case "exclude_us":
      return region !== "united_states";
    case "exclude_north_america":
      return !["united_states", "canada", "mexico"].includes(region);
    case "international_all":
      return region !== "united_states";
    case "international_selected":
      return selectedRegions.includes(region);
  }
}
