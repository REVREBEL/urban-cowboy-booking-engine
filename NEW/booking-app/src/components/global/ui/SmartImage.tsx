"use client";

import type { ComponentPropsWithRef, ReactNode, SyntheticEvent } from "react";
import { createContext, useContext, useMemo, useState } from "react";
import {
  buildImageUrl,
  DEFAULT_IMAGE_CONFIG,
  DEFAULT_IMAGE_WIDTHS,
  type ImageConfig,
  isRemoteHttpUrl,
  isSafeImageUrl,
  isSvgAsset,
  mergeImageConfig,
  resolveResponsiveWidths,
} from "@lib/media/imageConfig";

const ImageConfigContext = createContext<ImageConfig>(DEFAULT_IMAGE_CONFIG);

export interface ImageConfigProviderProps {
  children: ReactNode;
  config?: ImageConfig;
}

/**
 * Provides the tenant's resolved `ImageConfig` once at the shell or layout
 * boundary so `<SmartImage />` never performs per-instance `app_settings`
 * network requests or double-downloads on mount.
 */
export function ImageConfigProvider({
  config = DEFAULT_IMAGE_CONFIG,
  children,
}: ImageConfigProviderProps) {
  return (
    <ImageConfigContext.Provider value={config}>
      {children}
    </ImageConfigContext.Provider>
  );
}

export function useImageConfig(): ImageConfig {
  return useContext(ImageConfigContext);
}

export type FailoverStageKind =
  | "transformed"
  | "original"
  | "fallback"
  | "placeholder";

interface CandidateStage {
  kind: FailoverStageKind;
  sizes?: string;
  src: string;
  srcSet?: string;
}

export type SmartImageProps = Omit<
  ComponentPropsWithRef<"img">,
  "src" | "srcSet"
> & {
  /**
   * Permits `blob:` and raster `data:image/*;base64,...` URLs strictly for
   * trusted local file upload previews (e.g. `MediaAssetPicker`).
   */
  allowLocalPreview?: boolean;
  /** Optional Squarespace/provider width formats (e.g. `["300w", "750w"]`). */
  availableFormats?: readonly string[] | null;
  /** Per-image config override merged cleanly on top of tenant `ImageConfig`. */
  config?: Partial<ImageConfig>;
  /** Phase 2 Worker/R2 versioned fallback URL (`/api/media/fallback/:id?v=:ver`). */
  fallbackSrc?: string | null;
  /** Optional asset kind (`"image"`, `"svg"`, `"icon"`) from D1 metadata. */
  kind?: string | null;
  /** Optional asset MIME type (`"image/jpeg"`, `"image/svg+xml"`) from D1. */
  mimeType?: string | null;
  /** Known intrinsic source pixel width to prevent upscaling requests. */
  originalWidth?: number | null;
  /** Static Cloudflare Worker `ASSETS` placeholder (`/images/placeholder.webp`). */
  placeholderSrc?: string | null;
  /** Responsive layout slot hint, e.g. `"(max-width: 640px) 100vw, 400px"`. */
  sizes?: string;
  /** Primary image URL (external CDN or local static `/assets/...` path). */
  src?: string | null;
  /** Ignored if passed via spread; `<SmartImage />` manages `srcSet` across failover stages. */
  srcSet?: string;
};

interface FailoverState {
  identity: string;
  stageIndex: number;
}

export function SmartImage({
  src,
  fallbackSrc,
  placeholderSrc,
  sizes = "(max-width: 640px) 100vw, 400px",
  config,
  mimeType,
  kind,
  originalWidth,
  availableFormats,
  allowLocalPreview = false,
  loading = "lazy",
  decoding = "async",
  onError,
  alt = "",
  srcSet: _ignoredCallerSrcSet,
  ...restProps
}: SmartImageProps) {
  const contextConfig = useImageConfig();
  const activeConfig = useMemo(
    () => mergeImageConfig(contextConfig, config),
    [contextConfig, config],
  );

  const primarySrc = isSafeImageUrl(src, { allowLocalPreview })
    ? src.trim()
    : null;
  const safeFallback = isSafeImageUrl(fallbackSrc) ? fallbackSrc.trim() : null;
  const safePlaceholder = isSafeImageUrl(placeholderSrc)
    ? placeholderSrc.trim()
    : null;

  const stages = useMemo<CandidateStage[]>(() => {
    const list: CandidateStage[] = [];
    const seenSingleUrls = new Set<string>();

    if (primarySrc) {
      const canAttemptTransform =
        activeConfig.provider !== "none" &&
        isRemoteHttpUrl(primarySrc) &&
        !isSvgAsset(primarySrc, { kind, mimeType });

      if (canAttemptTransform) {
        const requestedWidths =
          activeConfig.widths && activeConfig.widths.length > 0
            ? activeConfig.widths
            : DEFAULT_IMAGE_WIDTHS;

        const validWidths = resolveResponsiveWidths(
          requestedWidths,
          activeConfig.provider,
          { availableFormats, originalWidth },
        );

        if (validWidths.length > 0) {
          const builtCandidates = validWidths.map((w) => ({
            width: w,
            ...buildImageUrl(primarySrc, w, activeConfig, {
              availableFormats,
              isLocalDev: activeConfig.isLocalDev,
              kind,
              mimeType,
              originalWidth,
            }),
          }));

          const transformedCandidates = builtCandidates.filter(
            (item) => item.transformed,
          );

          if (transformedCandidates.length > 0) {
            const midCandidate =
              transformedCandidates[
                Math.floor(transformedCandidates.length / 2)
              ];
            const srcSetValue =
              transformedCandidates.length > 1
                ? transformedCandidates
                    .map((item) => `${item.url} ${item.width}w`)
                    .join(", ")
                : undefined;

            list.push({
              kind: "transformed",
              src: midCandidate.url,
              srcSet: srcSetValue,
              sizes: srcSetValue ? sizes : undefined,
            });
            if (!srcSetValue) {
              seenSingleUrls.add(midCandidate.url);
            }
          }
        }
      }

      if (!seenSingleUrls.has(primarySrc)) {
        list.push({
          kind: "original",
          src: primarySrc,
        });
        seenSingleUrls.add(primarySrc);
      }
    }

    if (safeFallback && !seenSingleUrls.has(safeFallback)) {
      list.push({
        kind: "fallback",
        src: safeFallback,
      });
      seenSingleUrls.add(safeFallback);
    }

    if (safePlaceholder && !seenSingleUrls.has(safePlaceholder)) {
      list.push({
        kind: "placeholder",
        src: safePlaceholder,
      });
      seenSingleUrls.add(safePlaceholder);
    }

    return list;
  }, [
    activeConfig,
    availableFormats,
    kind,
    mimeType,
    originalWidth,
    primarySrc,
    safeFallback,
    safePlaceholder,
    sizes,
  ]);

  /**
   * Deterministic identity derived from every resolved candidate URL/srcSet and
   * transformation setting so changing provider, quality, widths, Cloudinary
   * account, local-dev flag, or image URLs immediately resets failover state.
   */
  const failoverIdentity = useMemo(() => {
    const configSignature = [
      activeConfig.provider,
      activeConfig.quality ?? 80,
      (activeConfig.widths ?? DEFAULT_IMAGE_WIDTHS).join(","),
      activeConfig.cloudinaryCloudName ?? "",
      activeConfig.isLocalDev ? "local" : "edge",
      originalWidth ?? "",
      (availableFormats ?? []).join(","),
      allowLocalPreview ? "preview" : "strict",
    ].join("::");

    const stageSignature = stages
      .map(
        (stage) =>
          `${stage.kind}:${stage.src}|${stage.srcSet ?? ""}|${stage.sizes ?? ""}`,
      )
      .join("||");

    return `${configSignature}##${stageSignature}`;
  }, [
    activeConfig,
    allowLocalPreview,
    availableFormats,
    originalWidth,
    stages,
  ]);

  const [failoverState, setFailoverState] = useState<FailoverState>(() => ({
    identity: failoverIdentity,
    stageIndex: 0,
  }));

  const activeStageIndex =
    failoverState.identity === failoverIdentity ? failoverState.stageIndex : 0;

  if (stages.length === 0) {
    return null;
  }

  const currentStage =
    stages[Math.min(activeStageIndex, stages.length - 1)] ?? stages[0];

  const handleError = (event: SyntheticEvent<HTMLImageElement, Event>) => {
    const nextIndex = activeStageIndex + 1;
    if (nextIndex < stages.length) {
      setFailoverState({
        identity: failoverIdentity,
        stageIndex: nextIndex,
      });
      return;
    }
    onError?.(event);
  };

  return (
    <img
      {...restProps}
      src={currentStage.src}
      srcSet={currentStage.srcSet}
      sizes={currentStage.sizes}
      alt={alt}
      loading={loading}
      decoding={decoding}
      onError={handleError}
    />
  );
}
