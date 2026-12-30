import * as React from "react";
import { Radio as BaseRadio } from "@base-ui/react/radio";

export type RadioSize = "sm" | "md" | "lg";

export type RadioColor = "primary" | "secondary" | "light" | "dark";

const SIZE_CLASSES: Record<RadioSize, string> = {
  sm: "radio-sm",
  md: "radio-md",
  lg: "radio-lg",
};

const COLOR_CLASSES: Record<RadioColor, string> = {
  primary: "primary",
  secondary: "secondary",
  light: "control-color-light",
  dark: "control-color-dark",
};

const BASE_ROOT_CLASSES =
  "radio-control inline-flex shrink-0 cursor-pointer items-center justify-center";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface RadioProps extends Omit<BaseRadio.Root.Props, "children" | "color"> {
  size?: RadioSize;
  color?: RadioColor;
  label?: React.ReactNode;
  description?: React.ReactNode;
  containerClassName?: string;
}

export function Radio({
  size,
  color,
  label,
  description,
  containerClassName,
  className,
  ...props
}: RadioProps) {
  const generatedId = React.useId();
  const descriptionId = description ? `${generatedId}-description` : undefined;

  const rootBaseClasses = joinClasses(
    BASE_ROOT_CLASSES,
    size && SIZE_CLASSES[size],
    color && COLOR_CLASSES[color],
  );

  const resolvedClassName: BaseRadio.Root.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(rootBaseClasses, className(state))
      : joinClasses(rootBaseClasses, className);

  const radioControl = (
    <BaseRadio.Root
      data-slot="radio"
      data-size={size}
      data-color={color}
      aria-describedby={descriptionId ?? props["aria-describedby"]}
      className={resolvedClassName}
      {...props}
    >
      <BaseRadio.Indicator
        data-slot="radio-indicator"
        className="flex items-center justify-center data-[unchecked]:hidden"
      >
        <span aria-hidden="true" className="radio-dot block" />
      </BaseRadio.Indicator>
    </BaseRadio.Root>
  );

  if (!label && !description) {
    return radioControl;
  }

  return (
    <label
      data-slot="radio-item"
      data-size={size}
      data-color={color}
      className={joinClasses(
        "inline-flex items-start gap-2.5 select-none",
        size && SIZE_CLASSES[size],
        color && COLOR_CLASSES[color],
        props.disabled ? "cursor-not-allowed opacity-55" : "cursor-pointer",
        containerClassName,
      )}
    >
      <span className="mt-0.5 inline-flex">{radioControl}</span>
      <span className="flex flex-col gap-0.5">
        {label ? (
          <span
            data-slot="label"
            className="radio-label font-medium text-foreground"
          >
            {label}
          </span>
        ) : null}
        {description ? (
          <span
            id={descriptionId}
            data-slot="description"
            className="radio-description text-(--bk-muted-foreground)"
          >
            {description}
          </span>
        ) : null}
      </span>
    </label>
  );
}

Radio.displayName = "Radio";
