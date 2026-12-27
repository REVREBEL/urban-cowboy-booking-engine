// COW-159 shared Wordsmith contracts. The Worker and the admin panel use the
// same limits and key mapping so client hints cannot drift from server rules.
import type { PolicyLanguage } from "./policy-language.ts";

export type AppCopyValueType = "text" | "icon";
export type AppCopyScope = "system" | "tenant" | "property";

export const POLICY_LANGUAGE_GROUP = "Policy Language";
export const FEATURE_SECTION_GROUP = "Feature Section";
/** Policy Language controls are single-line and limited to 75 UTF-16 code units. */
export const POLICY_LANGUAGE_MAX_LENGTH = 75;
/** Other text copy keeps a generous bound to protect the Worker and D1. */
export const APP_COPY_TEXT_MAX_LENGTH = 2000;

/** sys_app_copy copy_key -> guest PolicyLanguage field. */
export const POLICY_LANGUAGE_COPY_FIELDS = {
  "policy_language.refundable_language": "refundableLanguage",
  "policy_language.refundable_language_subtitle": "refundableLanguageSubTitle",
  "policy_language.partially_refundable_language": "partiallyRefundableLanguage",
  "policy_language.partially_refundable_language_subtitle": "partiallyRefundableLanguageSubTitle",
  "policy_language.non_refundable_language": "nonRefundableLanguage",
  "policy_language.non_refundable_language_subtitle": "nonRefundableLanguageSubTitle",
  "policy_language.at_time_of_booking": "atTimeOfBooking",
  "policy_language.at_time_of_booking_subtitle": "atTimeOfBookingSubTitle",
  "policy_language.next_due_date": "nextDueDate",
  "policy_language.next_due_date_subtitle": "nextDueDateSubTitle",
} as const satisfies Record<string, keyof PolicyLanguage>;

export type PolicyLanguageCopyKey = keyof typeof POLICY_LANGUAGE_COPY_FIELDS;

/** Feature Section slots, in display order. */
export const FEATURE_SECTION_SLOTS = [
  { index: 1, headline: "feature_section.headline_1", paragraph: "feature_section.paragraph_1", icon: "feature_section.icon_1" },
  { index: 2, headline: "feature_section.headline_2", paragraph: "feature_section.paragraph_2", icon: "feature_section.icon_2" },
  { index: 3, headline: "feature_section.headline_3", paragraph: "feature_section.paragraph_3", icon: "feature_section.icon_3" },
] as const;

export interface AppCopyOverride {
  text: string | null;
  iconId: string | null;
}

/** Catalog row from sys_app_copy_groups: names, descriptions and ordering. */
export interface AppCopyGroup {
  settingKey?: string | null;
  isEnabled?: boolean;
  id: string;
  name: string;
  description: string;
  sortOrder: number;
}

export interface AppCopyLocationRef {
  id: string;
  name: string;
  slug: string;
}

export interface AppCopyAdminResponse {
  definitions: AppCopyDefinitionView[];
  groups: AppCopyGroup[];
  locations: AppCopyLocationRef[];
  selectedLocationId: string | null;
}

export interface AppCopyDefinitionView {
  copyKey: string;
  groupName: string;
  /** Canonical catalog group id (sys_app_copy_groups.id), e.g. "policy-language". */
  groupId: string | null;
  /** Optional subdivision inside the group, e.g. "Feature 1". */
  subgroup: string | null;
  subgroupDescription: string | null;
  /** Database-driven per-record text limit for text definitions; null for icons. */
  maxCharacters: number | null;
  /** Placement inside a reusable component: headline, body, icon, subheadline. */
  contentSlot: string | null;
  portalName: string;
  description: string | null;
  valueType: AppCopyValueType;
  defaultText: string;
  defaultIconPath: string | null;
  isGlobal: boolean;
  sortOrder: number;
  tenantOverride: AppCopyOverride | null;
  propertyOverride: AppCopyOverride | null;
  effectiveText: string | null;
  effectiveIconId: string | null;
  effectiveIconPath: string | null;
  source: AppCopyScope;
}

export interface GuestAppCopyItem {
  copyKey: string;
  groupName: string;
  portalName: string;
  valueType: AppCopyValueType;
  text: string | null;
  iconPath: string | null;
}

/**
 * Validate a text override. The per-record limit comes from the catalog
 * (`sys_app_copy.max_characters`) when supplied. With no catalog metadata the
 * legacy rules apply: 75 for Policy Language, APP_COPY_TEXT_MAX_LENGTH for
 * everything else. Policy Language fields reject CR/LF regardless of the
 * limit, and JS UTF-16 code units (string.length) match the admin counter and
 * the server.
 */
export function validateAppCopyText(
  groupName: string,
  text: string,
  maxCharacters: number | null = null,
): string | null {
  if (typeof text !== "string") return "text_required";
  if (text.length > APP_COPY_TEXT_MAX_LENGTH) return "text_too_long";
  const limit = typeof maxCharacters === "number" && maxCharacters > 0
    ? Math.min(maxCharacters, APP_COPY_TEXT_MAX_LENGTH)
    : groupName === POLICY_LANGUAGE_GROUP ? POLICY_LANGUAGE_MAX_LENGTH : APP_COPY_TEXT_MAX_LENGTH;
  if (text.length > limit) return groupName === POLICY_LANGUAGE_GROUP
    ? "policy_language_too_long"
    : "text_too_long";
  if (groupName === POLICY_LANGUAGE_GROUP && /[\r\n]/.test(text)) return "policy_language_single_line";
  return null;
}

export interface FeatureSectionStory {
  title: string;
  text: string;
  icon: string | null;
}

/**
 * Build the three arrival stories from effective guest copy, preserving slot
 * alignment (headline_i / paragraph_i / icon_i). Slots whose headline and
 * paragraph are both blank are dropped, mirroring the legacy feature filter.
 * Returns [] when no Feature Section copy is available so callers can fall
 * back to legacy CMS features or bundled defaults.
 */
export function featureSectionStories(items: readonly GuestAppCopyItem[]): FeatureSectionStory[] {
  if (!items.length) return [];
  const byKey = new Map(items.map((item) => [item.copyKey, item]));
  const stories: FeatureSectionStory[] = [];
  for (const slot of FEATURE_SECTION_SLOTS) {
    const title = byKey.get(slot.headline)?.text?.trim() ?? "";
    const text = byKey.get(slot.paragraph)?.text?.trim() ?? "";
    if (!title && !text) continue;
    stories.push({ title, text, icon: byKey.get(slot.icon)?.iconPath ?? null });
  }
  return stories;
}
