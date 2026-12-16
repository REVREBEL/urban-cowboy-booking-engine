"use client";

/**
 * COW-166 — Read-Only Audit Log Console (`admin-app/components/audit-sync/AuditLogPanel.tsx`).
 *
 * Displays tenant- and property-scoped administrative audit history from D1
 * `audit_logs`. Strictly read-only: no mutation controls exist, sensitive
 * metadata keys/values are redacted server-side before reaching the browser,
 * and historical referents whose target entities were deleted remain visible.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Eye,
  History,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import type { DashboardApi } from "../../../src/dashboard/api.ts";
import type {
  AuditLogEntryDto,
  AuditLogPageResponse,
} from "../../../src/types/audit-sync-contracts.ts";
import { createAdminDashboardApi } from "../../lib/dashboard-api.ts";
import { useAdminProperty } from "../../lib/property-context.tsx";
import { Button } from "../ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../ui/card.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import { TableDefinitionHeader } from "../ui/schema-help.tsx";

const INPUT_CLASS =
  "w-full rounded-md border border-input bg-background px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring";

function formatTimestamp(value: string | null | undefined): string {
  if (!value) return "—";
  const normalized = value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function summarizeMetadata(entry: AuditLogEntryDto): string {
  const meta = entry.metadata ?? {};
  const keys = Object.keys(meta);
  if (keys.length === 0) return "No metadata";
  const parts: string[] = [];
  if (typeof meta.reason === "string" && meta.reason.trim()) {
    parts.push(`reason: ${meta.reason}`);
  }
  if (typeof meta.revisionId === "string") {
    parts.push(`revision: ${meta.revisionId}`);
  }
  if (typeof meta.fromRevisionId === "string" || typeof meta.toRevisionId === "string") {
    parts.push(`${meta.fromRevisionId ?? "—"} → ${meta.toRevisionId ?? "—"}`);
  }
  if (typeof meta.errorCode === "string") {
    parts.push(`error: ${meta.errorCode}`);
  }
  if (meta.counts && typeof meta.counts === "object" && !Array.isArray(meta.counts)) {
    const counts = meta.counts as Record<string, unknown>;
    parts.push(
      `processed: ${counts.totalProcessed ?? 0}, inserted: ${counts.insertedCount ?? 0}, updated: ${counts.updatedCount ?? 0}, unchanged: ${counts.unchangedCount ?? 0}`,
    );
  }
  if (parts.length > 0) return parts.join(" · ");
  return JSON.stringify(meta);
}

export function AuditLogPanel({ api: externalApi }: { api?: DashboardApi }) {
  const { currentProperty } = useAdminProperty();
  const scopedLocationId =
    currentProperty.isPortfolio || !currentProperty.id || currentProperty.id === "all"
      ? undefined
      : currentProperty.id;

  const defaultApi = useMemo(
    () => createAdminDashboardApi({ locationId: scopedLocationId }),
    [scopedLocationId],
  );
  const api = externalApi ?? defaultApi;

  const [data, setData] = useState<AuditLogPageResponse | null>(null);
  const [items, setItems] = useState<AuditLogEntryDto[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [targetTypeFilter, setTargetTypeFilter] = useState("");
  const [actorFilter, setActorFilter] = useState("");

  // Inspect dialog
  const [selectedEntry, setSelectedEntry] = useState<AuditLogEntryDto | null>(null);

  const buildQueryParams = useCallback(
    (cursor?: string | null) => {
      const params: Record<string, string | number | undefined> = {
        limit: 50,
      };
      if (scopedLocationId) params.location = scopedLocationId;
      if (searchQuery.trim()) params.q = searchQuery.trim();
      if (actionFilter) params.action = actionFilter;
      if (targetTypeFilter) params.targetType = targetTypeFilter;
      if (actorFilter.trim()) params.actor = actorFilter.trim();
      if (cursor) params.cursor = cursor;
      return params;
    },
    [scopedLocationId, searchQuery, actionFilter, targetTypeFilter, actorFilter],
  );

  const loadAuditLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<AuditLogPageResponse>(
        "/api/admin/audit-logs",
        buildQueryParams(null),
      );
      setData(res);
      setItems(res.items ?? []);
      setNextCursor(res.nextCursor ?? null);
    } catch (err) {
      const code = (err as { code?: string | null })?.code;
      setError(code || (err instanceof Error ? err.message : "Failed to load audit log."));
    } finally {
      setLoading(false);
    }
  }, [api, buildQueryParams]);

  useEffect(() => {
    void loadAuditLogs();
  }, [loadAuditLogs]);

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const res = await api.get<AuditLogPageResponse>(
        "/api/admin/audit-logs",
        buildQueryParams(nextCursor),
      );
      setItems((prev) => [...prev, ...(res.items ?? [])]);
      setNextCursor(res.nextCursor ?? null);
    } catch (err) {
      const code = (err as { code?: string | null })?.code;
      setError(code || (err instanceof Error ? err.message : "Failed to load next page."));
    } finally {
      setLoadingMore(false);
    }
  };

  const redactedCount = useMemo(
    () => items.filter((item) => item.metadataRedacted).length,
    [items],
  );
  const historicalCount = useMemo(
    () => items.filter((item) => Boolean(item.targetId) && !item.targetExists).length,
    [items],
  );

  return (
    <div className="flex flex-col gap-6" data-testid="audit-log-panel">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold text-foreground">Audit Log</h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
              <Lock className="h-3 w-3" />
              Read-only System Ledger
            </span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Immutable administrative action trail with scoped visibility and automatic secret/PII
            redaction.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void loadAuditLogs()}
          disabled={loading}
        >
          {loading ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          )}
          Refresh Ledger
        </Button>
      </div>

      {/* Schema Definition Help */}
      <TableDefinitionHeader tableName="audit_logs" />

      {/* Error Alert */}
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Active Scope</CardDescription>
            <CardTitle className="text-base font-semibold text-foreground">
              {scopedLocationId
                ? currentProperty.name
                : data?.scope === "portfolio"
                  ? "Portfolio-wide"
                  : "Authorized Properties"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Tenant: <span className="font-mono text-foreground">{data?.tenantId ?? "—"}</span>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Loaded Events</CardDescription>
            <CardTitle className="text-2xl font-bold text-foreground">{items.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Ordered newest-first by UTC timestamp.
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Redacted Entries</CardDescription>
            <CardTitle className="text-2xl font-bold text-foreground">{redactedCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Secrets, tokens, and PII stripped before response.
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Historical Referents</CardDescription>
            <CardTitle className="text-2xl font-bold text-foreground">{historicalCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Audit records preserved after target deletion.
          </CardContent>
        </Card>
      </div>

      {/* Filter Bar */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <Search className="h-4 w-4 text-primary" />
            Filter Scoped Audit History
          </CardTitle>
          <CardDescription className="text-xs">
            Narrow entries by action classification, target entity type, actor, or identifier.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <label htmlFor="audit-search-input" className="text-xs font-medium text-foreground">
                Search
              </label>
              <input
                id="audit-search-input"
                type="search"
                className={INPUT_CLASS}
                placeholder="Action, actor, or target ID..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="audit-action-filter" className="text-xs font-medium text-foreground">
                Action
              </label>
              <select
                id="audit-action-filter"
                className={INPUT_CLASS}
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
              >
                <option value="">All actions</option>
                {(data?.filters.actions ?? []).map((act) => (
                  <option key={act} value={act}>
                    {act}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="audit-target-type-filter"
                className="text-xs font-medium text-foreground"
              >
                Target Type
              </label>
              <select
                id="audit-target-type-filter"
                className={INPUT_CLASS}
                value={targetTypeFilter}
                onChange={(e) => setTargetTypeFilter(e.target.value)}
              >
                <option value="">All target types</option>
                {(data?.filters.targetTypes ?? []).map((tt) => (
                  <option key={tt} value={tt}>
                    {tt}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="audit-actor-filter" className="text-xs font-medium text-foreground">
                Actor
              </label>
              <input
                id="audit-actor-filter"
                type="text"
                className={INPUT_CLASS}
                placeholder="Filter by actor..."
                value={actorFilter}
                onChange={(e) => setActorFilter(e.target.value)}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Audit Ledger Table */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <History className="h-4 w-4 text-primary" />
                Audit Ledger Entries
              </CardTitle>
              <CardDescription className="text-xs">
                Append-only administrative evidence. All sensitive metadata fields are redacted.
              </CardDescription>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="h-3 w-3" />
              Redaction Active
            </span>
          </div>
        </CardHeader>
        <CardContent>
          {loading && items.length === 0 ? (
            <div className="flex items-center justify-center py-8 text-xs text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading scoped audit history...
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-md border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
              No audit log entries match the active scope and filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Timestamp (UTC)</th>
                    <th className="py-2 px-3 font-medium">Action</th>
                    <th className="py-2 px-3 font-medium">Actor</th>
                    <th className="py-2 px-3 font-medium">Target</th>
                    <th className="py-2 px-3 font-medium">Scope</th>
                    <th className="py-2 px-3 font-medium">Redacted Summary</th>
                    <th className="py-2 pl-3 text-right font-medium">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {items.map((entry) => (
                    <tr key={entry.id} className="align-top">
                      <td className="py-2.5 pr-3 whitespace-nowrap text-muted-foreground">
                        {formatTimestamp(entry.createdAt)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="rounded bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-medium text-primary">
                          {entry.action}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-foreground">
                        {entry.actor ?? "system"}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-medium text-foreground">
                            {entry.targetLabel ?? entry.targetId ?? "—"}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                            {entry.targetType && (
                              <span className="font-mono">{entry.targetType}</span>
                            )}
                            {entry.targetId && (
                              <span className="font-mono text-muted-foreground/80">
                                ({entry.targetId})
                              </span>
                            )}
                            {entry.targetId && !entry.targetExists && (
                              <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                                Historical referent
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="rounded bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                          {entry.locationName ?? entry.locationId ?? "Portfolio"}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 max-w-xs">
                        <div className="truncate text-muted-foreground">
                          {summarizeMetadata(entry)}
                        </div>
                        {entry.metadataRedacted && (
                          <div className="mt-1 flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-400">
                            <Lock className="h-2.5 w-2.5 shrink-0" />
                            <span>
                              Redacted: {entry.redactedKeys.join(", ") || "sensitive fields"}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setSelectedEntry(entry)}
                        >
                          <Eye className="mr-1 h-3.5 w-3.5" />
                          Inspect
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {nextCursor && (
            <div className="mt-4 flex justify-center">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleLoadMore()}
                disabled={loadingMore}
              >
                {loadingMore && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                Load More Entries
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Read-Only Entry Inspection Dialog */}
      <Dialog
        open={selectedEntry !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedEntry(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Audit Entry Evidence</DialogTitle>
            <DialogDescription>
              Read-only record from <code className="font-mono">audit_logs</code>. Sensitive
              fields are redacted server-side.
            </DialogDescription>
          </DialogHeader>
          {selectedEntry && (
            <div className="space-y-3 py-2 text-xs">
              <div className="grid gap-2 sm:grid-cols-2 rounded-md border border-border bg-muted/30 p-3 font-mono text-[11px]">
                <div>
                  <span className="text-muted-foreground">ID: </span>
                  <span className="text-foreground">{selectedEntry.id}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Created At: </span>
                  <span className="text-foreground">{selectedEntry.createdAt}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Action: </span>
                  <span className="text-foreground">{selectedEntry.action}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Actor: </span>
                  <span className="text-foreground">{selectedEntry.actor ?? "system"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Target Type: </span>
                  <span className="text-foreground">{selectedEntry.targetType ?? "—"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Target ID: </span>
                  <span className="text-foreground">{selectedEntry.targetId ?? "—"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Scope: </span>
                  <span className="text-foreground">
                    {selectedEntry.locationName ?? selectedEntry.locationId ?? "Portfolio"}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Redacted: </span>
                  <span className="text-foreground">
                    {selectedEntry.metadataRedacted
                      ? `Yes (${selectedEntry.redactedKeys.join(", ")})`
                      : "None"}
                  </span>
                </div>
              </div>
              <div className="space-y-1">
                <p className="font-medium text-foreground">Sanitized Metadata JSON</p>
                <pre className="max-h-60 overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-[11px] text-foreground">
                  {JSON.stringify(selectedEntry.metadata, null, 2)}
                </pre>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setSelectedEntry(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
