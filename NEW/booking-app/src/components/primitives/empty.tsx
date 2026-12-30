import * as React from "react";
import { IconInbox } from "@tabler/icons-react";

export type EmptySize = "sm" | "md" | "lg";

export type EmptyVariant = "default" | "dashed" | "ghost";

const SIZE_CLASSES: Record<EmptySize, string> = {
  sm: "px-(--bk-card-plr-compact) py-(--bk-section-gap) gap-3",
  md: "px-(--bk-card-plr) py-(--bk-card-ptb) gap-4",
  lg: "px-(--bk-card-plr) py-(--bk-section-major-gap) gap-5",
};

const MEDIA_SIZE_CLASSES: Record<EmptySize, string> = {
  sm: "size-9 [&_svg]:size-4",
  md: "size-11 [&_svg]:size-5",
  lg: "size-14 [&_svg]:size-6",
};

const TITLE_SIZE_CLASSES: Record<EmptySize, string> = {
  sm: "text-(length:--bk-heading-font-size-xs)",
  md: "text-(length:--bk-heading-font-size-sm)",
  lg: "text-(length:--bk-heading-font-size-base)",
};

const DESCRIPTION_SIZE_CLASSES: Record<EmptySize, string> = {
  sm: "text-(length:--text-xs)",
  md: "text-(length:--text-sm)",
  lg: "text-(length:--text-base)",
};

const VARIANT_CLASSES: Record<EmptyVariant, string> = {
  default:
    "rounded-card border-(length:--bk-card-border-width) border-solid border-(--bk-border) bg-card text-card-foreground shadow-2xs",
  dashed:
    "rounded-card border-(length:--bk-card-border-width) border-dashed border-(--bk-border) bg-card/50 text-foreground",
  ghost: "rounded-card border-transparent bg-transparent text-foreground",
};

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface EmptyProps extends Omit<React.ComponentPropsWithoutRef<"div">, "title"> {
  size?: EmptySize;
  variant?: EmptyVariant;
  icon?: React.ReactNode | null;
  title?: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
}

export function Empty({
  size = "md",
  variant = "dashed",
  icon,
  title,
  description,
  action,
  className,
  children,
  ...props
}: EmptyProps) {
  const resolvedIcon =
    icon === undefined ? <IconInbox data-slot="icon" aria-hidden="true" /> : icon;

  return (
    <div
      data-slot="empty"
      data-size={size}
      data-variant={variant}
      className={joinClasses(
        "group/empty flex w-full flex-col items-center justify-center text-center",
        SIZE_CLASSES[size],
        VARIANT_CLASSES[variant],
        className,
      )}
      {...props}
    >
      {children ?? (
        <>
          <EmptyHeader>
            {resolvedIcon ? (
              <EmptyMedia className={MEDIA_SIZE_CLASSES[size]}>{resolvedIcon}</EmptyMedia>
            ) : null}
            {title ? <EmptyTitle className={TITLE_SIZE_CLASSES[size]}>{title}</EmptyTitle> : null}
            {description ? (
              <EmptyDescription className={DESCRIPTION_SIZE_CLASSES[size]}>
                {description}
              </EmptyDescription>
            ) : null}
          </EmptyHeader>
          {action ? <EmptyContent>{action}</EmptyContent> : null}
        </>
      )}
    </div>
  );
}

export interface EmptyHeaderProps extends React.ComponentPropsWithoutRef<"div"> {}

export function EmptyHeader({ className, ...props }: EmptyHeaderProps) {
  return (
    <div
      data-slot="empty-header"
      className={joinClasses("flex max-w-md flex-col items-center gap-2", className)}
      {...props}
    />
  );
}

export interface EmptyMediaProps extends React.ComponentPropsWithoutRef<"div"> {}

export function EmptyMedia({ className, ...props }: EmptyMediaProps) {
  return (
    <div
      data-slot="empty-media"
      className={joinClasses(
        "inline-flex size-11 shrink-0 items-center justify-center rounded-card-sm border-(length:--bk-input-border-width) border-(--bk-border) bg-muted text-(--bk-muted-foreground) [&_svg]:size-5",
        className,
      )}
      {...props}
    />
  );
}

export interface EmptyTitleProps extends React.ComponentPropsWithoutRef<"h3"> {}

export function EmptyTitle({ className, ...props }: EmptyTitleProps) {
  return (
    <h3
      data-slot="empty-title"
      className={joinClasses(
        "font-headline text-(length:--bk-heading-font-size-sm) font-semibold text-foreground",
        className,
      )}
      {...props}
    />
  );
}

export interface EmptyDescriptionProps extends React.ComponentPropsWithoutRef<"p"> {}

export function EmptyDescription({ className, ...props }: EmptyDescriptionProps) {
  return (
    <p
      data-slot="empty-description"
      className={joinClasses(
        "font-body text-(length:--text-sm) leading-relaxed text-(--bk-muted-foreground)",
        className,
      )}
      {...props}
    />
  );
}

export interface EmptyContentProps extends React.ComponentPropsWithoutRef<"div"> {}

export function EmptyContent({ className, ...props }: EmptyContentProps) {
  return (
    <div
      data-slot="empty-content"
      className={joinClasses("flex flex-wrap items-center justify-center gap-2", className)}
      {...props}
    />
  );
}

Empty.displayName = "Empty";
EmptyHeader.displayName = "EmptyHeader";
EmptyMedia.displayName = "EmptyMedia";
EmptyTitle.displayName = "EmptyTitle";
EmptyDescription.displayName = "EmptyDescription";
EmptyContent.displayName = "EmptyContent";
