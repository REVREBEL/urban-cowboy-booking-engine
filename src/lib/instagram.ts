/**
 * COW-160 — Instagram permalink classification helpers.
 *
 * The media route (`/p/`, `/reel/`, `/tv/`) is the only trustworthy signal for
 * the `media_type` classification. It never establishes whether the original
 * asset is a photo or a carousel, so an unrecognized route is `unknown` rather
 * than guessed. Opaque Webflow option IDs stay in the source archive only.
 */
import {
  INSTAGRAM_MEDIA_TYPES,
  type InstagramPostPayload,
} from "../types/editor-contracts.ts";

export type InstagramMediaType = (typeof INSTAGRAM_MEDIA_TYPES)[number];

export interface InstagramRouteClassification {
  shortcode: string | null;
  mediaType: InstagramMediaType;
}

const ROUTE_PATTERN = /\/((?:p|reel|tv|stories)\/[^/?#]+)/i;

/** Derive shortcode and media type from an Instagram permalink. */
export function classifyInstagramUrl(value: unknown): InstagramRouteClassification {
  if (typeof value !== "string" || !value.trim()) {
    return { shortcode: null, mediaType: "unknown" };
  }
  let pathname: string;
  try {
    pathname = new URL(value.trim()).pathname;
  } catch {
    return { shortcode: null, mediaType: "unknown" };
  }
  const match = pathname.match(ROUTE_PATTERN);
  if (!match) return { shortcode: null, mediaType: "unknown" };
  const [segment, shortcode] = match[1].split("/");
  const route = segment.toLowerCase();
  if (!shortcode || !/^[A-Za-z0-9_-]+$/.test(shortcode)) {
    return { shortcode: null, mediaType: "unknown" };
  }
  const mediaType: InstagramMediaType =
    route === "reel" ? "reel" : route === "p" ? "post" : "unknown";
  return { shortcode, mediaType };
}

/** Apply the URL-derived classification only where the editor did not supply one. */
export function applyInstagramDefaults<T extends Partial<InstagramPostPayload>>(
  value: T,
): T {
  const derived = classifyInstagramUrl(value.instagramUrl);
  return {
    ...value,
    shortcode: value.shortcode || derived.shortcode || "",
    mediaType: value.mediaType && value.mediaType !== "unknown"
      ? value.mediaType
      : derived.mediaType,
  };
}
