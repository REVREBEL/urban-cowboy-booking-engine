import * as React from "react";
import { IconChevronLeft, IconChevronRight, IconDots } from "@tabler/icons-react";
import { Button } from "@components/primitives";
import type { ButtonColor, ButtonSize } from "@components/primitives";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

function getPageRange(currentPage: number, totalPages: number, siblingCount: number): Array<number | "ellipsis"> {
  const totalNumbers = siblingCount * 2 + 5;
  if (totalPages <= totalNumbers) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const leftSibling = Math.max(currentPage - siblingCount, 1);
  const rightSibling = Math.min(currentPage + siblingCount, totalPages);
  const showLeftDots = leftSibling > 2;
  const showRightDots = rightSibling < totalPages - 1;

  if (!showLeftDots && showRightDots) {
    const leftCount = 3 + 2 * siblingCount;
    const leftRange = Array.from({ length: leftCount }, (_, i) => i + 1);
    return [...leftRange, "ellipsis", totalPages];
  }

  if (showLeftDots && !showRightDots) {
    const rightCount = 3 + 2 * siblingCount;
    const rightRange = Array.from(
      { length: rightCount },
      (_, i) => totalPages - rightCount + 1 + i,
    );
    return [1, "ellipsis", ...rightRange];
  }

  const middleRange = Array.from(
    { length: rightSibling - leftSibling + 1 },
    (_, i) => leftSibling + i,
  );
  return [1, "ellipsis", ...middleRange, "ellipsis", totalPages];
}

export interface PaginationProps extends React.ComponentPropsWithoutRef<"nav"> {
  page?: number;
  totalPages?: number;
  onPageChange?: (page: number) => void;
  siblingCount?: number;
  size?: ButtonSize;
  color?: ButtonColor;
  rounded?: boolean;
}

export function Pagination({
  page,
  totalPages,
  onPageChange,
  siblingCount = 1,
  size = "sm",
  color = "primary",
  rounded = false,
  className,
  children,
  ...props
}: PaginationProps) {
  const isDeclarative =
    page !== undefined && totalPages !== undefined && onPageChange !== undefined;

  const items = React.useMemo(
    () => (isDeclarative ? getPageRange(page, totalPages, siblingCount) : []),
    [isDeclarative, page, totalPages, siblingCount],
  );

  return (
    <nav
      role="navigation"
      aria-label="Pagination"
      data-slot="pagination"
      className={joinClasses("mx-auto flex w-full justify-center", className)}
      {...props}
    >
      {isDeclarative ? (
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious
              size={size}
              color={color}
              rounded={rounded}
              disabled={page <= 1}
              onClick={() => onPageChange(Math.max(1, page - 1))}
            />
          </PaginationItem>
          {items.map((entry, idx) => (
            <PaginationItem key={`${entry}-${idx}`}>
              {entry === "ellipsis" ? (
                <PaginationEllipsis />
              ) : (
                <PaginationLink
                  size={size}
                  color={color}
                  rounded={rounded}
                  isActive={entry === page}
                  onClick={() => onPageChange(entry)}
                >
                  {entry}
                </PaginationLink>
              )}
            </PaginationItem>
          ))}
          <PaginationItem>
            <PaginationNext
              size={size}
              color={color}
              rounded={rounded}
              disabled={page >= totalPages}
              onClick={() => onPageChange(Math.min(totalPages, page + 1))}
            />
          </PaginationItem>
        </PaginationContent>
      ) : (
        children
      )}
    </nav>
  );
}

export interface PaginationContentProps extends React.ComponentPropsWithoutRef<"ul"> {}

export function PaginationContent({ className, ...props }: PaginationContentProps) {
  return (
    <ul
      data-slot="pagination-content"
      className={joinClasses("flex flex-row flex-wrap items-center gap-1.5", className)}
      {...props}
    />
  );
}

export interface PaginationItemProps extends React.ComponentPropsWithoutRef<"li"> {}

export function PaginationItem({ ...props }: PaginationItemProps) {
  return <li data-slot="pagination-item" {...props} />;
}

export interface PaginationLinkProps extends React.ComponentPropsWithoutRef<typeof Button> {
  isActive?: boolean;
}

export function PaginationLink({
  isActive = false,
  size = "sm",
  color = "primary",
  className,
  ...props
}: PaginationLinkProps) {
  return (
    <Button
      aria-current={isActive ? "page" : undefined}
      variant={isActive ? "filled" : "transparent"}
      size={size}
      color={color}
      className={typeof className === "function" ? (state) => joinClasses("min-w-8 font-number tabular-nums", className(state)) : joinClasses("min-w-8 font-number tabular-nums", className)}
      {...props}
    />
  );
}

export interface PaginationPreviousProps extends React.ComponentPropsWithoutRef<typeof Button> {}

export function PaginationPrevious({
  size = "sm",
  color = "primary",
  className,
  children,
  ...props
}: PaginationPreviousProps) {
  return (
    <Button
      aria-label="Go to previous page"
      variant="outline"
      size={size}
      color={color}
      leadingIcon={<IconChevronLeft aria-hidden="true" className="size-4" />}
      className={className}
      {...props}
    >
      {children ?? <span className="hidden sm:inline">Previous</span>}
    </Button>
  );
}

export interface PaginationNextProps extends React.ComponentPropsWithoutRef<typeof Button> {}

export function PaginationNext({
  size = "sm",
  color = "primary",
  className,
  children,
  ...props
}: PaginationNextProps) {
  return (
    <Button
      aria-label="Go to next page"
      variant="outline"
      size={size}
      color={color}
      trailingIcon={<IconChevronRight aria-hidden="true" className="size-4" />}
      className={className}
      {...props}
    >
      {children ?? <span className="hidden sm:inline">Next</span>}
    </Button>
  );
}

export interface PaginationEllipsisProps extends React.ComponentPropsWithoutRef<"span"> {}

export function PaginationEllipsis({ className, ...props }: PaginationEllipsisProps) {
  return (
    <span
      aria-hidden="true"
      data-slot="pagination-ellipsis"
      className={joinClasses(
        "inline-flex size-8 items-center justify-center text-(--bk-muted-foreground)",
        className,
      )}
      {...props}
    >
      <IconDots data-slot="icon" aria-hidden="true" className="size-4" />
      <span className="sr-only">More pages</span>
    </span>
  );
}

Pagination.displayName = "Pagination";
PaginationContent.displayName = "PaginationContent";
PaginationItem.displayName = "PaginationItem";
PaginationLink.displayName = "PaginationLink";
PaginationPrevious.displayName = "PaginationPrevious";
PaginationNext.displayName = "PaginationNext";
PaginationEllipsis.displayName = "PaginationEllipsis";
