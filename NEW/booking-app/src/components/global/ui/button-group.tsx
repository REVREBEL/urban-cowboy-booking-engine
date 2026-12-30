import * as React from "react";
import { Separator } from "@components/primitives";

export type ButtonGroupOrientation = "horizontal" | "vertical";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface ButtonGroupProps extends React.ComponentPropsWithoutRef<"div"> {
  orientation?: ButtonGroupOrientation;
  attached?: boolean;
}

export function ButtonGroup({
  orientation = "horizontal",
  attached = true,
  className,
  ...props
}: ButtonGroupProps) {
  return (
    <div
      role="group"
      data-slot="button-group"
      data-orientation={orientation}
      data-attached={attached ? "true" : undefined}
      className={joinClasses(
        "group/button-group inline-flex w-fit items-stretch",
        orientation === "vertical" ? "flex-col" : "flex-row",
        !attached && "gap-2",
        attached &&
          orientation === "horizontal" &&
          "[&>*:not(:first-child)]:-ml-px [&>*:not(:first-child)]:rounded-l-none [&>*:not(:last-child)]:rounded-r-none [&>*:focus-visible]:z-10",
        attached &&
          orientation === "vertical" &&
          "[&>*:not(:first-child)]:-mt-px [&>*:not(:first-child)]:rounded-t-none [&>*:not(:last-child)]:rounded-b-none [&>*:focus-visible]:z-10",
        className,
      )}
      {...props}
    />
  );
}

export interface ButtonGroupTextProps extends React.ComponentPropsWithoutRef<"div"> {}

export function ButtonGroupText({ className, ...props }: ButtonGroupTextProps) {
  return (
    <div
      data-slot="button-group-text"
      className={joinClasses(
        "inline-flex items-center gap-2 rounded-button border-(length:--bk-button-border-width) border-(--bk-border) bg-muted px-3 font-label text-(length:--bk-button-font-size-sm) text-foreground",
        className,
      )}
      {...props}
    />
  );
}

export interface ButtonGroupSeparatorProps extends React.ComponentPropsWithoutRef<typeof Separator> {}

export function ButtonGroupSeparator({
  orientation = "vertical",
  className,
  ...props
}: ButtonGroupSeparatorProps) {
  return (
    <Separator
      data-slot="button-group-separator"
      orientation={orientation}
      className={typeof className === "function" ? (state) => joinClasses("bg-(--bk-border)", className(state)) : joinClasses("bg-(--bk-border)", className)}
      {...props}
    />
  );
}

ButtonGroup.displayName = "ButtonGroup";
ButtonGroupText.displayName = "ButtonGroupText";
ButtonGroupSeparator.displayName = "ButtonGroupSeparator";
