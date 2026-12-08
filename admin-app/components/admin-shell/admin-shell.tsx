"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, Home } from "lucide-react";
import { AdminSidebar } from "./sidebar.tsx";
import { PropertySelector } from "../ui/property-selector.tsx";
import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "../ui/breadcrumb.tsx";
import { Button } from "../ui/button.tsx";
import { SignOutButton } from "../SignOutButton.tsx";
import { getBlueprintPageBySlug } from "../../lib/blueprint-nav.ts";
import { cn } from "../../lib/utils.ts";

export interface AdminShellProps {
  children: React.ReactNode;
  userEmail?: string;
  isAdmin?: boolean;
  className?: string;
}

export function AdminShell({
  children,
  userEmail = "Authenticated",
  isAdmin = false,
  className,
}: AdminShellProps) {
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const pathname = usePathname();

  // Close mobile nav on route change
  React.useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname]);

  // Compute breadcrumbs
  const currentSlug = pathname ? pathname.replace(/^\//, "").split("/")[0] : "";
  const currentPage = currentSlug ? getBlueprintPageBySlug(currentSlug) : null;

  return (
    <div className={cn("min-h-screen bg-background text-foreground flex", className)}>
      {/* Skip link for keyboard accessibility */}
      <a
        href="#admin-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:border focus:border-border focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-md"
      >
        Skip to main content
      </a>

      {/* Admin Sidebar (Desktop persistent + Mobile sheet) */}
      <AdminSidebar
        isOpen={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
      />

      {/* Main Content Column */}
      <div className="flex flex-1 flex-col min-w-0">
        {/* Top Header */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-background/95 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            {/* Mobile menu trigger */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Open navigation menu"
              onClick={() => setMobileNavOpen(true)}
              className="h-8 w-8 lg:hidden shrink-0"
            >
              <Menu className="h-4 w-4" />
            </Button>

            {/* Breadcrumb Trail */}
            <Breadcrumb className="hidden sm:block truncate">
              <BreadcrumbList>
                <BreadcrumbItem>
                  <BreadcrumbLink asChild>
                    <Link href="/" className="flex items-center gap-1">
                      <Home className="h-3.5 w-3.5" />
                      <span className="sr-only">Home</span>
                    </Link>
                  </BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator />

                {currentPage ? (
                  <>
                    <BreadcrumbItem>
                      <span className="text-muted-foreground">
                        {currentPage.group}
                      </span>
                    </BreadcrumbItem>
                    {currentPage.subgroup && (
                      <>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                          <span className="text-muted-foreground">
                            {currentPage.subgroup}
                          </span>
                        </BreadcrumbItem>
                      </>
                    )}
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                      <BreadcrumbPage>{currentPage.label}</BreadcrumbPage>
                    </BreadcrumbItem>
                  </>
                ) : (
                  <BreadcrumbItem>
                    <BreadcrumbPage>Dashboard Overview</BreadcrumbPage>
                  </BreadcrumbItem>
                )}
              </BreadcrumbList>
            </Breadcrumb>
          </div>

          {/* Right Header Actions */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Multi-Property Selector */}
            <PropertySelector />

            {/* User Session & Role */}
            <div className="flex items-center gap-2 pl-2 border-l border-border">
              {isAdmin && (
                <span className="hidden sm:inline-flex rounded border border-border bg-muted/50 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                  Admin
                </span>
              )}
              <span
                className="hidden md:inline-block max-w-[150px] truncate text-xs text-muted-foreground"
                title={userEmail}
              >
                {userEmail}
              </span>
              <SignOutButton />
            </div>
          </div>
        </header>

        {/* Main Content View */}
        <main
          id="admin-main"
          tabIndex={-1}
          className="flex-1 overflow-x-hidden p-4 sm:p-6 lg:p-8 outline-none"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
