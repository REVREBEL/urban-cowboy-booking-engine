import * as React from "react";
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";

export type CardVariant = "default" | "elevated" | "outlined" | "muted" | "ghost";

export type CardPadding = "none" | "compact" | "default";

export type CardRadius = "xs" | "sm" | "default" | "md" | "lg" | "xl";

const VARIANT_CLASSES: Record<CardVariant, string> = {
  default:
    "bg-card text-card-foreground border-(length:--bk-card-border-width) border-(--bk-border) shadow-card",
  elevated:
    "bg-card text-card-foreground border-(length:--bk-card-border-width) border-(--bk-border) shadow-float",
  outlined:
    "bg-background text-foreground border-(length:--bk-card-border-width) border-(--bk-border) shadow-none",
  muted:
    "bg-muted text-foreground border-(length:--bk-card-border-width) border-(--bk-border) shadow-none",
  ghost: "bg-transparent text-foreground border-transparent shadow-none",
};

const PADDING_CLASSES: Record<CardPadding, string> = {
  none: "p-0 gap-0",
  compact: "py-(--bk-card-ptb-compact) gap-(--bk-form-label-gap)",
  default: "py-(--bk-card-ptb) gap-(--bk-section-gap)",
};

const RADIUS_CLASSES: Record<CardRadius, string> = {
  xs: "rounded-card-xs",
  sm: "rounded-card-sm",
  default: "rounded-card",
  md: "rounded-card-md",
  lg: "rounded-card-lg",
  xl: "rounded-card-xl",
};

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface CardProps extends useRender.ComponentProps<"div"> {
  variant?: CardVariant;
  padding?: CardPadding;
  radius?: CardRadius;
  interactive?: boolean;
}

export function Card({
  variant = "default",
  padding = "default",
  radius = "default",
  interactive = false,
  className,
  render,
  ...props
}: CardProps) {
  const cardClasses = joinClasses(
    "group/card flex flex-col",
    VARIANT_CLASSES[variant],
    PADDING_CLASSES[padding],
    RADIUS_CLASSES[radius],
    interactive &&
      "cursor-pointer transition-[box-shadow,border-color] duration-150 hover:shadow-float",
    className,
  );

  return useRender({
    defaultTagName: "div",
    render,
    props: mergeProps<"div">(
      { className: cardClasses },
      {
        ...{ "data-slot": "card" },
        ...{ "data-variant": variant },
        ...{ "data-padding": padding },
        ...props,
      },
    ),
  });
}

export interface CardHeaderProps extends React.ComponentPropsWithoutRef<"div"> {}

export function CardHeader({ className, ...props }: CardHeaderProps) {
  return (
    <div
      data-slot="card-header"
      className={joinClasses(
        "@container/card-header grid auto-rows-min grid-rows-[auto_auto] items-start gap-1.5 group-data-[padding=default]/card:px-(--bk-card-plr) group-data-[padding=compact]/card:px-(--bk-card-plr-compact) has-data-[slot=card-action]:grid-cols-[1fr_auto]",
        className,
      )}
      {...props}
    />
  );
}

export interface CardTitleProps extends useRender.ComponentProps<"h3"> {}

export function CardTitle({ className, render, ...props }: CardTitleProps) {
  return useRender({
    defaultTagName: "h3",
    render,
    props: mergeProps<"h3">(
      {
        className: joinClasses(
          "font-headline text-(length:--bk-heading-font-size-sm) font-semibold leading-snug text-card-foreground",
          className,
        ),
      },
      {
        ...{ "data-slot": "card-title" },
        ...props,
      },
    ),
  });
}

export interface CardDescriptionProps extends React.ComponentPropsWithoutRef<"p"> {}

export function CardDescription({ className, ...props }: CardDescriptionProps) {
  return (
    <p
      data-slot="card-description"
      className={joinClasses("font-body text-(length:--text-sm) text-(--bk-muted-foreground)", className)}
      {...props}
    />
  );
}

export interface CardActionProps extends React.ComponentPropsWithoutRef<"div"> {}

export function CardAction({ className, ...props }: CardActionProps) {
  return (
    <div
      data-slot="card-action"
      className={joinClasses(
        "col-start-2 row-span-2 row-start-1 self-start justify-self-end",
        className,
      )}
      {...props}
    />
  );
}

export interface CardContentProps extends React.ComponentPropsWithoutRef<"div"> {}

export function CardContent({ className, ...props }: CardContentProps) {
  return (
    <div
      data-slot="card-content"
      className={joinClasses(
        "group-data-[padding=default]/card:px-(--bk-card-plr) group-data-[padding=compact]/card:px-(--bk-card-plr-compact)",
        className,
      )}
      {...props}
    />
  );
}

export interface CardFooterProps extends React.ComponentPropsWithoutRef<"div"> {}

export function CardFooter({ className, ...props }: CardFooterProps) {
  return (
    <div
      data-slot="card-footer"
      className={joinClasses(
        "flex items-center gap-2 group-data-[padding=default]/card:px-(--bk-card-plr) group-data-[padding=compact]/card:px-(--bk-card-plr-compact)",
        className,
      )}
      {...props}
    />
  );
}

export interface CardMediaProps extends React.ComponentPropsWithoutRef<"div"> {}

export function CardMedia({ className, ...props }: CardMediaProps) {
  return (
    <div
      data-slot="card-media"
      className={joinClasses("overflow-hidden rounded-card-media", className)}
      {...props}
    />
  );
}

Card.displayName = "Card";
CardHeader.displayName = "CardHeader";
CardTitle.displayName = "CardTitle";
CardDescription.displayName = "CardDescription";
CardAction.displayName = "CardAction";
CardContent.displayName = "CardContent";
CardFooter.displayName = "CardFooter";
CardMedia.displayName = "CardMedia";
