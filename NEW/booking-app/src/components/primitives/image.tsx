import * as React from "react";
import { IconPhotoOff } from "@tabler/icons-react";

export type ImageFit = "cover" | "contain" | "fill" | "none" | "scale-down";

export type ImageRadius =
  | "none"
  | "xs"
  | "sm"
  | "default"
  | "md"
  | "lg"
  | "xl"
  | "media"
  | "full";

const FIT_CLASSES: Record<ImageFit, string> = {
  cover: "object-cover",
  contain: "object-contain",
  fill: "object-fill",
  none: "object-none",
  "scale-down": "object-scale-down",
};

const RADIUS_CLASSES: Record<ImageRadius, string> = {
  none: "rounded-none",
  xs: "rounded-card-xs",
  sm: "rounded-card-sm",
  default: "rounded-card",
  md: "rounded-card-md",
  lg: "rounded-card-lg",
  xl: "rounded-card-xl",
  media: "rounded-card-media",
  full: "rounded-full",
};

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface ImageProps extends Omit<React.ComponentPropsWithoutRef<"img">, "alt"> {
  alt: string;
  fallbackSrc?: string;
  fallback?: React.ReactNode;
  ratio?: number | string;
  fit?: ImageFit;
  radius?: ImageRadius;
  caption?: React.ReactNode;
  containerClassName?: string;
}

export function Image({
  src,
  alt,
  fallbackSrc,
  fallback,
  ratio,
  fit = "cover",
  radius = "default",
  caption,
  loading = "lazy",
  containerClassName,
  className,
  style,
  onError,
  ...props
}: ImageProps) {
  const [activeSrc, setActiveSrc] = React.useState<string | undefined>(src);
  const [hasFailed, setHasFailed] = React.useState<boolean>(!src);

  React.useEffect(() => {
    setActiveSrc(src);
    setHasFailed(!src);
  }, [src]);

  const handleError: React.ReactEventHandler<HTMLImageElement> = (event) => {
    if (fallbackSrc && activeSrc !== fallbackSrc) {
      setActiveSrc(fallbackSrc);
    } else {
      setHasFailed(true);
    }
    onError?.(event);
  };

  const frameStyle: React.CSSProperties | undefined =
    ratio !== undefined ? { aspectRatio: String(ratio) } : undefined;

  const frame = (
    <div
      data-slot="image-frame"
      data-radius={radius}
      style={frameStyle}
      className={joinClasses(
        "relative overflow-hidden bg-muted",
        RADIUS_CLASSES[radius],
        ratio !== undefined && "w-full",
        !caption && containerClassName,
      )}
    >
      {hasFailed || !activeSrc ? (
        <div
          role={alt ? "img" : undefined}
          aria-label={alt || undefined}
          data-slot="image-fallback"
          className="flex size-full min-h-24 items-center justify-center p-4 text-(--bk-muted-foreground)"
        >
          {fallback ?? (
            <IconPhotoOff data-slot="icon" aria-hidden="true" className="size-6 opacity-70" />
          )}
        </div>
      ) : (
        <img
          src={activeSrc}
          alt={alt}
          loading={loading}
          onError={handleError}
          data-slot="image"
          style={style}
          className={joinClasses(
            "block size-full",
            FIT_CLASSES[fit],
            className,
          )}
          {...props}
        />
      )}
    </div>
  );

  if (!caption) {
    return frame;
  }

  return (
    <figure
      data-slot="image-figure"
      className={joinClasses("flex flex-col gap-2", containerClassName)}
    >
      {frame}
      <figcaption
        data-slot="image-caption"
        className="font-body text-(length:--text-xs) text-(--bk-muted-foreground)"
      >
        {caption}
      </figcaption>
    </figure>
  );
}

Image.displayName = "Image";
