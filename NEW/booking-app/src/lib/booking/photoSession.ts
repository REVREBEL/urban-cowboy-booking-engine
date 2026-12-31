/**
 * Photo-only journey navigation state.
 * No credentials, payment data, or guest contact details live here.
 */
export type PhotoPath = "journal" | "rooms";

let activeProfile: unknown = null;

export function resetPhotoJourney(): void {
  activeProfile = null;
}

export function getPhotoProfile(): unknown {
  return activeProfile;
}

export function setPhotoPath(path: PhotoPath): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.set("photoPath", path);
  window.history.replaceState(null, "", url);
}
