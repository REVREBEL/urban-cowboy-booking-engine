import * as React from "react";
import {
  IconArrowDown,
  IconArrowsSort,
  IconArrowUp,
  IconChevronLeft,
  IconChevronRight,
  IconSearch,
} from "@tabler/icons-react";
import {
  Checkbox,
  Empty,
  IconButton,
  Input,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@components/primitives";
import type { TableDensity } from "@components/primitives";

export type DataTableSortDirection = "asc" | "desc" | null;

export interface DataTableColumn<TData> {
  id: string;
  header: React.ReactNode;
  accessorKey?: keyof TData;
  accessorFn?: (row: TData) => string | number | boolean | null | undefined;
  cell?: (row: TData, index: number) => React.ReactNode;
  sortable?: boolean;
  numeric?: boolean;
  className?: string;
  headerClassName?: string;
}

export interface DataTableProps<TData> {
  data: TData[];
  columns: DataTableColumn<TData>[];
  getRowId?: (row: TData, index: number) => string;
  searchable?: boolean;
  searchPlaceholder?: string;
  selectable?: boolean;
  selectedRowIds?: string[];
  onSelectedRowIdsChange?: (ids: string[]) => void;
  pageSize?: number;
  loading?: boolean;
  emptyTitle?: React.ReactNode;
  emptyDescription?: React.ReactNode;
  toolbarActions?: React.ReactNode;
  density?: TableDensity;
  striped?: boolean;
  bordered?: boolean;
  onRowClick?: (row: TData, index: number) => void;
  className?: string;
}

function getCellPrimitiveValue<TData>(row: TData, col: DataTableColumn<TData>): string | number {
  if (col.accessorFn) {
    const val = col.accessorFn(row);
    return typeof val === "number" ? val : String(val ?? "");
  }
  if (col.accessorKey) {
    const val = row[col.accessorKey];
    return typeof val === "number" ? val : String(val ?? "");
  }
  return "";
}

export function DataTable<TData>({
  data,
  columns,
  getRowId,
  searchable = false,
  searchPlaceholder = "Filter rows...",
  selectable = false,
  selectedRowIds,
  onSelectedRowIdsChange,
  pageSize = 10,
  loading = false,
  emptyTitle = "No matching records",
  emptyDescription = "Try adjusting your search or filter criteria.",
  toolbarActions,
  density = "default",
  striped = false,
  bordered = true,
  onRowClick,
  className,
}: DataTableProps<TData>) {
  const [searchQuery, setSearchQuery] = React.useState("");
  const [sortState, setSortState] = React.useState<{
    columnId: string;
    direction: Exclude<DataTableSortDirection, null>;
  } | null>(null);
  const [pageIndex, setPageIndex] = React.useState(0);
  const [internalSelected, setInternalSelected] = React.useState<string[]>([]);

  const activeSelected = selectedRowIds ?? internalSelected;
  const setSelected = onSelectedRowIdsChange ?? setInternalSelected;

  const resolveRowId = React.useCallback(
    (row: TData, index: number) => (getRowId ? getRowId(row, index) : String(index)),
    [getRowId],
  );

  const filteredRows = React.useMemo(() => {
    const indexed = data.map((row, index) => ({ row, id: resolveRowId(row, index), index }));
    const query = searchQuery.trim().toLowerCase();
    if (!query) return indexed;
    return indexed.filter(({ row }) =>
      columns.some((col) => {
        const val = getCellPrimitiveValue(row, col);
        return String(val).toLowerCase().includes(query);
      }),
    );
  }, [data, columns, searchQuery, resolveRowId]);

  const sortedRows = React.useMemo(() => {
    if (!sortState) return filteredRows;
    const col = columns.find((c) => c.id === sortState.columnId);
    if (!col) return filteredRows;

    const factor = sortState.direction === "asc" ? 1 : -1;
    return [...filteredRows].sort((a, b) => {
      const av = getCellPrimitiveValue(a.row, col);
      const bv = getCellPrimitiveValue(b.row, col);
      if (typeof av === "number" && typeof bv === "number") {
        return (av - bv) * factor;
      }
      return String(av).localeCompare(String(bv)) * factor;
    });
  }, [filteredRows, columns, sortState]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const safePageIndex = Math.min(pageIndex, totalPages - 1);

  const pageRows = React.useMemo(() => {
    if (pageSize <= 0) return sortedRows;
    const start = safePageIndex * pageSize;
    return sortedRows.slice(start, start + pageSize);
  }, [sortedRows, safePageIndex, pageSize]);

  const handleSortToggle = (columnId: string) => {
    setSortState((prev) => {
      if (!prev || prev.columnId !== columnId) {
        return { columnId, direction: "asc" };
      }
      if (prev.direction === "asc") {
        return { columnId, direction: "desc" };
      }
      return null;
    });
  };

  const pageRowIds = pageRows.map((entry) => entry.id);
  const allPageSelected =
    pageRowIds.length > 0 && pageRowIds.every((id) => activeSelected.includes(id));
  const somePageSelected =
    pageRowIds.some((id) => activeSelected.includes(id)) && !allPageSelected;

  const toggleAllOnPage = (checked: boolean) => {
    if (checked) {
      const merged = Array.from(new Set([...activeSelected, ...pageRowIds]));
      setSelected(merged);
    } else {
      setSelected(activeSelected.filter((id) => !pageRowIds.includes(id)));
    }
  };

  const toggleRow = (id: string, checked: boolean) => {
    if (checked) {
      setSelected(activeSelected.includes(id) ? activeSelected : [...activeSelected, id]);
    } else {
      setSelected(activeSelected.filter((item) => item !== id));
    }
  };

  return (
    <div
      data-slot="data-table"
      className={["flex w-full flex-col gap-(--bk-form-label-gap)", className].filter(Boolean).join(" ")}
    >
      {(searchable || toolbarActions) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {searchable ? (
            <div className="w-full max-w-xs">
              <Input
                size="sm"
                value={searchQuery}
                onValueChange={(val) => {
                  setSearchQuery(val);
                  setPageIndex(0);
                }}
                placeholder={searchPlaceholder}
                leadingAddon={<IconSearch aria-hidden="true" className="size-4" />}
              />
            </div>
          ) : (
            <span />
          )}
          {toolbarActions ? (
            <div className="flex items-center gap-2">{toolbarActions}</div>
          ) : null}
        </div>
      )}

      <Table density={density} striped={striped} bordered={bordered}>
        <TableHeader>
          <TableRow>
            {selectable ? (
              <TableHead className="w-10">
                <Checkbox
                  size="sm"
                  aria-label="Select all rows on page"
                  checked={allPageSelected}
                  indeterminate={somePageSelected}
                  onCheckedChange={(checked) => toggleAllOnPage(checked)}
                />
              </TableHead>
            ) : null}
            {columns.map((col) => {
              const isSorted = sortState?.columnId === col.id ? sortState.direction : null;
              return (
                <TableHead
                  key={col.id}
                  numeric={col.numeric}
                  className={col.headerClassName}
                >
                  {col.sortable ? (
                    <button
                      type="button"
                      onClick={() => handleSortToggle(col.id)}
                      className={[
                        "inline-flex cursor-pointer items-center gap-1.5 rounded-hairline font-inherit hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
                        col.numeric && "flex-row-reverse",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                    >
                      <span>{col.header}</span>
                      {isSorted === "asc" ? (
                        <IconArrowUp aria-hidden="true" className="size-3.5 text-primary" />
                      ) : isSorted === "desc" ? (
                        <IconArrowDown aria-hidden="true" className="size-3.5 text-primary" />
                      ) : (
                        <IconArrowsSort aria-hidden="true" className="size-3.5 opacity-55" />
                      )}
                    </button>
                  ) : (
                    col.header
                  )}
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>

        <TableBody>
          {loading ? (
            Array.from({ length: Math.min(pageSize, 5) }, (_, idx) => (
              <TableRow key={`skeleton-${idx}`}>
                {selectable ? (
                  <TableCell>
                    <Skeleton variant="rounded" className="size-4" />
                  </TableCell>
                ) : null}
                {columns.map((col) => (
                  <TableCell key={col.id}>
                    <Skeleton variant="text" className="h-4 w-full" />
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : pageRows.length === 0 ? (
            <TableRow className="hover:bg-transparent">
              <TableCell
                colSpan={columns.length + (selectable ? 1 : 0)}
                className="p-4 text-center"
              >
                <Empty
                  size="sm"
                  variant="ghost"
                  title={emptyTitle}
                  description={emptyDescription}
                />
              </TableCell>
            </TableRow>
          ) : (
            pageRows.map(({ row, id, index }) => {
              const isSelected = activeSelected.includes(id);
              return (
                <TableRow
                  key={id}
                  data-state={isSelected ? "selected" : undefined}
                  onClick={onRowClick ? () => onRowClick(row, index) : undefined}
                  className={onRowClick ? "cursor-pointer" : undefined}
                >
                  {selectable ? (
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <Checkbox
                        size="sm"
                        aria-label={`Select row ${id}`}
                        checked={isSelected}
                        onCheckedChange={(checked) => toggleRow(id, checked)}
                      />
                    </TableCell>
                  ) : null}
                  {columns.map((col) => (
                    <TableCell
                      key={col.id}
                      numeric={col.numeric}
                      className={col.className}
                    >
                      {col.cell
                        ? col.cell(row, index)
                        : String(getCellPrimitiveValue(row, col))}
                    </TableCell>
                  ))}
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>

      {pageSize > 0 && sortedRows.length > pageSize ? (
        <div className="flex flex-wrap items-center justify-between gap-3 font-body text-(length:--text-xs) text-(--bk-muted-foreground)">
          <span>
            {selectable && activeSelected.length > 0
              ? `${activeSelected.length} selected · `
              : ""}
            Showing <span className="font-number tabular-nums">{safePageIndex * pageSize + 1}</span>–
            <span className="font-number tabular-nums">
              {Math.min((safePageIndex + 1) * pageSize, sortedRows.length)}
            </span>{" "}
            of <span className="font-number tabular-nums">{sortedRows.length}</span>
          </span>
          <div className="flex items-center gap-1.5">
            <IconButton
              size="xs"
              variant="outline"
              color="secondary"
              ariaLabel="Previous page"
              disabled={safePageIndex === 0}
              onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
              icon={<IconChevronLeft className="size-3.5" />}
            />
            <span className="px-2 font-number tabular-nums">
              {safePageIndex + 1} / {totalPages}
            </span>
            <IconButton
              size="xs"
              variant="outline"
              color="secondary"
              ariaLabel="Next page"
              disabled={safePageIndex >= totalPages - 1}
              onClick={() => setPageIndex((p) => Math.min(totalPages - 1, p + 1))}
              icon={<IconChevronRight className="size-3.5" />}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

DataTable.displayName = "DataTable";
