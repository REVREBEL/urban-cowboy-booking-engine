export interface BookingLocationFeatureCms {
  iconUrl: string | null;
  headline: string;
  paragraph: string;
}

export interface BookingLocationCms {
  id: string;
  fullLocationName: string;
  productionLayout?: 'card' | 'photo';
  demoLayout?: 'card' | 'photo';
  enableDemoEngine?: boolean;
  enableEventDatesQuickSelection: boolean;
  featureSectionEnabled: boolean;
  features: BookingLocationFeatureCms[];
  /** Canonical hero placement; absent on older Webflow payloads. */
  heroImageUrl?: string | null;
  city: string | null;
  state: string | null;
  privacyPolicyUrl: string | null;
  termsConditionsUrl: string | null;
  accessibilityUrl: string | null;
}

export type BookingLocationCmsMap = Record<string, BookingLocationCms>;

/**
 * Resolve a Mews property key (e.g. "hotel") to the D1 location id carried by
 * the locations payload. In Webflow-sourced payloads the id is a Webflow item
 * id, not a D1 location; scoped guest routes simply find no D1 location for
 * it and callers degrade to unscoped/legacy content.
 */
export function locationIdForProperty(
  locations: BookingLocationCmsMap,
  propertyKey: string | null | undefined,
): string | undefined {
  if (!propertyKey) return undefined;
  return locations[propertyKey]?.id || undefined;
}
