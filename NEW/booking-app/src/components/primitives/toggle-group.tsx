import * as React from "react";
import { Toggle as BaseToggle } from "@base-ui/react/toggle";
import { ToggleGroup as BaseToggleGroup } from "@base-ui/react/toggle-group";

export type ToggleGroupStyle = "outline" | "pill-outline" | "translucent" | "transparent" | "filled";

export type ToggleGroupSize = "xs" | "sm" | "default" | "md" | "lg" | "xl";

export type ToggleGroupColor = "primary" | "secondary";

const STYLE_CLASSES: Record<ToggleGroupStyle, string> = {
  outline:
    "control-outline data-[pressed]:bg-(--_ctrl-bg) data-[pressed]:text-(--_ctrl-fg) data-[pressed]:border-(--_ctrl-bg) data-[pressed]:hover:bg-[color-mix(in_oklch,var(--_ctrl-bg)_85%,var(--_ctrl-border))]",
  "pill-outline":
    "control-pill-outline data-[pressed]:bg-(--_ctrl-bg) data-[pressed]:text-(--_ctrl-fg) data-[pressed]:border-(--_ctrl-bg) data-[pressed]:hover:bg-[color-mix(in_oklch,var(--_ctrl-bg)_85%,var(--_ctrl-border))]",
  translucent:
    "control-translucent data-[pressed]:bg-(--_ctrl-bg) data-[pressed]:text-(--_ctrl-fg) data-[pressed]:border-(--_ctrl-bg) data-[pressed]:hover:bg-[color-mix(in_oklch,var(--_ctrl-bg)_85%,var(--_ctrl-border))]",
  transparent:
    "control-transparent data-[pressed]:bg-(--_ctrl-muted) data-[pressed]:text-(--_ctrl-bg)",
  filled:
    "control-filled data-[pressed]:ring-2 data-[pressed]:ring-(--_ctrl-ring-filled,var(--ring)) data-[pressed]:ring-offset-2",
};

const SIZE_CLASSES: Record<ToggleGroupSize, string> = {
  xs: "btn-xs",
  sm: "btn-sm",
  default: "btn",
  md: "btn-md",
  lg: "btn-lg",
  xl: "btn-xl",
};

const COLOR_CLASSES: Record<ToggleGroupColor, string> = {
  primary: "primary",
  secondary: "secondary",
};

const ITEM_BASE_CLASSES =
  "inline-flex shrink-0 cursor-pointer select-none items-center justify-center gap-2 whitespace-nowrap transition-[background-color,border-color,color,box-shadow,opacity] duration-150 [&_svg]:pointer-events-none [&_svg]:shrink-0 group-data-[attached=true]/toggle-group:rounded-none group-data-[attached=true]/toggle-group:first:rounded-l-button group-data-[attached=true]/toggle-group:last:rounded-r-button group-data-[attached=true]/toggle-group:not-first:-ml-px group-data-[orientation=vertical]/toggle-group:group-data-[attached=true]/toggle-group:first:rounded-t-button group-data-[orientation=vertical]/toggle-group:group-data-[attached=true]/toggle-group:first:rounded-bl-none group-data-[orientation=vertical]/toggle-group:group-data-[attached=true]/toggle-group:last:rounded-b-button group-data-[orientation=vertical]/toggle-group:group-data-[attached=true]/toggle-group:last:rounded-tr-none group-data-[orientation=vertical]/toggle-group:group-data-[attached=true]/toggle-group:not-first:ml-0 group-data-[orientation=vertical]/toggle-group:group-data-[attached=true]/toggle-group:not-first:-mt-px";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

interface ToggleGroupContextValue {
  variant: ToggleGroupStyle;
  size: ToggleGroupSize;
  color: ToggleGroupColor;
  rounded: boolean;
}

const ToggleGroupContext = React.createContext<ToggleGroupContextValue>({
  variant: "outline",
  size: "default",
  color: "primary",
  rounded: false,
});

export interface ToggleGroupProps extends Omit<BaseToggleGroup.Props, "color"> {
  variant?: ToggleGroupStyle;
  buttonStyle?: ToggleGroupStyle;
  size?: ToggleGroupSize;
  color?: ToggleGroupColor;
  rounded?: boolean;
  attached?: boolean;
}

export function ToggleGroup({
  variant,
  buttonStyle,
  size = "default",
  color = "primary",
  rounded = false,
  attached = false,
  orientation = "horizontal",
  className,
  children,
  ...props
}: ToggleGroupProps) {
  const resolvedVariant = buttonStyle ?? variant ?? "outline";

  const baseClasses = joinClasses(
    "group/toggle-group inline-flex",
    orientation === "vertical" ? "flex-col items-stretch" : "flex-row items-center",
    !attached && "gap-1.5",
  );

  const resolvedClassName: BaseToggleGroup.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  const ctxValue = React.useMemo(
    () => ({ variant: resolvedVariant, size, color, rounded }),
    [resolvedVariant, size, color, rounded],
  );

  return (
    <ToggleGroupContext.Provider value={ctxValue}>
      <BaseToggleGroup
        data-slot="toggle-group"
        data-orientation={orientation}
        data-attached={attached ? "true" : undefined}
        data-variant={resolvedVariant}
        data-size={size}
        data-color={color}
        orientation={orientation}
        className={resolvedClassName}
        {...props}
      >
        {children}
      </BaseToggleGroup>
    </ToggleGroupContext.Provider>
  );
}

export interface ToggleGroupItemProps extends Omit<BaseToggle.Props, "color"> {
  variant?: ToggleGroupStyle;
  buttonStyle?: ToggleGroupStyle;
  size?: ToggleGroupSize;
  color?: ToggleGroupColor;
  rounded?: boolean;
  iconOnly?: boolean;
}

export function ToggleGroupItem({
  variant,
  buttonStyle,
  size,
  color,
  rounded,
  iconOnly = false,
  className,
  ...props
}: ToggleGroupItemProps) {
  const ctx = React.useContext(ToggleGroupContext);
  const resolvedVariant = buttonStyle ?? variant ?? ctx.variant;
  const resolvedSize = size ?? ctx.size;
  const resolvedColor = color ?? ctx.color;
  const resolvedRounded = rounded ?? ctx.rounded;

  const baseClasses = joinClasses(
    ITEM_BASE_CLASSES,
    STYLE_CLASSES[resolvedVariant],
    SIZE_CLASSES[resolvedSize],
    COLOR_CLASSES[resolvedColor],
    resolvedRounded && "btn-rounded",
    iconOnly && "p-(--bk-button-icon-padding)! aspect-square",
  );

  const resolvedClassName: BaseToggle.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseToggle
      data-slot="toggle-group-item"
      data-variant={resolvedVariant}
      data-size={resolvedSize}
      data-color={resolvedColor}
      className={resolvedClassName}
      {...props}
    />
  );
}

ToggleGroup.displayName = "ToggleGroup";
ToggleGroupItem.displayName = "ToggleGroupItem";
