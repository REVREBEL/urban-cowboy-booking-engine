import * as React from "react";
import { NavigationMenu as BaseNavigationMenu } from "@base-ui/react/navigation-menu";
import { IconChevronDown } from "@tabler/icons-react";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export const NavigationMenuPortal = BaseNavigationMenu.Portal;
export const NavigationMenuPositioner = BaseNavigationMenu.Positioner;
export const NavigationMenuPopup = BaseNavigationMenu.Popup;
export const NavigationMenuViewport = BaseNavigationMenu.Viewport;
export const NavigationMenuItem = BaseNavigationMenu.Item;

export interface NavigationMenuProps extends BaseNavigationMenu.Root.Props {
  showViewport?: boolean;
}

export function NavigationMenu({
  showViewport = true,
  className,
  children,
  ...props
}: NavigationMenuProps) {
  const baseClasses = "relative flex max-w-max flex-1 items-center justify-center";
  const resolvedClassName: BaseNavigationMenu.Root.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseNavigationMenu.Root
      data-slot="navigation-menu"
      className={resolvedClassName}
      {...props}
    >
      {children}
      {showViewport ? (
        <BaseNavigationMenu.Portal>
          <BaseNavigationMenu.Positioner
            sideOffset={10}
            collisionPadding={{ top: 5, bottom: 5, left: 20, right: 20 }}
            className="z-50"
          >
            <BaseNavigationMenu.Popup
              data-slot="navigation-menu-popup"
              className="relative origin-(--transform-origin) overflow-hidden rounded-card border-(length:--bk-card-border-width) border-(--bk-border) bg-popover text-popover-foreground shadow-float transition-[width,height,transform,opacity] duration-200 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0"
            >
              <BaseNavigationMenu.Viewport
                data-slot="navigation-menu-viewport"
                className="relative h-(--popup-height) w-(--popup-width) overflow-hidden transition-[width,height] duration-200"
              />
            </BaseNavigationMenu.Popup>
          </BaseNavigationMenu.Positioner>
        </BaseNavigationMenu.Portal>
      ) : null}
    </BaseNavigationMenu.Root>
  );
}

export interface NavigationMenuListProps extends BaseNavigationMenu.List.Props {}

export function NavigationMenuList({ className, ...props }: NavigationMenuListProps) {
  const baseClasses = "flex flex-1 list-none items-center justify-center gap-1";
  const resolvedClassName: BaseNavigationMenu.List.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseNavigationMenu.List
      data-slot="navigation-menu-list"
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface NavigationMenuTriggerProps extends BaseNavigationMenu.Trigger.Props {}

export function NavigationMenuTrigger({
  className,
  children,
  ...props
}: NavigationMenuTriggerProps) {
  const baseClasses =
    "group/nav-trigger inline-flex h-(--bk-control-height) cursor-pointer items-center justify-center gap-1.5 rounded-button px-3.5 py-2 font-label text-(length:--bk-input-font-size-sm) font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 data-[popup-open]:bg-muted data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

  const resolvedClassName: BaseNavigationMenu.Trigger.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseNavigationMenu.Trigger
      data-slot="navigation-menu-trigger"
      className={resolvedClassName}
      {...props}
    >
      {children}
      <BaseNavigationMenu.Icon className="inline-flex transition-transform duration-200 group-data-[popup-open]/nav-trigger:rotate-180">
        <IconChevronDown data-slot="icon" aria-hidden="true" className="size-3.5" />
      </BaseNavigationMenu.Icon>
    </BaseNavigationMenu.Trigger>
  );
}

export interface NavigationMenuContentProps extends BaseNavigationMenu.Content.Props {}

export function NavigationMenuContent({ className, ...props }: NavigationMenuContentProps) {
  const baseClasses =
    "w-full p-(--bk-card-ptb-compact) md:w-max transition-opacity duration-150 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0";

  const resolvedClassName: BaseNavigationMenu.Content.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseNavigationMenu.Content
      data-slot="navigation-menu-content"
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface NavigationMenuLinkProps extends BaseNavigationMenu.Link.Props {
  active?: boolean;
}

export function NavigationMenuLink({
  active = false,
  className,
  ...props
}: NavigationMenuLinkProps) {
  const baseClasses = joinClasses(
    "flex flex-col gap-1 rounded-field px-3 py-2 font-body text-(length:--text-sm) text-foreground no-underline outline-none transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
    active && "bg-muted font-medium",
  );

  const resolvedClassName: BaseNavigationMenu.Link.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseNavigationMenu.Link
      data-slot="navigation-menu-link"
      data-active={active || undefined}
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface NavigationMenuArrowProps extends BaseNavigationMenu.Arrow.Props {}

export function NavigationMenuArrow({ className, ...props }: NavigationMenuArrowProps) {
  const baseClasses =
    "flex data-[side=top]:-bottom-1.5 data-[side=bottom]:-top-1.5 data-[side=top]:rotate-180";
  const resolvedClassName: BaseNavigationMenu.Arrow.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseNavigationMenu.Arrow
      data-slot="navigation-menu-arrow"
      className={resolvedClassName}
      {...props}
    >
      <svg width="12" height="6" viewBox="0 0 12 6" fill="none" aria-hidden="true">
        <path d="M0 6L6 0L12 6H0Z" className="fill-popover stroke-(--bk-border)" />
      </svg>
    </BaseNavigationMenu.Arrow>
  );
}

NavigationMenu.displayName = "NavigationMenu";
NavigationMenuList.displayName = "NavigationMenuList";
NavigationMenuTrigger.displayName = "NavigationMenuTrigger";
NavigationMenuContent.displayName = "NavigationMenuContent";
NavigationMenuLink.displayName = "NavigationMenuLink";
NavigationMenuArrow.displayName = "NavigationMenuArrow";
