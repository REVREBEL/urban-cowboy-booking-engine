const UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "gclid",
  "fbclid",
] as const;

const SS_KEY = "urban_cowboy_utms";

let utms: Record<string, string> = {};

/**
 * Capture marketing attribution parameters once at bootstrap before URL rewrites.
 * Stored in sessionStorage so shared links never leak a referrer's attribution.
 */
export function initUtm(): void {
  try {
    const q = new URLSearchParams(window.location.search);
    const fromUrl: Record<string, string> = {};
    for (const k of UTM_KEYS) {
      const v = q.get(k);
      if (v) fromUrl[k] = v.slice(0, 200);
    }
    if (Object.keys(fromUrl).length) {
      utms = fromUrl;
      sessionStorage.setItem(SS_KEY, JSON.stringify(fromUrl));
    } else {
      const stored = sessionStorage.getItem(SS_KEY);
      utms = stored ? (JSON.parse(stored) as Record<string, string>) : {};
    }
  } catch {
    utms = {};
  }
}

export const getUtms = (): Record<string, string> | null =>
  Object.keys(utms).length ? utms : null;
