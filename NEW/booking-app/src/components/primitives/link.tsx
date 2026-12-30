import * as React from "react";
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { IconExternalLink } from "@tabler/icons-react";

export type LinkVariant = "inline" | "standalone" | "muted" | "nav";

export type LinkSize = "inherit" | "xs" | "sm" | "default" | "md" | "lg";

const VARIANT_CLASSES: Record<LinkVariant, string> = {
  inline:
    "text-primary underline decoration-primary/45 underline-offset-4 hover:decoration-current",
  standalone:
    "text-foreground no-underline underline-offset-4 hover:underline",
  muted:
    "text-(--bk-muted-foreground) no-underline underline-offset-4 hover:text-foreground hover:underline",
  nav:
    "font-label text-foreground no-underline hover:text-primary",
};

const SIZE_CLASSES: Record<LinkSize, string> = {
  inherit: "",
  xs: "text-xs",
  sm: "text-sm",
  default: "text-base",
  md: "text-md",
  lg: "text-lg",
};

const BASE_CLASSES =
  "inline-flex items-center gap-1.5 font-body transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 rounded-hairline [&_svg]:pointer-events-none [&_svg]:shrink-0";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface LinkProps extends useRender.ComponentProps<"a"> {
  variant?: LinkVariant;
  size?: LinkSize;
  external?: boolean;
  showExternalIcon?: boolean;
  disabled?: boolean;
  leadingIcon?: React.ReactNode;
  trailingIcon?: React.ReactNode;
}

export function Link({
  variant = "inline",
  size = "inherit",
  external = false,
  showExternalIcon = false,
  disabled = false,
  leadingIcon,
  trailingIcon,
  children,
  className,
  target,
  rel,
  tabIndex,
  onClick,
  render,
  ...props
}: LinkProps) {
  const resolvedTarget = target ?? (external ? "_blank" : undefined);
  const resolvedRel =
    rel ?? (external || resolvedTarget === "_blank" ? "noopener noreferrer" : undefined);

  const handleClick: React.MouseEventHandler<HTMLAnchorElement> = (event) => {
    if (disabled) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    onClick?.(event);
  };

  const resolvedTrailingIcon =
    trailingIcon ??
    (external && showExternalIcon ? (
      <IconExternalLink
        data-slot="icon"
        aria-hidden="true"
        className="size-3.5 opacity-75"
      />
    ) : null);

  const linkClasses = joinClasses(
    BASE_CLASSES,
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    disabled && "pointer-events-none cursor-not-allowed opacity-55",
    className,
  );

  const defaultProps: useRender.ElementProps<"a"> = {
    className: linkClasses,
    target: resolvedTarget,
    rel: resolvedRel,
    tabIndex: disabled ? -1 : tabIndex,
    "aria-disabled": disabled || undefined,
    onClick: handleClick,
    children: (
      <>
        {leadingIcon ? (
          <span data-slot="icon" aria-hidden="true" className="inline-flex shrink-0 items-center">
            {leadingIcon}
          </span>
        ) : null}
        {children}
        {resolvedTrailingIcon ? (
          <span data-slot="icon" aria-hidden="true" className="inline-flex shrink-0 items-center">
            {resolvedTrailingIcon}
          </span>
        ) : null}
      </>
    ),
  };

  return useRender({
    defaultTagName: "a",
    render,
    state: {
      variant,
      disabled,
    },
    props: mergeProps<"a">(defaultProps, {
      "data-slot": "link",
      ...props,
    } as useRender.ElementProps<"a">),
  });
}

Link.displayName = "Link";
