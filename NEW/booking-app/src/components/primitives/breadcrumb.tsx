import * as React from "react";
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { IconChevronRight, IconDots } from "@tabler/icons-react";

export type BreadcrumbSize = "sm" | "md" | "lg";

const SIZE_CLASSES: Record<BreadcrumbSize, string> = {
  sm: "text-(length:--text-xs)",
  md: "text-(length:--text-sm)",
  lg: "text-(length:--text-base)",
};

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface BreadcrumbItemEntry {
  label: React.ReactNode;
  href?: string;
}

export interface BreadcrumbProps extends React.ComponentPropsWithoutRef<"nav"> {
  size?: BreadcrumbSize;
  items?: BreadcrumbItemEntry[];
  separator?: React.ReactNode;
}

export function Breadcrumb({
  size = "md",
  items,
  separator,
  className,
  children,
  ...props
}: BreadcrumbProps) {
  return (
    <nav
      aria-label="Breadcrumb"
      data-slot="breadcrumb"
      data-size={size}
      className={joinClasses("font-body", SIZE_CLASSES[size], className)}
      {...props}
    >
      {items ? (
        <BreadcrumbList>
          {items.map((item, idx) => {
            const isLast = idx === items.length - 1;
            return (
              <React.Fragment key={idx}>
                <BreadcrumbItem>
                  {isLast || !item.href ? (
                    <BreadcrumbPage>{item.label}</BreadcrumbPage>
                  ) : (
                    <BreadcrumbLink href={item.href}>{item.label}</BreadcrumbLink>
                  )}
                </BreadcrumbItem>
                {!isLast ? <BreadcrumbSeparator>{separator}</BreadcrumbSeparator> : null}
              </React.Fragment>
            );
          })}
        </BreadcrumbList>
      ) : (
        children
      )}
    </nav>
  );
}

export interface BreadcrumbListProps extends React.ComponentPropsWithoutRef<"ol"> {}

export function BreadcrumbList({ className, ...props }: BreadcrumbListProps) {
  return (
    <ol
      data-slot="breadcrumb-list"
      className={joinClasses(
        "flex flex-wrap items-center gap-1.5 break-words text-(--bk-muted-foreground) sm:gap-2",
        className,
      )}
      {...props}
    />
  );
}

export interface BreadcrumbItemProps extends React.ComponentPropsWithoutRef<"li"> {}

export function BreadcrumbItem({ className, ...props }: BreadcrumbItemProps) {
  return (
    <li
      data-slot="breadcrumb-item"
      className={joinClasses("inline-flex items-center gap-1.5", className)}
      {...props}
    />
  );
}

export interface BreadcrumbLinkProps extends useRender.ComponentProps<"a"> {}

export function BreadcrumbLink({ className, render, ...props }: BreadcrumbLinkProps) {
  return useRender({
    defaultTagName: "a",
    render,
    props: mergeProps<"a">(
      {
        className: joinClasses(
          "rounded-hairline text-(--bk-muted-foreground) no-underline transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
          className,
        ),
      },
      {
        ...{ "data-slot": "breadcrumb-link" },
        ...props,
      },
    ),
  });
}

export interface BreadcrumbPageProps extends React.ComponentPropsWithoutRef<"span"> {}

export function BreadcrumbPage({ className, ...props }: BreadcrumbPageProps) {
  return (
    <span
      role="link"
      aria-disabled="true"
      aria-current="page"
      data-slot="breadcrumb-page"
      className={joinClasses("font-label font-medium text-foreground", className)}
      {...props}
    />
  );
}

export interface BreadcrumbSeparatorProps extends React.ComponentPropsWithoutRef<"li"> {}

export function BreadcrumbSeparator({
  children,
  className,
  ...props
}: BreadcrumbSeparatorProps) {
  return (
    <li
      role="presentation"
      aria-hidden="true"
      data-slot="breadcrumb-separator"
      className={joinClasses("inline-flex items-center text-(--bk-muted-foreground) [&>svg]:size-3.5", className)}
      {...props}
    >
      {children ?? <IconChevronRight data-slot="icon" aria-hidden="true" />}
    </li>
  );
}

export interface BreadcrumbEllipsisProps extends React.ComponentPropsWithoutRef<"span"> {}

export function BreadcrumbEllipsis({ className, ...props }: BreadcrumbEllipsisProps) {
  return (
    <span
      role="presentation"
      aria-hidden="true"
      data-slot="breadcrumb-ellipsis"
      className={joinClasses("inline-flex size-6 items-center justify-center text-(--bk-muted-foreground)", className)}
      {...props}
    >
      <IconDots data-slot="icon" aria-hidden="true" className="size-4" />
      <span className="sr-only">More</span>
    </span>
  );
}

Breadcrumb.displayName = "Breadcrumb";
BreadcrumbList.displayName = "BreadcrumbList";
BreadcrumbItem.displayName = "BreadcrumbItem";
BreadcrumbLink.displayName = "BreadcrumbLink";
BreadcrumbPage.displayName = "BreadcrumbPage";
BreadcrumbSeparator.displayName = "BreadcrumbSeparator";
BreadcrumbEllipsis.displayName = "BreadcrumbEllipsis";
