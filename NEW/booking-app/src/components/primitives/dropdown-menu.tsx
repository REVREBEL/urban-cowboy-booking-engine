import * as React from "react";
import { Menu as BaseMenu } from "@base-ui/react/menu";
import { IconCheck, IconChevronRight, IconCircleFilled } from "@tabler/icons-react";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export const DropdownMenu = BaseMenu.Root;
export const DropdownMenuRoot = BaseMenu.Root;
export const DropdownMenuTrigger = BaseMenu.Trigger;
export const DropdownMenuPortal = BaseMenu.Portal;
export const DropdownMenuPositioner = BaseMenu.Positioner;
export const DropdownMenuGroup = BaseMenu.Group;
export const DropdownMenuRadioGroup = BaseMenu.RadioGroup;
export const DropdownMenuSub = BaseMenu.SubmenuRoot;

export interface DropdownMenuPopupProps extends BaseMenu.Popup.Props {}

export function DropdownMenuPopup({ className, ...props }: DropdownMenuPopupProps) {
  const baseClasses =
    "z-50 min-w-44 origin-(--transform-origin) overflow-hidden rounded-card-sm border-(length:--bk-card-border-width) border-(--bk-border) bg-popover p-1 text-popover-foreground shadow-float outline-none transition-[transform,opacity] duration-150 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0";

  const resolvedClassName: BaseMenu.Popup.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseMenu.Popup
      data-slot="dropdown-menu-popup"
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface DropdownMenuContentProps extends BaseMenu.Popup.Props {
  side?: BaseMenu.Positioner.Props["side"];
  align?: BaseMenu.Positioner.Props["align"];
  sideOffset?: number;
}

export function DropdownMenuContent({
  side = "bottom",
  align = "start",
  sideOffset = 6,
  className,
  children,
  ...props
}: DropdownMenuContentProps) {
  return (
    <BaseMenu.Portal>
      <BaseMenu.Positioner side={side} align={align} sideOffset={sideOffset} className="z-50">
        <DropdownMenuPopup className={className} {...props}>
          {children}
        </DropdownMenuPopup>
      </BaseMenu.Positioner>
    </BaseMenu.Portal>
  );
}

export interface DropdownMenuLabelProps extends BaseMenu.GroupLabel.Props {
  inset?: boolean;
}

export function DropdownMenuLabel({ inset = false, className, ...props }: DropdownMenuLabelProps) {
  const baseClasses = joinClasses(
    "px-2 py-1.5 font-eyebrow text-(length:--text-xs) font-semibold uppercase tracking-wider text-(--bk-muted-foreground)",
    inset && "pl-8",
  );

  const resolvedClassName: BaseMenu.GroupLabel.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseMenu.GroupLabel
      data-slot="dropdown-menu-label"
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface DropdownMenuItemProps extends BaseMenu.Item.Props {
  inset?: boolean;
  destructive?: boolean;
}

export function DropdownMenuItem({
  inset = false,
  destructive = false,
  className,
  ...props
}: DropdownMenuItemProps) {
  const baseClasses = joinClasses(
    "relative flex cursor-pointer items-center gap-2 rounded-field px-2.5 py-1.5 font-body text-(length:--text-sm) outline-none select-none transition-colors data-[highlighted]:bg-muted data-[highlighted]:text-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
    inset && "pl-8",
    destructive && "text-destructive data-[highlighted]:bg-destructive/10 data-[highlighted]:text-destructive",
  );

  const resolvedClassName: BaseMenu.Item.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseMenu.Item
      data-slot="dropdown-menu-item"
      data-destructive={destructive || undefined}
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface DropdownMenuLinkItemProps extends BaseMenu.LinkItem.Props {
  inset?: boolean;
}

export function DropdownMenuLinkItem({
  inset = false,
  className,
  ...props
}: DropdownMenuLinkItemProps) {
  const baseClasses = joinClasses(
    "relative flex cursor-pointer items-center gap-2 rounded-field px-2.5 py-1.5 font-body text-(length:--text-sm) text-popover-foreground no-underline outline-none select-none transition-colors data-[highlighted]:bg-muted data-[highlighted]:text-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
    inset && "pl-8",
  );

  const resolvedClassName: BaseMenu.LinkItem.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseMenu.LinkItem
      data-slot="dropdown-menu-link-item"
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface DropdownMenuCheckboxItemProps extends BaseMenu.CheckboxItem.Props {}

export function DropdownMenuCheckboxItem({
  className,
  children,
  ...props
}: DropdownMenuCheckboxItemProps) {
  const baseClasses =
    "relative flex cursor-pointer items-center gap-2 rounded-field py-1.5 pr-2.5 pl-8 font-body text-(length:--text-sm) outline-none select-none transition-colors data-[highlighted]:bg-muted data-[highlighted]:text-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

  const resolvedClassName: BaseMenu.CheckboxItem.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseMenu.CheckboxItem
      data-slot="dropdown-menu-checkbox-item"
      className={resolvedClassName}
      {...props}
    >
      <BaseMenu.CheckboxItemIndicator
        data-slot="dropdown-menu-checkbox-indicator"
        className="absolute left-2 inline-flex size-4 items-center justify-center text-primary data-[unchecked]:hidden"
      >
        <IconCheck data-slot="icon" aria-hidden="true" className="size-3.5" stroke={2.5} />
      </BaseMenu.CheckboxItemIndicator>
      {children}
    </BaseMenu.CheckboxItem>
  );
}

export interface DropdownMenuRadioItemProps extends BaseMenu.RadioItem.Props {}

export function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: DropdownMenuRadioItemProps) {
  const baseClasses =
    "relative flex cursor-pointer items-center gap-2 rounded-field py-1.5 pr-2.5 pl-8 font-body text-(length:--text-sm) outline-none select-none transition-colors data-[highlighted]:bg-muted data-[highlighted]:text-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

  const resolvedClassName: BaseMenu.RadioItem.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseMenu.RadioItem
      data-slot="dropdown-menu-radio-item"
      className={resolvedClassName}
      {...props}
    >
      <BaseMenu.RadioItemIndicator
        data-slot="dropdown-menu-radio-indicator"
        className="absolute left-2 inline-flex size-4 items-center justify-center text-primary data-[unchecked]:hidden"
      >
        <IconCircleFilled data-slot="icon" aria-hidden="true" className="size-2" />
      </BaseMenu.RadioItemIndicator>
      {children}
    </BaseMenu.RadioItem>
  );
}

export interface DropdownMenuSeparatorProps extends BaseMenu.Separator.Props {}

export function DropdownMenuSeparator({ className, ...props }: DropdownMenuSeparatorProps) {
  const baseClasses = "my-1 h-px bg-(--bk-border)";
  const resolvedClassName: BaseMenu.Separator.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseMenu.Separator
      data-slot="dropdown-menu-separator"
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface DropdownMenuSubTriggerProps extends BaseMenu.SubmenuTrigger.Props {
  inset?: boolean;
}

export function DropdownMenuSubTrigger({
  inset = false,
  className,
  children,
  ...props
}: DropdownMenuSubTriggerProps) {
  const baseClasses = joinClasses(
    "flex cursor-pointer items-center justify-between gap-2 rounded-field px-2.5 py-1.5 font-body text-(length:--text-sm) outline-none select-none transition-colors data-[highlighted]:bg-muted data-[popup-open]:bg-muted data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
    inset && "pl-8",
  );

  const resolvedClassName: BaseMenu.SubmenuTrigger.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseMenu.SubmenuTrigger
      data-slot="dropdown-menu-sub-trigger"
      className={resolvedClassName}
      {...props}
    >
      <span className="flex items-center gap-2">{children}</span>
      <IconChevronRight
        data-slot="icon"
        aria-hidden="true"
        className="ml-auto size-4 text-(--bk-muted-foreground)"
      />
    </BaseMenu.SubmenuTrigger>
  );
}

export interface DropdownMenuSubContentProps extends BaseMenu.Popup.Props {}

export function DropdownMenuSubContent({ className, children, ...props }: DropdownMenuSubContentProps) {
  return (
    <BaseMenu.Portal>
      <BaseMenu.Positioner alignOffset={-4} sideOffset={4} className="z-50">
        <DropdownMenuPopup className={className} {...props}>
          {children}
        </DropdownMenuPopup>
      </BaseMenu.Positioner>
    </BaseMenu.Portal>
  );
}

export interface DropdownMenuShortcutProps extends React.ComponentPropsWithoutRef<"span"> {}

export function DropdownMenuShortcut({ className, ...props }: DropdownMenuShortcutProps) {
  return (
    <span
      data-slot="dropdown-menu-shortcut"
      className={joinClasses(
        "ml-auto font-eyebrow text-(length:--text-xs) tracking-widest text-(--bk-muted-foreground)",
        className,
      )}
      {...props}
    />
  );
}

DropdownMenuPopup.displayName = "DropdownMenuPopup";
DropdownMenuContent.displayName = "DropdownMenuContent";
DropdownMenuLabel.displayName = "DropdownMenuLabel";
DropdownMenuItem.displayName = "DropdownMenuItem";
DropdownMenuLinkItem.displayName = "DropdownMenuLinkItem";
DropdownMenuCheckboxItem.displayName = "DropdownMenuCheckboxItem";
DropdownMenuRadioItem.displayName = "DropdownMenuRadioItem";
DropdownMenuSeparator.displayName = "DropdownMenuSeparator";
DropdownMenuSubTrigger.displayName = "DropdownMenuSubTrigger";
DropdownMenuSubContent.displayName = "DropdownMenuSubContent";
DropdownMenuShortcut.displayName = "DropdownMenuShortcut";
