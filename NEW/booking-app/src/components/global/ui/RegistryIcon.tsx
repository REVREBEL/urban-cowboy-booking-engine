"use client";

import type { CSSProperties, HTMLAttributes } from "react";
import {
  buildRegistryIconUrl,
  isSafeImageUrl,
  isSvgAsset,
} from "@lib/media/imageConfig";

export interface RegistryIconProps
  extends Omit<HTMLAttributes<HTMLSpanElement>, "children"> {
  /**
   * Marks the request as an authenticated admin preview (`adminPreview=1`) so
   * non-global icons in portfolio views bypass public shared edge caching.
   */
  adminPreview?: boolean;
  /** D1 `icons.id` primary key. Omit only when rendering a static `src` SVG. */
  iconId?: string | null;
  /** Accessible name. When omitted, the icon is treated as decorative (`aria-hidden="true"`). */
  label?: string;
  /**
   * Active property scope (`locations.id`) enforced against `icons.is_global`
   * and `icon_locations` by the Worker SVG delivery route.
   */
  locationId?: string | null;
  /** Optional scope revision counter/digest for composite availability versioning. */
  scopeRevision?: number | string | null;
  /** Rendered CSS square size (number in px or CSS length such as `"1.25rem"`). */
  size?: number | string;
  /** Optional static monochrome `/assets/*.svg` path when not loading from D1. */
  src?: string | null;
  /** Content SHA-256 hash (`icons.svg_hash`) for immutable edge caching. */
  svgHash?: string | null;
  /** Precomputed composite `{svg_hash}-{scope_rev}` version token from the API. */
  versionToken?: string | null;
}

function escapeCssUrl(url: string): string {
  return url.replace(/(["\\()])/g, "\\$1");
}

/**
 * Renders colorless D1 `icons` records (or monochrome static `/assets/*.svg`
 * icons) via CSS `mask-image` + `backgroundColor: "currentColor"` so icons
 * inherit tenant theme CSS tokens (`--foreground`, `--primary`, `--accent`)
 * without `dangerouslySetInnerHTML` XSS exposure or raster CDN transforms.
 */
export function RegistryIcon({
  iconId,
  svgHash,
  scopeRevision,
  versionToken,
  locationId,
  adminPreview = false,
  src,
  size = 20,
  label,
  className,
  style,
  "aria-label": ariaLabelProp,
  ...restProps
}: RegistryIconProps) {
  const candidateUrl = iconId?.trim()
    ? buildRegistryIconUrl(iconId, {
        adminPreview,
        locationId,
        scopeRevision,
        svgHash,
        versionToken,
      })
    : (src?.trim() ?? "");

  if (!isSafeImageUrl(candidateUrl) || !isSvgAsset(candidateUrl, { kind: "svg" })) {
    return null;
  }

  const resolvedSize = typeof size === "number" ? `${size}px` : size;
  const maskDeclaration = `url("${escapeCssUrl(candidateUrl)}") center / contain no-repeat`;
  const accessibleLabel = (label ?? ariaLabelProp)?.trim();

  const maskStyle: CSSProperties = {
    display: "inline-block",
    flexShrink: 0,
    width: resolvedSize,
    height: resolvedSize,
    backgroundColor: "currentColor",
    WebkitMask: maskDeclaration,
    mask: maskDeclaration,
    ...style,
  };

  if (accessibleLabel) {
    return (
      <span
        {...restProps}
        role="img"
        aria-label={accessibleLabel}
        className={className}
        style={maskStyle}
      />
    );
  }

  return (
    <span
      {...restProps}
      aria-hidden="true"
      className={className}
      style={maskStyle}
    />
  );
}
