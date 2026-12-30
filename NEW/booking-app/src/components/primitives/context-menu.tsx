import * as React from "react";
import { ContextMenu as BaseContextMenu } from "@base-ui/react/context-menu";
import { IconCheck, IconChevronRight, IconCircleFilled } from "@tabler/icons-react";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export const ContextMenu = BaseContextMenu.Root;
export const ContextMenuRoot = BaseContextMenu.Root;
export const ContextMenuTrigger = BaseContextMenu.Trigger;
export const ContextMenuPortal = BaseContextMenu.Portal;
export const ContextMenuPositioner = BaseContextMenu.Positioner;
export const ContextMenuGroup = BaseContextMenu.Group;
export const ContextMenuRadioGroup = BaseContextMenu.RadioGroup;
export const ContextMenuSub = BaseContextMenu.SubmenuRoot;

export interface ContextMenuPopupProps extends BaseContextMenu.Popup.Props {}

export function ContextMenuPopup({ className, ...props }: ContextMenuPopupProps) {
  const baseClasses =
    "z-50 min-w-44 origin-(--transform-origin) overflow-hidden rounded-card-sm border-(length:--bk-card-border-width) border-(--bk-border) bg-popover p-1 text-popover-foreground shadow-float outline-none transition-[transform,opacity] duration-150 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0";

  const resolvedClassName: BaseContextMenu.Popup.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseContextMenu.Popup
      data-slot="context-menu-popup"
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface ContextMenuContentProps extends BaseContextMenu.Popup.Props {}

export function ContextMenuContent({ className, children, ...props }: ContextMenuContentProps) {
  return (
    <BaseContextMenu.Portal>
      <BaseContextMenu.Positioner className="z-50">
        <ContextMenuPopup className={className} {...props}>
          {children}
        </ContextMenuPopup>
      </BaseContextMenu.Positioner>
    </BaseContextMenu.Portal>
  );
}

export interface ContextMenuLabelProps extends BaseContextMenu.GroupLabel.Props {
  inset?: boolean;
}

export function ContextMenuLabel({ inset = false, className, ...props }: ContextMenuLabelProps) {
  const baseClasses = joinClasses(
    "px-2 py-1.5 font-eyebrow text-(length:--text-xs) font-semibold uppercase tracking-wider text-(--bk-muted-foreground)",
    inset && "pl-8",
  );

  const resolvedClassName: BaseContextMenu.GroupLabel.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseContextMenu.GroupLabel
      data-slot="context-menu-label"
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface ContextMenuItemProps extends BaseContextMenu.Item.Props {
  inset?: boolean;
  destructive?: boolean;
}

export function ContextMenuItem({
  inset = false,
  destructive = false,
  className,
  ...props
}: ContextMenuItemProps) {
  const baseClasses = joinClasses(
    "relative flex cursor-pointer items-center gap-2 rounded-field px-2.5 py-1.5 font-body text-(length:--text-sm) outline-none select-none transition-colors data-[highlighted]:bg-muted data-[highlighted]:text-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
    inset && "pl-8",
    destructive && "text-destructive data-[highlighted]:bg-destructive/10 data-[highlighted]:text-destructive",
  );

  const resolvedClassName: BaseContextMenu.Item.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseContextMenu.Item
      data-slot="context-menu-item"
      data-destructive={destructive || undefined}
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface ContextMenuLinkItemProps extends BaseContextMenu.LinkItem.Props {
  inset?: boolean;
}

export function ContextMenuLinkItem({
  inset = false,
  className,
  ...props
}: ContextMenuLinkItemProps) {
  const baseClasses = joinClasses(
    "relative flex cursor-pointer items-center gap-2 rounded-field px-2.5 py-1.5 font-body text-(length:--text-sm) text-popover-foreground no-underline outline-none select-none transition-colors data-[highlighted]:bg-muted data-[highlighted]:text-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
    inset && "pl-8",
  );

  const resolvedClassName: BaseContextMenu.LinkItem.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseContextMenu.LinkItem
      data-slot="context-menu-link-item"
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface ContextMenuCheckboxItemProps extends BaseContextMenu.CheckboxItem.Props {}

export function ContextMenuCheckboxItem({
  className,
  children,
  ...props
}: ContextMenuCheckboxItemProps) {
  const baseClasses =
    "relative flex cursor-pointer items-center gap-2 rounded-field py-1.5 pr-2.5 pl-8 font-body text-(length:--text-sm) outline-none select-none transition-colors data-[highlighted]:bg-muted data-[highlighted]:text-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

  const resolvedClassName: BaseContextMenu.CheckboxItem.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseContextMenu.CheckboxItem
      data-slot="context-menu-checkbox-item"
      className={resolvedClassName}
      {...props}
    >
      <BaseContextMenu.CheckboxItemIndicator
        data-slot="context-menu-checkbox-indicator"
        className="absolute left-2 inline-flex size-4 items-center justify-center text-primary data-[unchecked]:hidden"
      >
        <IconCheck data-slot="icon" aria-hidden="true" className="size-3.5" stroke={2.5} />
      </BaseContextMenu.CheckboxItemIndicator>
      {children}
    </BaseContextMenu.CheckboxItem>
  );
}

export interface ContextMenuRadioItemProps extends BaseContextMenu.RadioItem.Props {}

export function ContextMenuRadioItem({
  className,
  children,
  ...props
}: ContextMenuRadioItemProps) {
  const baseClasses =
    "relative flex cursor-pointer items-center gap-2 rounded-field py-1.5 pr-2.5 pl-8 font-body text-(length:--text-sm) outline-none select-none transition-colors data-[highlighted]:bg-muted data-[highlighted]:text-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

  const resolvedClassName: BaseContextMenu.RadioItem.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseContextMenu.RadioItem
      data-slot="context-menu-radio-item"
      className={resolvedClassName}
      {...props}
    >
      <BaseContextMenu.RadioItemIndicator
        data-slot="context-menu-radio-indicator"
        className="absolute left-2 inline-flex size-4 items-center justify-center text-primary data-[unchecked]:hidden"
      >
        <IconCircleFilled data-slot="icon" aria-hidden="true" className="size-2" />
      </BaseContextMenu.RadioItemIndicator>
      {children}
    </BaseContextMenu.RadioItem>
  );
}

export interface ContextMenuSeparatorProps extends BaseContextMenu.Separator.Props {}

export function ContextMenuSeparator({ className, ...props }: ContextMenuSeparatorProps) {
  const baseClasses = "my-1 h-px bg-(--bk-border)";
  const resolvedClassName: BaseContextMenu.Separator.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseContextMenu.Separator
      data-slot="context-menu-separator"
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface ContextMenuSubTriggerProps extends BaseContextMenu.SubmenuTrigger.Props {
  inset?: boolean;
}

export function ContextMenuSubTrigger({
  inset = false,
  className,
  children,
  ...props
}: ContextMenuSubTriggerProps) {
  const baseClasses = joinClasses(
    "flex cursor-pointer items-center justify-between gap-2 rounded-field px-2.5 py-1.5 font-body text-(length:--text-sm) outline-none select-none transition-colors data-[highlighted]:bg-muted data-[popup-open]:bg-muted data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
    inset && "pl-8",
  );

  const resolvedClassName: BaseContextMenu.SubmenuTrigger.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseContextMenu.SubmenuTrigger
      data-slot="context-menu-sub-trigger"
      className={resolvedClassName}
      {...props}
    >
      <span className="flex items-center gap-2">{children}</span>
      <IconChevronRight
        data-slot="icon"
        aria-hidden="true"
        className="ml-auto size-4 text-(--bk-muted-foreground)"
      />
    </BaseContextMenu.SubmenuTrigger>
  );
}

export interface ContextMenuSubContentProps extends BaseContextMenu.Popup.Props {}

export function ContextMenuSubContent({
  className,
  children,
  ...props
}: ContextMenuSubContentProps) {
  return (
    <BaseContextMenu.Portal>
      <BaseContextMenu.Positioner alignOffset={-4} sideOffset={4} className="z-50">
        <ContextMenuPopup className={className} {...props}>
          {children}
        </ContextMenuPopup>
      </BaseContextMenu.Positioner>
    </BaseContextMenu.Portal>
  );
}

export interface ContextMenuShortcutProps extends React.ComponentPropsWithoutRef<"span"> {}

export function ContextMenuShortcut({ className, ...props }: ContextMenuShortcutProps) {
  return (
    <span
      data-slot="context-menu-shortcut"
      className={joinClasses(
        "ml-auto font-eyebrow text-(length:--text-xs) tracking-widest text-(--bk-muted-foreground)",
        className,
      )}
      {...props}
    />
  );
}

ContextMenuPopup.displayName = "ContextMenuPopup";
ContextMenuContent.displayName = "ContextMenuContent";
ContextMenuLabel.displayName = "ContextMenuLabel";
ContextMenuItem.displayName = "ContextMenuItem";
ContextMenuLinkItem.displayName = "ContextMenuLinkItem";
ContextMenuCheckboxItem.displayName = "ContextMenuCheckboxItem";
ContextMenuRadioItem.displayName = "ContextMenuRadioItem";
ContextMenuSeparator.displayName = "ContextMenuSeparator";
ContextMenuSubTrigger.displayName = "ContextMenuSubTrigger";
ContextMenuSubContent.displayName = "ContextMenuSubContent";
ContextMenuShortcut.displayName = "ContextMenuShortcut";
