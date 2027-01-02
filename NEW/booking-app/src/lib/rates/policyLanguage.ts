import type { PolicyLanguage } from "@/types/policy-language";
import type { PhaseKind } from "./cancellationTimeline";

export const DEFAULT_POLICY_LANGUAGE: PolicyLanguage = {
  refundableLanguage: "Full refund",
  refundableLanguageSubTitle: "Cancel and get your deposit back",
  partiallyRefundableLanguage: "Deposit kept",
  partiallyRefundableLanguageSubTitle: "Cancellation fee applies",
  nonRefundableLanguage: "Nothing back",
  nonRefundableLanguageSubTitle: "Stay is fully paid and locked",
  atTimeOfBooking: "Due today",
  atTimeOfBookingSubTitle: "Amount charged once confirmed",
  nextDueDate: "Final payment",
  nextDueDateSubTitle: "Remaining amount due",
};

export const PHASE_COPY: Record<
  PhaseKind,
  {
    title: keyof PolicyLanguage;
    subtitle: keyof PolicyLanguage;
  }
> = {
  refundable: { title: "refundableLanguage", subtitle: "refundableLanguageSubTitle" },
  "deposit-kept": {
    title: "partiallyRefundableLanguage",
    subtitle: "partiallyRefundableLanguageSubTitle",
  },
  locked: { title: "nonRefundableLanguage", subtitle: "nonRefundableLanguageSubTitle" },
};

/** Empty CMS fields fall back independently so they never blank an existing label. */
export function resolvePolicyLanguage(values?: Partial<PolicyLanguage> | null): PolicyLanguage {
  const result = { ...DEFAULT_POLICY_LANGUAGE };
  if (!values) return result;
  for (const key of Object.keys(result) as Array<keyof PolicyLanguage>) {
    const value = values[key]?.trim();
    if (value) result[key] = value;
  }
  return result;
}

export function phaseHeading(phase: PhaseKind, language: PolicyLanguage): string {
  return language[PHASE_COPY[phase].title];
}

export function phaseSubtitle(phase: PhaseKind, language: PolicyLanguage): string {
  return language[PHASE_COPY[phase].subtitle];
}
