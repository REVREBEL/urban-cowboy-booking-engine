import * as React from "react";
import { IconLayoutSidebar } from "@tabler/icons-react";
import {
  IconButton,
  Separator,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@components/primitives";

export type SidebarSide = "left" | "right";
export type SidebarCollapsible = "offcanvas" | "icon" | "none";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

interface SidebarContextValue {
  state: "expanded" | "collapsed";
  open: boolean;
  setOpen: (open: boolean) => void;
  openMobile: boolean;
  setOpenMobile: (open: boolean) => void;
  isMobile: boolean;
  toggleSidebar: () => void;
}

const SidebarContext = React.createContext<SidebarContextValue | null>(null);

export function useSidebar(): SidebarContextValue {
  const ctx = React.useContext(SidebarContext);
  if (!ctx) {
    throw new Error("useSidebar must be used within a <SidebarProvider />");
  }
  return ctx;
}

export interface SidebarProviderProps extends React.ComponentPropsWithoutRef<"div"> {
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function SidebarProvider({
  defaultOpen = true,
  open: openProp,
  onOpenChange,
  className,
  style,
  children,
  ...props
}: SidebarProviderProps) {
  const [internalOpen, setInternalOpen] = React.useState(defaultOpen);
  const [openMobile, setOpenMobile] = React.useState(false);
  const [isMobile, setIsMobile] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const open = openProp ?? internalOpen;
  const setOpen = React.useCallback(
    (next: boolean) => {
      if (onOpenChange) {
        onOpenChange(next);
      } else {
        setInternalOpen(next);
      }
    },
    [onOpenChange],
  );

  const toggleSidebar = React.useCallback(() => {
    if (isMobile) {
      setOpenMobile((prev) => !prev);
    } else {
      setOpen(!open);
    }
  }, [isMobile, open, setOpen]);

  const state: "expanded" | "collapsed" = open ? "expanded" : "collapsed";

  return (
    <SidebarContext.Provider
      value={{
        state,
        open,
        setOpen,
        openMobile,
        setOpenMobile,
        isMobile,
        toggleSidebar,
      }}
    >
      <TooltipProvider delay={150}>
        <div
          data-slot="sidebar-wrapper"
          data-state={state}
          style={style}
          className={joinClasses("group/sidebar-wrapper flex min-h-screen w-full", className)}
          {...props}
        >
          {children}
        </div>
      </TooltipProvider>
    </SidebarContext.Provider>
  );
}

export interface SidebarProps extends React.ComponentPropsWithoutRef<"aside"> {
  side?: SidebarSide;
  collapsible?: SidebarCollapsible;
  mobileTitle?: string;
}

export function Sidebar({
  side = "left",
  collapsible = "offcanvas",
  mobileTitle = "Navigation",
  className,
  children,
  ...props
}: SidebarProps) {
  const { isMobile, state, openMobile, setOpenMobile } = useSidebar();

  if (collapsible === "none") {
    return (
      <aside
        data-slot="sidebar"
        data-side={side}
        className={joinClasses(
          "flex h-full w-64 shrink-0 flex-col border-(--sidebar-border) bg-sidebar text-sidebar-foreground",
          side === "left" ? "border-r" : "border-l",
          className,
        )}
        {...props}
      >
        {children}
      </aside>
    );
  }

  if (isMobile) {
    return (
      <Sheet open={openMobile} onOpenChange={setOpenMobile}>
        <SheetContent
          side={side}
          size="sm"
          className="w-72 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>{mobileTitle}</SheetTitle>
            <SheetDescription>Primary navigation menu</SheetDescription>
          </SheetHeader>
          <div className="flex h-full w-full flex-col">{children}</div>
        </SheetContent>
      </Sheet>
    );
  }

  const isCollapsed = state === "collapsed";

  return (
    <aside
      data-slot="sidebar"
      data-state={state}
      data-collapsible={isCollapsed ? collapsible : ""}
      data-side={side}
      className={joinClasses(
        "group/sidebar relative hidden shrink-0 flex-col border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width,padding,opacity] duration-200 ease-out md:flex",
        side === "left" ? "border-r" : "border-l",
        isCollapsed && collapsible === "offcanvas" && "w-0 overflow-hidden border-0",
        isCollapsed && collapsible === "icon" && "w-14",
        !isCollapsed && "w-64",
        className,
      )}
      {...props}
    >
      {children}
    </aside>
  );
}

export type SidebarTriggerProps = Partial<React.ComponentPropsWithoutRef<typeof IconButton>>;

export function SidebarTrigger({
  variant = "transparent",
  size = "sm",
  color = "primary",
  className,
  onClick,
  ...props
}: SidebarTriggerProps) {
  const { toggleSidebar } = useSidebar();
  return (
    <IconButton
      variant={variant}
      size={size}
      color={color}
      ariaLabel="Toggle sidebar"
      data-slot="sidebar-trigger"
      icon={<IconLayoutSidebar className="size-4.5" />}
      onClick={(e) => {
        onClick?.(e);
        toggleSidebar();
      }}
      className={className}
      {...props}
    />
  );
}

export interface SidebarInsetProps extends React.ComponentPropsWithoutRef<"main"> {}

export function SidebarInset({ className, ...props }: SidebarInsetProps) {
  return (
    <main
      data-slot="sidebar-inset"
      className={joinClasses("relative flex min-w-0 flex-1 flex-col bg-background", className)}
      {...props}
    />
  );
}

export interface SidebarHeaderProps extends React.ComponentPropsWithoutRef<"div"> {}

export function SidebarHeader({ className, ...props }: SidebarHeaderProps) {
  return (
    <div
      data-slot="sidebar-header"
      className={joinClasses("flex flex-col gap-2 p-3", className)}
      {...props}
    />
  );
}

export interface SidebarContentProps extends React.ComponentPropsWithoutRef<"div"> {}

export function SidebarContent({ className, ...props }: SidebarContentProps) {
  return (
    <div
      data-slot="sidebar-content"
      className={joinClasses("flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 py-2", className)}
      {...props}
    />
  );
}

export interface SidebarFooterProps extends React.ComponentPropsWithoutRef<"div"> {}

export function SidebarFooter({ className, ...props }: SidebarFooterProps) {
  return (
    <div
      data-slot="sidebar-footer"
      className={joinClasses("mt-auto flex flex-col gap-2 p-3", className)}
      {...props}
    />
  );
}

export interface SidebarSeparatorProps extends React.ComponentPropsWithoutRef<typeof Separator> {}

export function SidebarSeparator({ className, ...props }: SidebarSeparatorProps) {
  return (
    <Separator
      data-slot="sidebar-separator"
      className={typeof className === "function" ? (state) => joinClasses("mx-2 w-auto border-sidebar-accent", className(state)) : joinClasses("mx-2 w-auto border-sidebar-accent", className)}
      {...props}
    />
  );
}

export interface SidebarGroupProps extends React.ComponentPropsWithoutRef<"div"> {}

export function SidebarGroup({ className, ...props }: SidebarGroupProps) {
  return (
    <div
      data-slot="sidebar-group"
      className={joinClasses("relative flex w-full min-w-0 flex-col p-1", className)}
      {...props}
    />
  );
}

export interface SidebarGroupLabelProps extends React.ComponentPropsWithoutRef<"div"> {}

export function SidebarGroupLabel({ className, ...props }: SidebarGroupLabelProps) {
  return (
    <div
      data-slot="sidebar-group-label"
      className={joinClasses(
        "flex h-7 shrink-0 items-center px-2 font-eyebrow text-(length:--text-xs) font-semibold uppercase tracking-wider text-sidebar-foreground/65 group-data-[collapsible=icon]/sidebar:hidden",
        className,
      )}
      {...props}
    />
  );
}

export interface SidebarGroupContentProps extends React.ComponentPropsWithoutRef<"div"> {}

export function SidebarGroupContent({ className, ...props }: SidebarGroupContentProps) {
  return (
    <div data-slot="sidebar-group-content" className={joinClasses("w-full", className)} {...props} />
  );
}

export interface SidebarMenuProps extends React.ComponentPropsWithoutRef<"ul"> {}

export function SidebarMenu({ className, ...props }: SidebarMenuProps) {
  return (
    <ul
      data-slot="sidebar-menu"
      className={joinClasses("flex w-full min-w-0 flex-col gap-1", className)}
      {...props}
    />
  );
}

export interface SidebarMenuItemProps extends React.ComponentPropsWithoutRef<"li"> {}

export function SidebarMenuItem({ className, ...props }: SidebarMenuItemProps) {
  return (
    <li
      data-slot="sidebar-menu-item"
      className={joinClasses("group/menu-item relative", className)}
      {...props}
    />
  );
}

export interface SidebarMenuButtonProps extends React.ComponentPropsWithoutRef<"button"> {
  isActive?: boolean;
  tooltip?: React.ReactNode;
  href?: string;
}

export function SidebarMenuButton({
  isActive = false,
  tooltip,
  href,
  className,
  children,
  ...props
}: SidebarMenuButtonProps) {
  const { state, isMobile } = useSidebar();

  const classes = joinClasses(
    "flex w-full cursor-pointer items-center gap-2.5 overflow-hidden rounded-field px-2.5 py-2 text-left font-label text-(length:--bk-input-font-size-sm) outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-2 focus-visible:outline-sidebar-ring focus-visible:outline-offset-1 disabled:pointer-events-none disabled:opacity-50 group-data-[collapsible=icon]/sidebar:justify-center group-data-[collapsible=icon]/sidebar:px-0 [&_svg]:size-4 [&_svg]:shrink-0",
    isActive && "bg-sidebar-primary font-medium text-sidebar-primary-foreground",
    className,
  );

  const element = href ? (
    <a
      href={href}
      data-slot="sidebar-menu-button"
      data-active={isActive || undefined}
      className={joinClasses(classes, "no-underline")}
    >
      {children}
    </a>
  ) : (
    <button
      type="button"
      data-slot="sidebar-menu-button"
      data-active={isActive || undefined}
      className={classes}
      {...props}
    >
      {children}
    </button>
  );

  if (!tooltip || state !== "collapsed" || isMobile) {
    return element;
  }

  return (
    <Tooltip>
      <TooltipTrigger render={element} />
      <TooltipContent side="right">{tooltip}</TooltipContent>
    </Tooltip>
  );
}

export interface SidebarMenuBadgeProps extends React.ComponentPropsWithoutRef<"span"> {}

export function SidebarMenuBadge({ className, ...props }: SidebarMenuBadgeProps) {
  return (
    <span
      data-slot="sidebar-menu-badge"
      className={joinClasses(
        "ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-sidebar-accent px-1.5 font-number text-(length:--text-xxs) font-medium text-sidebar-accent-foreground tabular-nums group-data-[collapsible=icon]/sidebar:hidden",
        className,
      )}
      {...props}
    />
  );
}

export interface SidebarMenuSubProps extends React.ComponentPropsWithoutRef<"ul"> {}

export function SidebarMenuSub({ className, ...props }: SidebarMenuSubProps) {
  return (
    <ul
      data-slot="sidebar-menu-sub"
      className={joinClasses(
        "mx-3.5 mt-1 flex flex-col gap-1 border-l border-sidebar-accent px-2.5 py-0.5 group-data-[collapsible=icon]/sidebar:hidden",
        className,
      )}
      {...props}
    />
  );
}

export interface SidebarMenuSubItemProps extends React.ComponentPropsWithoutRef<"li"> {}

export function SidebarMenuSubItem({ ...props }: SidebarMenuSubItemProps) {
  return <li data-slot="sidebar-menu-sub-item" {...props} />;
}

export interface SidebarMenuSubButtonProps extends React.ComponentPropsWithoutRef<"a"> {
  isActive?: boolean;
}

export function SidebarMenuSubButton({
  isActive = false,
  className,
  ...props
}: SidebarMenuSubButtonProps) {
  return (
    <a
      data-slot="sidebar-menu-sub-button"
      data-active={isActive || undefined}
      className={joinClasses(
        "flex items-center gap-2 rounded-field px-2 py-1.5 font-body text-(length:--text-xs) text-sidebar-foreground/80 no-underline transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
        isActive && "bg-sidebar-accent font-medium text-sidebar-accent-foreground",
        className,
      )}
      {...props}
    />
  );
}

SidebarProvider.displayName = "SidebarProvider";
Sidebar.displayName = "Sidebar";
SidebarTrigger.displayName = "SidebarTrigger";
SidebarInset.displayName = "SidebarInset";
SidebarHeader.displayName = "SidebarHeader";
SidebarContent.displayName = "SidebarContent";
SidebarFooter.displayName = "SidebarFooter";
SidebarSeparator.displayName = "SidebarSeparator";
SidebarGroup.displayName = "SidebarGroup";
SidebarGroupLabel.displayName = "SidebarGroupLabel";
SidebarGroupContent.displayName = "SidebarGroupContent";
SidebarMenu.displayName = "SidebarMenu";
SidebarMenuItem.displayName = "SidebarMenuItem";
SidebarMenuButton.displayName = "SidebarMenuButton";
SidebarMenuBadge.displayName = "SidebarMenuBadge";
SidebarMenuSub.displayName = "SidebarMenuSub";
SidebarMenuSubItem.displayName = "SidebarMenuSubItem";
SidebarMenuSubButton.displayName = "SidebarMenuSubButton";
