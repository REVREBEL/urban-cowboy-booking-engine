/**
 * Pure hotspot geometry and CMS icon/photo identity helpers for the migrated Worker.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface CropRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type ExifOrientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

const clamp01 = (value: number): number =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

function displayTransform(point: Point, orientation: ExifOrientation): Point {
  const { x, y } = point;
  switch (orientation) {
    case 1: return { x, y };
    case 2: return { x: 1 - x, y };
    case 3: return { x: 1 - x, y: 1 - y };
    case 4: return { x, y: 1 - y };
    case 5: return { x: y, y: x };
    case 6: return { x: 1 - y, y: x };
    case 7: return { x: 1 - y, y: 1 - x };
    case 8: return { x: y, y: 1 - x };
  }
}

const INVERSE_ORIENTATION: Record<ExifOrientation, ExifOrientation> = {
  1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 8, 7: 7, 8: 6,
};

export function transformOrientation(
  point: Point,
  from: ExifOrientation,
  to: ExifOrientation,
): Point {
  const stored = displayTransform(point, INVERSE_ORIENTATION[from]);
  return displayTransform(stored, to);
}

export function cropIsValid(crop: CropRect | null, source: Size | null): crop is CropRect {
  if (!crop || !source) return false;
  if (crop.width <= 0 || crop.height <= 0) return false;
  return (
    crop.left >= 0 &&
    crop.top >= 0 &&
    crop.left + crop.width <= source.width + 0.001 &&
    crop.top + crop.height <= source.height + 0.001
  );
}

export function remapCrop(
  point: Point,
  source: Size,
  crop: CropRect | null,
): Point | null {
  if (!cropIsValid(crop, source)) return null;
  const x = (point.x * source.width - crop.left) / crop.width;
  const y = (point.y * source.height - crop.top) / crop.height;
  if (x < -0.001 || x > 1.001 || y < -0.001 || y > 1.001) return null;
  return { x: clamp01(x), y: clamp01(y) };
}

export function toDisplayPercent(point: Point): { x: number; y: number } {
  return { x: clamp01(point.x) * 100, y: clamp01(point.y) * 100 };
}

/** Only validated Worker registry URLs and checked-in site-local SVG paths are accepted. */
export function cmsIconUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const path = raw.trim().replace(/^\/+/, "").replace(/^public\//i, "");
  if (/^api\/icons\/[0-9a-f-]+\.svg(?:\?location=[a-z0-9_-]+)?$/i.test(path)) return `/${path}`;
  if (!/^assets\/icons\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*\.svg$/i.test(path)) return null;
  return `/${path}`;
}

/** Stable CDN file IDs and URL keys so gallery photos join to hotspot records. */
export function cmsPhotoKeys(raw: unknown): readonly string[] {
  if (typeof raw !== "string") return [];
  const value = raw.trim();
  if (!value) return [];
  if (/^[a-f0-9]{24}$/i.test(value)) return [`file:${value.toLowerCase()}`];
  try {
    const url = new URL(value, "https://local-photo.invalid");
    if (url.origin !== "https://local-photo.invalid" || value.startsWith("/")) {
      const fileName = decodeURIComponent(url.pathname.split("/").pop() || "");
      const fileIds = fileName.match(/[a-f0-9]{24}(?=_|$)/gi) ?? [];
      const keys = [...new Set(fileIds.map((fileId) => `file:${fileId.toLowerCase()}`))];
      if (keys.length === 0 && (url.protocol === "https:" || url.protocol === "http:")) {
        return [`url:${url.origin}${url.pathname}`];
      }
      return keys;
    }
  } catch {
    return [];
  }
  return [];
}
