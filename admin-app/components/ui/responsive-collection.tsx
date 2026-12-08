"use client";

import * as React from "react";
import { LayoutGrid, List, Search, SlidersHorizontal } from "lucide-react";
import { Button } from "./button.tsx";
import { Card, CardContent } from "./card.tsx";
import { cn } from "../../lib/utils.ts";

export type CollectionViewMode = "grid" | "list";

export interface ResponsiveCollectionProps<T> {
  items: readonly T[];
  title?: string;
  description?: string;
  keyExtractor: (item: T, index: number) => string;
  renderCard: (item: T, index: number) => React.ReactNode;
  renderListItem: (item: T, index: number) => React.ReactNode;
  searchFilter?: (item: T, query: string) => boolean;
  searchPlaceholder?: string;
  defaultViewMode?: CollectionViewMode;
  emptyState?: React.ReactNode;
  primaryAction?: React.ReactNode;
  headerExtras?: React.ReactNode;
  className?: string;
}

export function ResponsiveCollection<T>({
  items,
  title,
  description,
  keyExtractor,
  renderCard,
  renderListItem,
  searchFilter,
  searchPlaceholder = "Filter items...",
  defaultViewMode = "grid",
  emptyState,
  primaryAction,
  headerExtras,
  className,
}: ResponsiveCollectionProps<T>) {
  const [viewMode, setViewMode] =
    React.useState<CollectionViewMode>(defaultViewMode);
  const [searchQuery, setSearchQuery] = React.useState("");

  const filteredItems = React.useMemo(() => {
    if (!searchFilter || !searchQuery.trim()) return items;
    return items.filter((item) => searchFilter(item, searchQuery.trim()));
  }, [items, searchFilter, searchQuery]);

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      {/* Header bar: Title, actions, search & view toggle */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {(title || description) && (
          <div className="flex flex-col">
            {title && (
              <h2 className="text-lg font-semibold tracking-tight text-foreground">
                {title}{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  ({filteredItems.length})
                </span>
              </h2>
            )}
            {description && (
              <p className="text-xs text-muted-foreground">{description}</p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {searchFilter && (
            <div className="relative min-w-[200px] flex-1 sm:w-64 sm:flex-none">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="h-9 w-full rounded-md border border-border bg-background pl-8 pr-3 text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          )}

          {headerExtras}

          {/* View mode toggle */}
          <div
            role="group"
            aria-label="View layout toggle"
            className="flex items-center rounded-md border border-border bg-muted/30 p-0.5"
          >
            <Button
              type="button"
              variant={viewMode === "grid" ? "secondary" : "ghost"}
              size="icon"
              aria-label="Grid card view"
              aria-pressed={viewMode === "grid"}
              onClick={() => setViewMode("grid")}
              className="h-7 w-7 rounded-xs"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant={viewMode === "list" ? "secondary" : "ghost"}
              size="icon"
              aria-label="List table view"
              aria-pressed={viewMode === "list"}
              onClick={() => setViewMode("list")}
              className="h-7 w-7 rounded-xs"
            >
              <List className="h-3.5 w-3.5" />
            </Button>
          </div>

          {primaryAction}
        </div>
      </div>

      {/* Collection items or Empty state */}
      {filteredItems.length === 0 ? (
        emptyState ?? (
          <Card className="border-dashed">
            <CardContent className="flex flex-col items-center justify-center p-8 text-center">
              <SlidersHorizontal className="h-8 w-8 text-muted-foreground/60 mb-2" />
              <p className="text-sm font-medium text-foreground">
                No matching items found
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                {searchQuery
                  ? "Try adjusting your search criteria"
                  : "No items currently registered in this section"}
              </p>
            </CardContent>
          </Card>
        )
      ) : viewMode === "grid" ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredItems.map((item, index) => (
            <React.Fragment key={keyExtractor(item, index)}>
              {renderCard(item, index)}
            </React.Fragment>
          ))}
        </div>
      ) : (
        <div className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card overflow-hidden">
          {filteredItems.map((item, index) => (
            <div
              key={keyExtractor(item, index)}
              className="p-3 transition-colors hover:bg-muted/40"
            >
              {renderListItem(item, index)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
