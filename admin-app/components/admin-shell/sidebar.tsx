"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ChevronDown, ChevronRight, X } from "lucide-react";
import {
  BLUEPRINT_GROUPS,
  type BlueprintGroupDefinition,
  type BlueprintPage,
} from "../../lib/blueprint-nav.ts";
import { useRateCardsFlag } from "../../lib/use-engine-options.ts";
import { Button } from "../ui/button.tsx";
import { cn } from "../../lib/utils.ts";

export interface AdminSidebarProps {
  isOpen?: boolean;
  onClose?: () => void;
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
  className?: string;
  systemRole?: "system_admin" | "system_support" | null;
}

export function AdminSidebar({
  isOpen = false,
  onClose,
  triggerRef,
  className,
  systemRole = null,
}: AdminSidebarProps) {
  const pathname = usePathname();
  const currentSlug = pathname ? pathname.replace(/^\//, "").split("/")[0] : "";

  // COW-146: pages behind the configurable-rate-cards flag stay hidden until
  // the engine option is enabled (the default). UI hiding only; the routes
  // themselves remain guarded server-side.
  // COW-146 review: the sidebar only needs the public flag, so it reads the
  // viewer-safe /api/engine-options/flags endpoint instead of the admin
  // resolver (no admin permission required, same flag-off fallback).
  const { rateCardsEnabled } = useRateCardsFlag();
  const isFlagHiddenPage = (page: BlueprintPage) =>
    !rateCardsEnabled && page.featureFlag === "configurable-rate-cards";

  // Expanded groups tracking - default all expanded
  const [expandedGroups, setExpandedGroups] = React.useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const group of BLUEPRINT_GROUPS) {
      initial[group.id] = true;
    }
    initial["design-layout-subgroup"] = false;
    return initial;
  });

  const toggleGroup = (groupId: string) => {
    setExpandedGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  };

  const renderPageItem = (page: BlueprintPage, isNested = false) => {
    const isActive = currentSlug === page.slug || pathname === page.path;

    return (
      <li key={page.slug}>
        <Link
          href={page.path}
          onClick={onClose}
          aria-current={isActive ? "page" : undefined}
          className={cn(
            "flex items-center px-3 py-2 text-sm transition-colors",
            isNested && "pl-6",
            isActive
              ? "bg-primary font-medium text-primary-foreground"
              : "text-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          <span className="truncate">{page.label}</span>
        </Link>
      </li>
    );
  };

  const renderGroup = (group: BlueprintGroupDefinition, idPrefix: "desktop" | "mobile") => {
    const isExpanded = !!expandedGroups[group.id];
    const contentId = `${idPrefix}-nav-group-${group.id}`;

    return (
      <div key={group.id} className="py-2">
        <button
          type="button"
          onClick={() => toggleGroup(group.id)}
          aria-expanded={isExpanded}
          aria-controls={contentId}
          className="flex w-full items-center justify-between px-3 py-1 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground transition-colors"
        >
          <div className="flex items-center gap-1.5 truncate">
            <span className="truncate">{group.title}</span>
          </div>
          {isExpanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-50" />
          )}
        </button>

        {isExpanded && (
          <ul id={contentId} className="mt-1 divide-y divide-sidebar-border/40 border border-sidebar-border/40">
            {[...group.pages].sort((a, b) => {
              const order = group.id === "commercial-engine" ? ["rates", "targeting", "policies", "upgrades", "add-ons", "recovery"]
                : group.id === "content-studio" ? ["wordsmith", "design-layout", "messaging", "media", "icons", "social-feed"]
                : group.id === "controls" ? ["users-access", "settings", "audit-log", "data-sync"] : [];
              return order.length ? order.indexOf(a.slug) - order.indexOf(b.slug) : 0;
            }).filter(page => !isFlagHiddenPage(page)).map(page => {
              if (page.slug !== "design-layout") return renderPageItem(page);
              const children = group.subgroups?.flatMap(subgroup => subgroup.pages.filter(p => !isFlagHiddenPage(p))) ?? [];
              const subId = `${idPrefix}-design-layout-subgroup`;
              const isSubExpanded = !!expandedGroups["design-layout-subgroup"] || children.some(p => p.slug === currentSlug);
              return (
                <li key={page.slug}>
                  <div className="flex items-center">
                    <Link href={page.path} onClick={onClose} aria-current={currentSlug === page.slug ? "page" : undefined}
                      className={cn("min-w-0 flex-1 px-3 py-2 text-sm", currentSlug === page.slug ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>
                      {page.label}
                    </Link>
                    {children.length > 0 && <button type="button" aria-label="Toggle Design + Layout pages" aria-controls={subId} aria-expanded={isSubExpanded}
                      onClick={() => toggleGroup("design-layout-subgroup")} className="p-2 hover:bg-muted">
                      {isSubExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    </button>}
                  </div>
                  {isSubExpanded && <ul id={subId}>{children.map(p => renderPageItem(p, true))}</ul>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  };

  const orderedGroupIds = ["the-collection", "stay", "commercial-engine", "eat-and-drink", "content-studio", "experiences", "signals", "controls"];
  const orderedGroups = orderedGroupIds.flatMap(id => BLUEPRINT_GROUPS.filter(group => group.id === id));
  const renderNavContent = (idPrefix: "desktop" | "mobile") => (
    <div className="flex h-full flex-col">
      {/* Brand Header */}
      <div className="flex items-start justify-between px-[18px] pt-[30px] pb-4">
        <Link href="/" onClick={onClose} className="block text-foreground" aria-label="Urban Cowboy Admin home">
          <span className="block font-heading text-[26px] leading-[0.9] font-bold tracking-tight">URBAN<br />COWBOY</span>
          <span className="mt-2 block text-xs text-muted-foreground">The Lodge · Admin</span>
        </Link>
        {onClose && idPrefix === "mobile" && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close navigation"
            className="h-8 w-8 lg:hidden"
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      {/* Blueprint Groups Navigation */}
      <nav
        aria-label={`${idPrefix === "mobile" ? "Mobile" : "Desktop"} Blueprint Navigation`}
        className="min-h-0 flex-1 overflow-y-auto px-[18px] py-2"
      >
        <div className="space-y-0">
          {orderedGroups.map((group) => renderGroup(group, idPrefix))}
        </div>
      </nav>

      {(systemRole === "system_admin" || systemRole === "system_support") && <div className="border-t border-sidebar-border px-[18px] py-3">
        <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">REVREBEL Internal</div>
        <ul className="space-y-1 text-sm">
          {systemRole === "system_admin" && <li><Link href="/system-admin" onClick={onClose} className="block rounded px-3 py-2 hover:bg-muted">System Administration</Link></li>}
          <li><Link href="/system-configuration" onClick={onClose} className="block rounded px-3 py-2 hover:bg-muted">System Configuration</Link></li>
          {systemRole === "system_admin" && <li><Link href="/system-access" onClick={onClose} className="block rounded px-3 py-2 hover:bg-muted">Internal Access</Link></li>}
        </ul>
      </div>}

      {/* Footer details */}
      <div className="border-t border-border px-[18px] py-4 text-xs text-muted-foreground">
        Urban Cowboy · Administration
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Persistent Sidebar */}
      <aside
        className={cn(
          "hidden w-[222px] shrink-0 border-r border-sidebar-border bg-sidebar text-sidebar-foreground lg:block",
          className,
        )}
      >
        <div className="sticky top-0 h-screen">{renderNavContent("desktop")}</div>
      </aside>

      {/* Mobile Drawer Sheet with Radix Dialog for focus trapping & restoration */}
      <DialogPrimitive.Root open={isOpen} onOpenChange={(open) => { if (!open) onClose?.(); }}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs transition-opacity data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 lg:hidden"
          />
          <DialogPrimitive.Content
            id="mobile-navigation-drawer"
            aria-describedby={undefined}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              triggerRef?.current?.focus();
            }}
            className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] border-r border-border bg-background shadow-2xl transition ease-in-out data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left duration-200 outline-none lg:hidden"
          >
            <DialogPrimitive.Title className="sr-only">
              Mobile Navigation Drawer
            </DialogPrimitive.Title>
            {renderNavContent("mobile")}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  );
}
