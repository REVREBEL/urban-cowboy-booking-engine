export function cmsIconUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const path = raw.trim().replace(/^\/+/, "").replace(/^public\//i, "");
  if (/^api\/icons\/[0-9a-f-]+\.svg(?:\?location=[a-z0-9_-]+)?$/i.test(path)) return `/${path}`;
  if (!/^assets\/icons\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*\.svg$/i.test(path)) return null;
  return `/${path}`;
}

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
      const keys = [...new Set(fileIds.map((id) => `file:${id.toLowerCase()}`))];
      if (keys.length === 0 && ["https:", "http:"].includes(url.protocol)) {
        return [`url:${url.origin}${url.pathname}`];
      }
      return keys;
    }
  } catch {
    return [];
  }
  return [];
}
