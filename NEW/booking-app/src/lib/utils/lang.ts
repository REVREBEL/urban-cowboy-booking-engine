export type Lang = "fr" | "en";

export const MEWS_LANG: Record<Lang, string> = { fr: "fr-FR", en: "en-US" };
export const LOCALE: Record<Lang, string> = { fr: "fr-FR", en: "en-US" };

const LS_KEY = "urban_cowboy_lang";

const parse = (v: string | null | undefined): Lang | null =>
  v === "fr" || v === "en" ? v : null;

let active: Lang = "en";

/**
 * Resolve page language once at bootstrap (?lang= > localStorage > en).
 * Frozen for the lifetime of the page load; switching updates ?lang= and reloads.
 */
export function initLang(): Lang {
  try {
    const fromUrl = parse(new URLSearchParams(window.location.search).get("lang"));
    if (fromUrl) localStorage.setItem(LS_KEY, fromUrl);
    active = fromUrl ?? parse(localStorage.getItem(LS_KEY)) ?? "en";
    document.documentElement.lang = active;
  } catch {
    active = "en";
  }
  return active;
}

export const getLang = (): Lang => active;
export const uiLocale = (): string => LOCALE[active];
export const isEn = (): boolean => active === "en";
export const mewsLang = (): string => MEWS_LANG[active];

export function setLangAndReload(next: Lang): void {
  if (next === active) return;
  try {
    localStorage.setItem(LS_KEY, next);
  } catch {
    /* best-effort */
  }
  const url = new URL(window.location.href);
  url.searchParams.set("lang", next);
  window.location.assign(url.toString());
}
