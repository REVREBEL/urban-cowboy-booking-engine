import * as React from "react";
import { Tabs as BaseTabs } from "@base-ui/react/tabs";

export type TabsVariant = "underline" | "pills" | "enclosed";

export type TabsSize = "sm" | "md" | "lg";

export type TabsColor = "primary" | "secondary" | "light" | "dark";

const COLOR_CLASSES: Record<TabsColor, string> = {
  primary: "primary",
  secondary: "secondary",
  light: "control-color-light",
  dark: "control-color-dark",
};

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface TabsProps extends Omit<BaseTabs.Root.Props, "color"> {
  variant?: TabsVariant;
  size?: TabsSize;
  color?: TabsColor;
}

export function Tabs({
  variant = "underline",
  size = "md",
  color = "primary",
  orientation = "horizontal",
  className,
  ...props
}: TabsProps) {
  const baseClasses = joinClasses(
    "group/tabs flex w-full",
    orientation === "vertical" ? "flex-row gap-4" : "flex-col gap-3",
    COLOR_CLASSES[color],
  );

  const resolvedClassName: BaseTabs.Root.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseTabs.Root
      data-slot="tabs"
      data-variant={variant}
      data-size={size}
      data-color={color}
      orientation={orientation}
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface TabsListProps extends BaseTabs.List.Props {}

export function TabsList({ className, ...props }: TabsListProps) {
  const baseClasses =
    "relative inline-flex shrink-0 items-center group-data-[orientation=vertical]/tabs:flex-col group-data-[orientation=vertical]/tabs:items-stretch group-data-[variant=underline]/tabs:gap-1 group-data-[variant=underline]/tabs:border-b group-data-[variant=underline]/tabs:border-(--bk-border) group-data-[orientation=vertical]/tabs:group-data-[variant=underline]/tabs:border-b-0 group-data-[orientation=vertical]/tabs:group-data-[variant=underline]/tabs:border-r group-data-[variant=pills]/tabs:gap-1 group-data-[variant=pills]/tabs:rounded-card-sm group-data-[variant=pills]/tabs:bg-muted group-data-[variant=pills]/tabs:p-1 group-data-[variant=enclosed]/tabs:gap-1 group-data-[variant=enclosed]/tabs:rounded-card-sm group-data-[variant=enclosed]/tabs:border-(length:--bk-input-border-width) group-data-[variant=enclosed]/tabs:border-(--bk-border) group-data-[variant=enclosed]/tabs:bg-card group-data-[variant=enclosed]/tabs:p-1";

  const resolvedClassName: BaseTabs.List.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseTabs.List data-slot="tabs-list" className={resolvedClassName} {...props} />;
}

export interface TabsTabProps extends BaseTabs.Tab.Props {}

export function TabsTab({ className, ...props }: TabsTabProps) {
  const baseClasses =
    "relative z-1 inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap font-label font-medium text-(--bk-muted-foreground) transition-colors duration-150 select-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 data-[active]:text-foreground data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 group-data-[variant=pills]/tabs:rounded-field group-data-[variant=enclosed]/tabs:rounded-field group-data-[variant=pills]/tabs:data-[active]:text-(--_ctrl-fg) group-data-[variant=enclosed]/tabs:data-[active]:text-(--_ctrl-fg) group-data-[size=sm]/tabs:px-2.5 group-data-[size=sm]/tabs:py-1.5 group-data-[size=sm]/tabs:text-(length:--bk-input-font-size-sm) group-data-[size=md]/tabs:px-3.5 group-data-[size=md]/tabs:py-2 group-data-[size=md]/tabs:text-(length:--bk-input-font-size) group-data-[size=lg]/tabs:px-4 group-data-[size=lg]/tabs:py-2.5 group-data-[size=lg]/tabs:text-(length:--bk-input-font-size-lg)";

  const resolvedClassName: BaseTabs.Tab.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseTabs.Tab data-slot="tabs-tab" className={resolvedClassName} {...props} />;
}

export interface TabsIndicatorProps extends BaseTabs.Indicator.Props {}

export function TabsIndicator({ className, ...props }: TabsIndicatorProps) {
  const baseClasses =
    "pointer-events-none absolute z-0 transition-[left,top,width,height] duration-200 ease-out group-data-[variant=underline]/tabs:bottom-0 group-data-[variant=underline]/tabs:left-(--active-tab-left) group-data-[variant=underline]/tabs:h-0.5 group-data-[variant=underline]/tabs:w-(--active-tab-width) group-data-[variant=underline]/tabs:bg-(--_ctrl-bg) group-data-[orientation=vertical]/tabs:group-data-[variant=underline]/tabs:right-0 group-data-[orientation=vertical]/tabs:group-data-[variant=underline]/tabs:bottom-auto group-data-[orientation=vertical]/tabs:group-data-[variant=underline]/tabs:left-auto group-data-[orientation=vertical]/tabs:group-data-[variant=underline]/tabs:top-(--active-tab-top) group-data-[orientation=vertical]/tabs:group-data-[variant=underline]/tabs:h-(--active-tab-height) group-data-[orientation=vertical]/tabs:group-data-[variant=underline]/tabs:w-0.5 group-data-[variant=pills]/tabs:top-(--active-tab-top) group-data-[variant=pills]/tabs:left-(--active-tab-left) group-data-[variant=pills]/tabs:h-(--active-tab-height) group-data-[variant=pills]/tabs:w-(--active-tab-width) group-data-[variant=pills]/tabs:rounded-field group-data-[variant=pills]/tabs:bg-(--_ctrl-bg) group-data-[variant=pills]/tabs:shadow-2xs group-data-[variant=enclosed]/tabs:top-(--active-tab-top) group-data-[variant=enclosed]/tabs:left-(--active-tab-left) group-data-[variant=enclosed]/tabs:h-(--active-tab-height) group-data-[variant=enclosed]/tabs:w-(--active-tab-width) group-data-[variant=enclosed]/tabs:rounded-field group-data-[variant=enclosed]/tabs:bg-(--_ctrl-bg) group-data-[variant=enclosed]/tabs:shadow-2xs";

  const resolvedClassName: BaseTabs.Indicator.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseTabs.Indicator data-slot="tabs-indicator" className={resolvedClassName} {...props} />
  );
}

export interface TabsPanelProps extends BaseTabs.Panel.Props {}

export function TabsPanel({ className, ...props }: TabsPanelProps) {
  const baseClasses =
    "font-body text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 data-[hidden]:hidden";

  const resolvedClassName: BaseTabs.Panel.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseTabs.Panel data-slot="tabs-panel" className={resolvedClassName} {...props} />;
}

Tabs.displayName = "Tabs";
TabsList.displayName = "TabsList";
TabsTab.displayName = "TabsTab";
TabsIndicator.displayName = "TabsIndicator";
TabsPanel.displayName = "TabsPanel";
