"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ChevronDown, ChevronRight, X, Sparkles } from "lucide-react";
import {
  BLUEPRINT_GROUPS,
  type BlueprintGroupDefinition,
  type BlueprintPage,
} from "../../lib/blueprint-nav.ts";
import { getNavIcon } from "./icons.tsx";
import { useRateCardsFlag } from "../../lib/use-engine-options.ts";
import { Button } from "../ui/button.tsx";
import { cn } from "../../lib/utils.ts";

export interface AdminSidebarProps {
  isOpen?: boolean;
  onClose?: () => void;
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
  className?: string;
}

export function AdminSidebar({
  isOpen = false,
  onClose,
  triggerRef,
  className,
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
    initial["design-layout-subgroup"] = true;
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
    const PageIcon = getNavIcon(page.iconName);

    return (
      <li key={page.slug}>
        <Link
          href={page.path}
          onClick={onClose}
          aria-current={isActive ? "page" : undefined}
          className={cn(
            "group flex items-center justify-between rounded-md px-2.5 py-1.5 text-xs transition-colors",
            isNested && "pl-6",
            isActive
              ? "bg-primary font-medium text-primary-foreground shadow-xs"
              : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
          )}
        >
          <div className="flex min-w-0 items-center gap-2">
            <PageIcon
              className={cn(
                "h-3.5 w-3.5 shrink-0 transition-colors",
                isActive
                  ? "text-primary-foreground"
                  : "text-muted-foreground group-hover:text-foreground",
              )}
            />
            <span className="truncate">{page.label}</span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {page.isDelivered ? (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.2 text-[9px] font-semibold uppercase tracking-wider",
                  isActive
                    ? "bg-primary-foreground/20 text-primary-foreground"
                    : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
                )}
                title="Delivered live panel"
              >
                Live
              </span>
            ) : (
              <span
                className={cn(
                  "rounded px-1 py-0.2 text-[9px] tracking-wide",
                  isActive
                    ? "bg-primary-foreground/15 text-primary-foreground"
                    : "text-muted-foreground/60",
                )}
              >
                {page.classification}
              </span>
            )}
          </div>
        </Link>
      </li>
    );
  };

  const renderGroup = (group: BlueprintGroupDefinition, idPrefix: "desktop" | "mobile") => {
    const isExpanded = !!expandedGroups[group.id];
    const GroupIcon = getNavIcon(group.iconName);
    const contentId = `${idPrefix}-nav-group-${group.id}`;

    return (
      <div key={group.id} className="py-2">
        <button
          type="button"
          onClick={() => toggleGroup(group.id)}
          aria-expanded={isExpanded}
          aria-controls={contentId}
          className="flex w-full items-center justify-between px-2.5 py-1 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground transition-colors"
        >
          <div className="flex items-center gap-1.5 truncate">
            <GroupIcon className="h-3.5 w-3.5 shrink-0 opacity-70" />
            <span className="truncate">{group.title}</span>
          </div>
          {isExpanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-50" />
          )}
        </button>

        {isExpanded && (
          <ul id={contentId} className="mt-1 space-y-0.5">
            {group.pages
              .filter((page) => !isFlagHiddenPage(page))
              .map((page) => renderPageItem(page))}

            {/* Render nested subgroups (e.g. Design + Layout) */}
            {group.subgroups?.map((subgroup) => {
              const visibleSubgroupPages = subgroup.pages.filter((p) => !isFlagHiddenPage(p));
              if (visibleSubgroupPages.length === 0) return null;
              const subId = `${idPrefix}-design-layout-subgroup`;
              const isSubExpanded = !!expandedGroups["design-layout-subgroup"];
              const SubIcon = getNavIcon(subgroup.iconName);

              return (
                <li key={subgroup.title} className="pt-1">
                  <button
                    type="button"
                    onClick={() => toggleGroup("design-layout-subgroup")}
                    aria-expanded={isSubExpanded}
                    aria-controls={subId}
                    className="flex w-full items-center justify-between pl-3 pr-2 py-1 text-left text-[11px] font-medium text-muted-foreground hover:text-foreground"
                  >
                    <div className="flex items-center gap-1.5 truncate">
                      <SubIcon className="h-3 w-3 shrink-0 opacity-70" />
                      <span className="truncate">{subgroup.title}</span>
                    </div>
                    {isSubExpanded ? (
                      <ChevronDown className="h-3 w-3 shrink-0 opacity-50" />
                    ) : (
                      <ChevronRight className="h-3 w-3 shrink-0 opacity-50" />
                    )}
                  </button>
                  {isSubExpanded && (
                    <ul id={subId} className="mt-0.5 space-y-0.5">
                      {visibleSubgroupPages.map((p) => renderPageItem(p, true))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  };

  const renderNavContent = (idPrefix: "desktop" | "mobile") => (
    <div className="flex h-full flex-col">
      {/* Brand Header */}
      <div className="flex items-center justify-between border-b border-border px-4 py-3.5">
        <Link
          href="/"
          onClick={onClose}
          className="flex items-center gap-2 font-semibold text-sm tracking-tight text-foreground"
        >
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Sparkles className="h-3.5 w-3.5" />
          </div>
          <span>Urban Cowboy</span>
          <span className="rounded border border-border px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
            Admin v2.9
          </span>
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
        className="flex-1 overflow-y-auto px-2 py-3"
      >
        <div className="divide-y divide-border/60">
          {BLUEPRINT_GROUPS.map((group) => renderGroup(group, idPrefix))}
        </div>
      </nav>

      {/* Footer details */}
      <div className="border-t border-border p-3 text-[11px] text-muted-foreground">
        <div className="flex items-center justify-between">
          <span>Master Blueprint</span>
          <span className="font-mono text-[10px]">30 Pages</span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Persistent Sidebar */}
      <aside
        className={cn(
          "hidden w-64 shrink-0 border-r border-border bg-card lg:block",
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
