export type AppCopyValueType = "text" | "icon";

/** Feature Section slots, in display order. */
export const FEATURE_SECTION_SLOTS = [
  { index: 1, headline: "feature_section.headline_1", paragraph: "feature_section.paragraph_1", icon: "feature_section.icon_1" },
  { index: 2, headline: "feature_section.headline_2", paragraph: "feature_section.paragraph_2", icon: "feature_section.icon_2" },
  { index: 3, headline: "feature_section.headline_3", paragraph: "feature_section.paragraph_3", icon: "feature_section.icon_3" },
] as const;

export interface GuestAppCopyItem {
  copyKey: string;
  groupName: string;
  portalName: string;
  valueType: AppCopyValueType;
  text: string | null;
  iconPath: string | null;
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
