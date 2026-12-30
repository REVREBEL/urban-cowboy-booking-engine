import * as React from "react";
import { Menubar as BaseMenubar } from "@base-ui/react/menubar";
import { Menu as BaseMenu } from "@base-ui/react/menu";
import { IconCheck, IconChevronRight, IconCircleFilled } from "@tabler/icons-react";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface MenubarProps extends React.ComponentPropsWithoutRef<typeof BaseMenubar> {}

export function Menubar({ className, ...props }: MenubarProps) {
  const baseClasses =
    "flex h-(--bk-control-height) w-fit items-center gap-1 rounded-card-sm border-(length:--bk-card-border-width) border-(--bk-border) bg-card p-1 shadow-2xs";

  const resolvedClassName: React.ComponentPropsWithoutRef<typeof BaseMenubar>["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseMenubar data-slot="menubar" className={resolvedClassName} {...props} />;
}

export const MenubarMenu = BaseMenu.Root;
export const MenubarGroup = BaseMenu.Group;
export const MenubarRadioGroup = BaseMenu.RadioGroup;
export const MenubarSub = BaseMenu.SubmenuRoot;

export interface MenubarTriggerProps extends BaseMenu.Trigger.Props {}

export function MenubarTrigger({ className, ...props }: MenubarTriggerProps) {
  const baseClasses =
    "flex cursor-pointer items-center rounded-field px-2.5 py-1 font-label text-(length:--bk-input-font-size-sm) font-medium text-foreground outline-none select-none transition-colors hover:bg-muted data-[popup-open]:bg-muted focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1 data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

  const resolvedClassName: BaseMenu.Trigger.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseMenu.Trigger data-slot="menubar-trigger" className={resolvedClassName} {...props} />;
}

export interface MenubarContentProps extends BaseMenu.Popup.Props {
  sideOffset?: number;
  alignOffset?: number;
  align?: BaseMenu.Positioner.Props["align"];
}

export function MenubarContent({
  align = "start",
  alignOffset = -4,
  sideOffset = 6,
  className,
  children,
  ...props
}: MenubarContentProps) {
  const baseClasses =
    "z-50 min-w-44 origin-(--transform-origin) overflow-hidden rounded-card-sm border-(length:--bk-card-border-width) border-(--bk-border) bg-popover p-1 text-popover-foreground shadow-float outline-none transition-[transform,opacity] duration-150 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0";

  const resolvedClassName: BaseMenu.Popup.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseMenu.Portal>
      <BaseMenu.Positioner
        align={align}
        alignOffset={alignOffset}
        sideOffset={sideOffset}
        className="z-50"
      >
        <BaseMenu.Popup data-slot="menubar-content" className={resolvedClassName} {...props}>
          {children}
        </BaseMenu.Popup>
      </BaseMenu.Positioner>
    </BaseMenu.Portal>
  );
}

export interface MenubarItemProps extends BaseMenu.Item.Props {
  inset?: boolean;
  destructive?: boolean;
}

export function MenubarItem({
  inset = false,
  destructive = false,
  className,
  ...props
}: MenubarItemProps) {
  const baseClasses = joinClasses(
    "relative flex cursor-pointer items-center gap-2 rounded-field px-2.5 py-1.5 font-body text-(length:--text-sm) outline-none select-none transition-colors data-[highlighted]:bg-muted data-[highlighted]:text-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
    inset && "pl-8",
    destructive && "text-destructive data-[highlighted]:bg-destructive/10 data-[highlighted]:text-destructive",
  );

  const resolvedClassName: BaseMenu.Item.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseMenu.Item data-slot="menubar-item" className={resolvedClassName} {...props} />;
}

export interface MenubarCheckboxItemProps extends BaseMenu.CheckboxItem.Props {}

export function MenubarCheckboxItem({ className, children, ...props }: MenubarCheckboxItemProps) {
  const baseClasses =
    "relative flex cursor-pointer items-center gap-2 rounded-field py-1.5 pr-2.5 pl-8 font-body text-(length:--text-sm) outline-none select-none transition-colors data-[highlighted]:bg-muted data-[highlighted]:text-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

  const resolvedClassName: BaseMenu.CheckboxItem.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseMenu.CheckboxItem data-slot="menubar-checkbox-item" className={resolvedClassName} {...props}>
      <BaseMenu.CheckboxItemIndicator className="absolute left-2 inline-flex size-4 items-center justify-center text-primary data-[unchecked]:hidden">
        <IconCheck aria-hidden="true" className="size-3.5" stroke={2.5} />
      </BaseMenu.CheckboxItemIndicator>
      {children}
    </BaseMenu.CheckboxItem>
  );
}

export interface MenubarRadioItemProps extends BaseMenu.RadioItem.Props {}

export function MenubarRadioItem({ className, children, ...props }: MenubarRadioItemProps) {
  const baseClasses =
    "relative flex cursor-pointer items-center gap-2 rounded-field py-1.5 pr-2.5 pl-8 font-body text-(length:--text-sm) outline-none select-none transition-colors data-[highlighted]:bg-muted data-[highlighted]:text-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

  const resolvedClassName: BaseMenu.RadioItem.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseMenu.RadioItem data-slot="menubar-radio-item" className={resolvedClassName} {...props}>
      <BaseMenu.RadioItemIndicator className="absolute left-2 inline-flex size-4 items-center justify-center text-primary data-[unchecked]:hidden">
        <IconCircleFilled aria-hidden="true" className="size-2" />
      </BaseMenu.RadioItemIndicator>
      {children}
    </BaseMenu.RadioItem>
  );
}

export interface MenubarLabelProps extends BaseMenu.GroupLabel.Props {
  inset?: boolean;
}

export function MenubarLabel({ inset = false, className, ...props }: MenubarLabelProps) {
  const baseClasses = joinClasses(
    "px-2 py-1.5 font-eyebrow text-(length:--text-xs) font-semibold uppercase tracking-wider text-(--bk-muted-foreground)",
    inset && "pl-8",
  );

  const resolvedClassName: BaseMenu.GroupLabel.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseMenu.GroupLabel data-slot="menubar-label" className={resolvedClassName} {...props} />;
}

export interface MenubarSeparatorProps extends BaseMenu.Separator.Props {}

export function MenubarSeparator({ className, ...props }: MenubarSeparatorProps) {
  const baseClasses = "my-1 h-px bg-(--bk-border)";
  const resolvedClassName: BaseMenu.Separator.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseMenu.Separator data-slot="menubar-separator" className={resolvedClassName} {...props} />;
}

export interface MenubarSubTriggerProps extends BaseMenu.SubmenuTrigger.Props {
  inset?: boolean;
}

export function MenubarSubTrigger({
  inset = false,
  className,
  children,
  ...props
}: MenubarSubTriggerProps) {
  const baseClasses = joinClasses(
    "flex cursor-pointer items-center justify-between gap-2 rounded-field px-2.5 py-1.5 font-body text-(length:--text-sm) outline-none select-none transition-colors data-[highlighted]:bg-muted data-[popup-open]:bg-muted data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
    inset && "pl-8",
  );

  const resolvedClassName: BaseMenu.SubmenuTrigger.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseMenu.SubmenuTrigger data-slot="menubar-sub-trigger" className={resolvedClassName} {...props}>
      <span>{children}</span>
      <IconChevronRight aria-hidden="true" className="ml-auto size-4 text-(--bk-muted-foreground)" />
    </BaseMenu.SubmenuTrigger>
  );
}

export interface MenubarSubContentProps extends BaseMenu.Popup.Props {}

export function MenubarSubContent({ className, children, ...props }: MenubarSubContentProps) {
  const baseClasses =
    "z-50 min-w-44 origin-(--transform-origin) overflow-hidden rounded-card-sm border-(length:--bk-card-border-width) border-(--bk-border) bg-popover p-1 text-popover-foreground shadow-float outline-none";

  const resolvedClassName: BaseMenu.Popup.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseMenu.Portal>
      <BaseMenu.Positioner alignOffset={-4} sideOffset={4} className="z-50">
        <BaseMenu.Popup data-slot="menubar-sub-content" className={resolvedClassName} {...props}>
          {children}
        </BaseMenu.Popup>
      </BaseMenu.Positioner>
    </BaseMenu.Portal>
  );
}

export interface MenubarShortcutProps extends React.ComponentPropsWithoutRef<"span"> {}

export function MenubarShortcut({ className, ...props }: MenubarShortcutProps) {
  return (
    <span
      data-slot="menubar-shortcut"
      className={joinClasses(
        "ml-auto font-eyebrow text-(length:--text-xs) tracking-widest text-(--bk-muted-foreground)",
        className,
      )}
      {...props}
    />
  );
}

Menubar.displayName = "Menubar";
MenubarTrigger.displayName = "MenubarTrigger";
MenubarContent.displayName = "MenubarContent";
MenubarItem.displayName = "MenubarItem";
MenubarCheckboxItem.displayName = "MenubarCheckboxItem";
MenubarRadioItem.displayName = "MenubarRadioItem";
MenubarLabel.displayName = "MenubarLabel";
MenubarSeparator.displayName = "MenubarSeparator";
MenubarSubTrigger.displayName = "MenubarSubTrigger";
MenubarSubContent.displayName = "MenubarSubContent";
MenubarShortcut.displayName = "MenubarShortcut";
