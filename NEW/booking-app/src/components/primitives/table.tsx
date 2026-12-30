import * as React from "react";

export type TableDensity = "default" | "compact";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface TableProps extends React.ComponentPropsWithoutRef<"table"> {
  density?: TableDensity;
  striped?: boolean;
  bordered?: boolean;
  containerClassName?: string;
}

export function Table({
  density = "default",
  striped = false,
  bordered = false,
  containerClassName,
  className,
  ...props
}: TableProps) {
  return (
    <div
      data-slot="table-container"
      data-density={density}
      data-striped={striped ? "true" : undefined}
      data-bordered={bordered ? "true" : undefined}
      className={joinClasses(
        "group/table relative w-full overflow-x-auto",
        bordered &&
          "rounded-card-sm border-(length:--bk-card-border-width) border-(--bk-border)",
        containerClassName,
      )}
    >
      <table
        data-slot="table"
        className={joinClasses(
          "w-full caption-bottom border-collapse font-body text-(length:--text-sm) text-foreground",
          className,
        )}
        {...props}
      />
    </div>
  );
}

export interface TableHeaderProps extends React.ComponentPropsWithoutRef<"thead"> {}

export function TableHeader({ className, ...props }: TableHeaderProps) {
  return (
    <thead
      data-slot="table-header"
      className={joinClasses("[&_tr]:border-b [&_tr]:border-(--bk-border)", className)}
      {...props}
    />
  );
}

export interface TableBodyProps extends React.ComponentPropsWithoutRef<"tbody"> {}

export function TableBody({ className, ...props }: TableBodyProps) {
  return (
    <tbody
      data-slot="table-body"
      className={joinClasses("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  );
}

export interface TableFooterProps extends React.ComponentPropsWithoutRef<"tfoot"> {}

export function TableFooter({ className, ...props }: TableFooterProps) {
  return (
    <tfoot
      data-slot="table-footer"
      className={joinClasses(
        "border-t border-(--bk-border) bg-muted/50 font-medium [&>tr]:last:border-b-0",
        className,
      )}
      {...props}
    />
  );
}

export interface TableRowProps extends React.ComponentPropsWithoutRef<"tr"> {}

export function TableRow({ className, ...props }: TableRowProps) {
  return (
    <tr
      data-slot="table-row"
      className={joinClasses(
        "border-b border-(--bk-border) transition-colors hover:bg-muted/40 data-[state=selected]:bg-muted group-data-[striped=true]/table:even:bg-muted/25",
        className,
      )}
      {...props}
    />
  );
}

export interface TableHeadProps extends React.ComponentPropsWithoutRef<"th"> {
  numeric?: boolean;
}

export function TableHead({ numeric = false, className, ...props }: TableHeadProps) {
  return (
    <th
      data-slot="table-head"
      className={joinClasses(
        "h-10 px-3 align-middle font-label text-(length:--text-xs) font-semibold tracking-wide text-(--bk-muted-foreground) whitespace-nowrap [&:has([role=checkbox])]:pr-0 group-data-[density=compact]/table:h-8 group-data-[density=compact]/table:px-2",
        numeric ? "text-right" : "text-left",
        className,
      )}
      {...props}
    />
  );
}

export interface TableCellProps extends React.ComponentPropsWithoutRef<"td"> {
  numeric?: boolean;
}

export function TableCell({ numeric = false, className, ...props }: TableCellProps) {
  return (
    <td
      data-slot="table-cell"
      className={joinClasses(
        "px-3 py-2.5 align-middle [&:has([role=checkbox])]:pr-0 group-data-[density=compact]/table:px-2 group-data-[density=compact]/table:py-1.5",
        numeric ? "font-number text-right tabular-nums" : "font-body",
        className,
      )}
      {...props}
    />
  );
}

export interface TableCaptionProps extends React.ComponentPropsWithoutRef<"caption"> {}

export function TableCaption({ className, ...props }: TableCaptionProps) {
  return (
    <caption
      data-slot="table-caption"
      className={joinClasses(
        "mt-3 font-body text-(length:--text-xs) text-(--bk-muted-foreground)",
        className,
      )}
      {...props}
    />
  );
}

Table.displayName = "Table";
TableHeader.displayName = "TableHeader";
TableBody.displayName = "TableBody";
TableFooter.displayName = "TableFooter";
TableRow.displayName = "TableRow";
TableHead.displayName = "TableHead";
TableCell.displayName = "TableCell";
TableCaption.displayName = "TableCaption";
