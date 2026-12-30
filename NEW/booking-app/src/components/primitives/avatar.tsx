import * as React from "react";
import { Avatar as BaseAvatar } from "@base-ui/react/avatar";
import { IconUser } from "@tabler/icons-react";

export type AvatarSize = "xs" | "sm" | "md" | "lg" | "xl";

export type AvatarShape = "circle" | "rounded" | "square";

export type AvatarColor = "muted" | "primary" | "secondary" | "light" | "dark";

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: "size-6 text-(length:--text-xxs)",
  sm: "size-8 text-(length:--text-xs)",
  md: "size-10 text-(length:--text-sm)",
  lg: "size-12 text-(length:--text-base)",
  xl: "size-16 text-(length:--text-lg)",
};

const SHAPE_CLASSES: Record<AvatarShape, string> = {
  circle: "rounded-full",
  rounded: "rounded-card-sm",
  square: "rounded-hairline",
};

const COLOR_CLASSES: Record<AvatarColor, string> = {
  muted: "bg-muted text-(--bk-muted-foreground) border-border",
  primary: "primary bg-(--_ctrl-bg) text-(--_ctrl-fg) border-(--_ctrl-border)",
  secondary: "secondary bg-(--_ctrl-bg) text-(--_ctrl-fg) border-(--_ctrl-border)",
  light: "control-color-light bg-(--_ctrl-bg) text-(--_ctrl-fg) border-(--_ctrl-border)",
  dark: "control-color-dark bg-(--_ctrl-bg) text-(--_ctrl-fg) border-(--_ctrl-border)",
};

const BASE_ROOT_CLASSES =
  "relative inline-flex shrink-0 items-center justify-center overflow-hidden border-(length:--bk-input-border-width) select-none shadow-2xs";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] ?? ""}${words[words.length - 1][0] ?? ""}`.toUpperCase();
}

export interface AvatarProps extends Omit<BaseAvatar.Root.Props, "color"> {
  src?: string;
  alt?: string;
  fallback?: React.ReactNode;
  delay?: number;
  loading?: "eager" | "lazy";
  keepMounted?: boolean;
  onLoadingStatusChange?: BaseAvatar.Image.Props["onLoadingStatusChange"];
  size?: AvatarSize;
  shape?: AvatarShape;
  color?: AvatarColor;
  imageClassName?: BaseAvatar.Image.Props["className"];
  fallbackClassName?: BaseAvatar.Fallback.Props["className"];
}

export function Avatar({
  src,
  alt,
  fallback,
  delay = 0,
  loading,
  keepMounted = false,
  onLoadingStatusChange,
  size = "md",
  shape = "circle",
  color = "muted",
  imageClassName,
  fallbackClassName,
  className,
  children,
  ...props
}: AvatarProps) {
  const rootBaseClasses = joinClasses(
    BASE_ROOT_CLASSES,
    SIZE_CLASSES[size],
    SHAPE_CLASSES[shape],
    COLOR_CLASSES[color],
  );

  const resolvedClassName: BaseAvatar.Root.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(rootBaseClasses, className(state))
      : joinClasses(rootBaseClasses, className);

  const resolvedFallback =
    fallback ??
    (alt ? (
      getInitials(alt)
    ) : (
      <IconUser data-slot="icon" aria-hidden="true" className="size-1/2 opacity-75" />
    ));

  const resolvedImageClassName: BaseAvatar.Image.Props["className"] =
    typeof imageClassName === "function"
      ? (state) =>
          joinClasses(
            "size-full object-cover data-[loading]:invisible data-[error]:invisible",
            imageClassName(state),
          )
      : joinClasses(
          "size-full object-cover data-[loading]:invisible data-[error]:invisible",
          imageClassName,
        );

  const resolvedFallbackClassName: BaseAvatar.Fallback.Props["className"] =
    typeof fallbackClassName === "function"
      ? (state) =>
          joinClasses(
            "flex size-full items-center justify-center font-label font-medium uppercase leading-none",
            fallbackClassName(state),
          )
      : joinClasses(
          "flex size-full items-center justify-center font-label font-medium uppercase leading-none",
          fallbackClassName,
        );

  return (
    <BaseAvatar.Root
      data-slot="avatar"
      data-size={size}
      data-shape={shape}
      data-color={color}
      className={resolvedClassName}
      {...props}
    >
      {children ?? (
        <>
          {src ? (
            <BaseAvatar.Image
              src={src}
              alt={alt ?? ""}
              loading={loading}
              keepMounted={keepMounted}
              onLoadingStatusChange={onLoadingStatusChange}
              data-slot="avatar-image"
              className={resolvedImageClassName}
            />
          ) : null}
          <BaseAvatar.Fallback
            delay={delay}
            data-slot="avatar-fallback"
            className={resolvedFallbackClassName}
          >
            {resolvedFallback}
          </BaseAvatar.Fallback>
        </>
      )}
    </BaseAvatar.Root>
  );
}

export const AvatarRoot = BaseAvatar.Root;
export const AvatarImage = BaseAvatar.Image;
export const AvatarFallback = BaseAvatar.Fallback;

Avatar.displayName = "Avatar";
