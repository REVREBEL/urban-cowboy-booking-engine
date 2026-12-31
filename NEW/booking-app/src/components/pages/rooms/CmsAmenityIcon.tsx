import { useState } from "react";
import { RegistryIcon, SmartImage } from "@components/global/ui";
import { cmsIconUrl } from "@lib/rooms/cmsPhotoHotspots";
import type { TourIconName } from "@lib/rooms/tourIconFallback";
import { TourIcon } from "./RoomIcons";

/** Webflow Image first, validated RegistryIcon SVG second, Tabler TourIcon fallback last. */
export function CmsAmenityIcon({
  imageUrl,
  iconPath,
  fallback,
  className = "size-10",
  monochrome = false,
}: {
  imageUrl?: string | null;
  iconPath?: string | null;
  fallback: TourIconName;
  className?: string;
  monochrome?: boolean;
}) {
  const [failedUrls, setFailedUrls] = useState<string[]>([]);
  const primary = typeof imageUrl === "string" && /^https:\/\//i.test(imageUrl) ? imageUrl : null;
  const local = cmsIconUrl(iconPath);
  const candidate =
    [primary, local].find(
      (url): url is string => Boolean(url && !failedUrls.includes(url)),
    ) ?? null;

  if (!candidate) {
    return <TourIcon name={fallback} className={className} />;
  }

  // Only route known local/API SVGs through RegistryIcon when monochrome; remote URLs use SmartImage.
  if (monochrome && candidate.startsWith("/") && candidate.includes(".svg")) {
    return (
      <RegistryIcon
        src={candidate}
        size="100%"
        className={`inline-block transition-colors duration-200 motion-reduce:transition-none ${className}`}
      />
    );
  }

  return (
    <SmartImage
      key={candidate}
      src={candidate}
      alt=""
      aria-hidden="true"
      className={`object-contain ${className}`}
      onError={() =>
        setFailedUrls((current) => (current.includes(candidate) ? current : [...current, candidate]))
      }
    />
  );
}
