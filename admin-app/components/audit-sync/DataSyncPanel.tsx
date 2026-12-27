"use client";

/**
 * COW-166 — Data Sync Console (`admin-app/components/audit-sync/DataSyncPanel.tsx`).
 *
 * Displays Mews reference sync status (`mews_reference_sync`, `mews_mappings`),
 * stale/failure/unreconciled visibility, canonical drift diagnostics, and
 * authorized idempotent reference sync controls (`POST /api/admin/data-sync/mews-references`)
 * through the existing Mews `configuration/get` distributor service without
 * changing transactional authority.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { DashboardApi } from "../../../src/dashboard/api.ts";
import {
  STABLE_MEWS_REFERENCE_TYPES,
  type DataSyncStatusResponse,
  type MewsReferenceSyncItemDto,
  type SyncHealthState,
} from "../../../src/types/audit-sync-contracts.ts";
import type {
  CdnImageSyncItem,
  CdnImageSyncResponse,
} from "../../../src/types/cdn-image-sync-contracts.ts";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs.tsx";
import { TableDefinitionHeader } from "../ui/schema-help.tsx";
import { Input } from "../ui/input.tsx";
import { NativeSelect } from "../ui/native-select.tsx";


const INPUT_CLASS =
  "w-full";

function formatTimestamp(value: string | null | undefined): string {
  if (!value) return "Never";
  const normalized = value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function healthBadgeTone(state: SyncHealthState): string {
  switch (state) {
    case "healthy":
      return "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400";
    case "stale":
      return "bg-amber-500/10 text-amber-600 dark:text-amber-400";
    case "unreconciled":
      return "bg-sky-500/10 text-sky-600 dark:text-sky-400";
    case "failed":
      return "bg-destructive/10 text-destructive";
  }
}

interface SyncTriggerResult {
  ok: boolean;
  syncedAt: string;
  idempotentReplay: boolean;
  counts: {
    totalProcessed: number;
    insertedCount: number;
    updatedCount: number;
    unchangedCount: number;
    reconciledCount: number;
    retiredCount: number;
    staleMappingsCount: number;
  };
  auditId: string;
}

function cdnItemLabel(item: CdnImageSyncItem): string {
  return item.filename || item.providerId || item.mediaAssetId || "Unknown image";
}

function CdnImageSyncSummary({
  result,
}: {
  result: CdnImageSyncResponse;
}) {
  const c = result.counts;
  const problemItems = [...result.items.missing, ...result.items.failed];
  return (
    <Card data-testid="cdn-image-sync-result">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-semibold flex items-center gap-2">
          <ImageIcon className="h-4 w-4 text-primary" />
          CDN Image Sync Result ({result.provider})
        </CardTitle>
        <CardDescription className="text-xs">
          {c.totalProviderImages} provider image(s) inspected · {formatTimestamp(result.syncedAt)}
          {result.auditId ? ` · audit ${result.auditId.slice(0, 8)}` : ""}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-xs">
        <div className="grid gap-2 sm:grid-cols-5">
          <div className="rounded-md border border-border p-2.5">
            <div className="text-muted-foreground">Added</div>
            <div className="text-lg font-semibold text-emerald-600 dark:text-emerald-400">{c.added}</div>
          </div>
          <div className="rounded-md border border-border p-2.5">
            <div className="text-muted-foreground">Updated</div>
            <div className="text-lg font-semibold text-sky-600 dark:text-sky-400">{c.updated}</div>
          </div>
          <div className="rounded-md border border-border p-2.5">
            <div className="text-muted-foreground">Unchanged</div>
            <div className="text-lg font-semibold text-foreground">{c.unchanged}</div>
          </div>
          <div className="rounded-md border border-border p-2.5">
            <div className="text-muted-foreground">Missing</div>
            <div className="text-lg font-semibold text-amber-600 dark:text-amber-400">{c.missing}</div>
          </div>
          <div className="rounded-md border border-border p-2.5">
            <div className="text-muted-foreground">Failed</div>
            <div className="text-lg font-semibold text-destructive">{c.failed}</div>
          </div>
        </div>
        {problemItems.length > 0 && (
          <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 space-y-1.5">
            <p className="font-semibold text-amber-800 dark:text-amber-300">
              {c.missing} missing external asset(s) · {c.failed} failed item(s). D1 records, editorial
              metadata and room/property assignments were preserved.
            </p>
            <ul className="space-y-1 font-mono text-[11px] text-muted-foreground">
              {problemItems.slice(0, 12).map((item, index) => (
                <li key={`${item.status}:${item.providerId}:${index}`}>
                  <span className="font-semibold text-foreground">{item.status}</span>:{" "}
                  {cdnItemLabel(item)} ({item.providerId}) — {item.error ?? "unknown"}
                  {item.message ? ` · ${item.message}` : ""}
                </li>
              ))}
              {problemItems.length > 12 && (
                <li>…and {problemItems.length - 12} more in the audit log.</li>
              )}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function DataSyncPanel({
  api: externalApi,
  canTriggerProp,
}: {
  api?: DashboardApi;
  canTriggerProp?: boolean;
}) {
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

  const [statusData, setStatusData] = useState<DataSyncStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [cdnSyncing, setCdnSyncing] = useState(false);
  const [cdnResult, setCdnResult] = useState<CdnImageSyncResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncBanner, setSyncBanner] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<"references" | "mappings" | "events">("references");
  const [referenceTypeFilter, setReferenceTypeFilter] = useState<string>("");
  const [healthFilter, setHealthFilter] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string | undefined> = {};
      if (scopedLocationId) params.location = scopedLocationId;
      if (referenceTypeFilter) params.referenceType = referenceTypeFilter;
      const res = await api.get<DataSyncStatusResponse>("/api/admin/data-sync", params);
      setStatusData(res);
    } catch (err) {
      const code = (err as { code?: string | null })?.code;
      setError(code || (err instanceof Error ? err.message : "Failed to load sync status."));
    } finally {
      setLoading(false);
    }
  }, [api, scopedLocationId, referenceTypeFilter]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const canTriggerSync =
    canTriggerProp !== undefined
      ? canTriggerProp && (statusData?.caller.canTriggerSync ?? true)
      : (statusData?.caller.canTriggerSync ?? false);

  const handleTriggerSync = async () => {
    if (!canTriggerSync || syncing) return;
    setSyncing(true);
    setError(null);
    setSyncBanner(null);
    try {
      const body: Record<string, unknown> = {
        locationId: scopedLocationId ?? null,
        reconcileMappings: true,
        ...(referenceTypeFilter ? { referenceTypes: [referenceTypeFilter] } : {}),
      };
      const result = await api.post<SyncTriggerResult>(
        "/api/admin/data-sync/mews-references",
        body,
      );
      const c = result.counts;
      setSyncBanner(
        `Mews reference sync completed (${c.totalProcessed} processed: ${c.insertedCount} inserted, ${c.updatedCount} updated, ${c.unchangedCount} unchanged, ${c.reconciledCount} reconciled${result.idempotentReplay ? " · idempotent replay" : ""}).`,
      );
      await loadStatus();
    } catch (err) {
      const code = (err as { code?: string | null })?.code;
      setError(code || (err instanceof Error ? err.message : "Mews reference sync failed."));
      await loadStatus();
    } finally {
      setSyncing(false);
    }
  };

  const handleCdnImageSync = async () => {
    if (!canTriggerSync || cdnSyncing) return;
    setCdnSyncing(true);
    setError(null);
    setSyncBanner(null);
    setCdnResult(null);
    try {
      const result = await api.post<CdnImageSyncResponse>(
        "/api/admin/data-sync/cdn-images",
        { locationId: scopedLocationId ?? null },
      );
      setCdnResult(result);
      const c = result.counts;
      setSyncBanner(
        `CDN image sync (${result.provider}) completed: ${c.added} added, ${c.updated} updated, ${c.unchanged} unchanged, ${c.missing} missing, ${c.failed} failed.`,
      );
      if (!result.ok || c.missing > 0) {
        setError(
          c.failed > 0
            ? `CDN image sync finished with ${c.failed} failed item(s); see details below and the sync audit history.`
            : c.missing > 0
              ? `${c.missing} provider image(s) are missing from the CDN inventory; D1 records were preserved.`
              : null,
        );
      }
      await loadStatus();
    } catch (err) {
      const code = (err as { code?: string | null })?.code;
      const message = (err as { message?: string | null })?.message;
      setError(
        [code, message].filter(Boolean).join(": ") || "CDN image sync failed.",
      );
      await loadStatus();
    } finally {
      setCdnSyncing(false);
    }
  };

  const filteredItems = useMemo(() => {
    const raw = statusData?.items ?? [];
    return raw.filter((item: MewsReferenceSyncItemDto) => {
      if (healthFilter && item.healthState !== healthFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchId = item.referenceId.toLowerCase().includes(q);
        const matchName = (item.referenceName ?? "").toLowerCase().includes(q);
        const matchType = item.referenceType.toLowerCase().includes(q);
        const matchEntity = (item.linkedEntity?.name ?? "").toLowerCase().includes(q);
        if (!matchId && !matchName && !matchType && !matchEntity) return false;
      }
      return true;
    });
  }, [statusData, healthFilter, searchQuery]);

  const summary = statusData?.summary;

  return (
    <div className="flex flex-col gap-6" data-testid="data-sync-panel">
      {/* Header & Authorized Sync Control */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold text-foreground">Data Sync</h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
              <ShieldCheck className="h-3 w-3" />
              Mews Transactional Authority Preserved
            </span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Stable Mews reference catalog status, stale/failure diagnostics, and idempotent
            synchronization through existing distributor services.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadStatus()}
            disabled={loading || syncing}
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Refresh Status
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => void handleTriggerSync()}
            disabled={!canTriggerSync || syncing || cdnSyncing || loading}
          >
            {syncing ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            )}
            Sync Mews References
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="sync-cdn-images-button"
            onClick={() => void handleCdnImageSync()}
            disabled={!canTriggerSync || cdnSyncing || syncing || loading}
          >
            {cdnSyncing ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <ImageIcon className="mr-1.5 h-3.5 w-3.5" />
            )}
            {cdnSyncing ? "Syncing CDN Images…" : "Sync CDN Images"}
          </Button>
        </div>
      </div>

      {/* Transactional Authority Guardrail Notice */}
      <div className="rounded-lg border border-border bg-muted/20 p-3.5 text-xs text-muted-foreground">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="h-4 w-4 text-primary shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-foreground">
              Transactional Authority Boundary (<code className="font-mono">source_system = &apos;mews&apos;</code>)
            </p>
            <p>
              Synchronization is strictly restricted to stable reference metadata (
              <code className="font-mono">hotel</code>,{" "}
              <code className="font-mono">room_category</code>,{" "}
              <code className="font-mono">product</code>,{" "}
              <code className="font-mono">rate_group</code>,{" "}
              <code className="font-mono">age_category</code>). Live availability, rate pricing,
              service restrictions, reservations, and payment links remain Mews-authoritative and
              are never stored or overridden in D1.
            </p>
            {!canTriggerSync && (
              <p className="text-amber-600 dark:text-amber-400 font-medium pt-1">
                Sync controls require the directory administrator tier. Status remains viewable in
                read-only mode.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Schema Definition Help */}
      <TableDefinitionHeader tableName="mews_reference_sync" />

      {/* Alerts */}
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {cdnSyncing && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-md border border-border bg-muted/30 p-3 text-xs text-muted-foreground"
        >
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          <span>
            Reading the configured provider inventory and reconciling D1 media records for the
            selected authorized scope…
          </span>
        </div>
      )}

      {syncBanner && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{syncBanner}</span>
        </div>
      )}

      {cdnResult && <CdnImageSyncSummary result={cdnResult} />}

      {/* Stale / Failure Visibility Alert Banner */}
      {summary &&
        (summary.staleCount > 0 ||
          summary.failedCount > 0 ||
          summary.staleMappingsCount > 0 ||
          summary.unsyncedCanonicalCount > 0 ||
          summary.lastFailureAt) && (
          <div
            role="status"
            aria-label="Sync health warnings"
            className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-300"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold">Stale or Failed Reference Sync Detected</p>
              <p>
                {summary.staleCount} stale reference(s), {summary.staleMappingsCount} stale
                mapping(s), {summary.unsyncedCanonicalCount} unsynced canonical binding(s)
                {summary.lastFailureAt
                  ? ` · Last sync failure (${summary.lastFailureCode ?? "error"}) at ${formatTimestamp(summary.lastFailureAt)}`
                  : ""}
                . Run an authorized Mews Reference Sync to reconcile stable identifiers.
              </p>
            </div>
          </div>
        )}

      {/* Summary Metrics */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Total Synced References</CardDescription>
            <CardTitle className="text-2xl font-bold text-foreground">
              {summary?.totalReferences ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Healthy: <span className="font-semibold text-foreground">{summary?.healthyCount ?? 0}</span>{" "}
            · Unreconciled:{" "}
            <span className="font-semibold text-foreground">{summary?.unreconciledCount ?? 0}</span>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Stale &amp; Drift Visibility</CardDescription>
            <CardTitle className="text-2xl font-bold text-foreground">
              {(summary?.staleCount ?? 0) + (summary?.staleMappingsCount ?? 0)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Stale refs: {summary?.staleCount ?? 0} · Stale mappings:{" "}
            {summary?.staleMappingsCount ?? 0} · Unsynced entities:{" "}
            {summary?.unsyncedCanonicalCount ?? 0}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Last Reference Sync</CardDescription>
            <CardTitle className="text-sm font-semibold text-foreground">
              {formatTimestamp(summary?.lastSyncedAt)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Reconciled: {formatTimestamp(summary?.lastReconciledAt)}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Last Sync Failure</CardDescription>
            <CardTitle className="text-sm font-semibold text-foreground">
              {summary?.lastFailureAt ? formatTimestamp(summary.lastFailureAt) : "None recorded"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {summary?.lastFailureCode
              ? `Code: ${summary.lastFailureCode}`
              : `Stale threshold: ${summary?.staleThresholdHours ?? 24}h`}
          </CardContent>
        </Card>
      </div>

      {/* Tabs */}
      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as "references" | "mappings" | "events")}
      >
        <TabsList className="grid h-auto w-full max-w-lg grid-cols-3">
          <TabsTrigger value="references" className="text-xs sm:text-sm">
            Reference Catalog ({statusData?.items.length ?? 0})
          </TabsTrigger>
          <TabsTrigger value="mappings" className="text-xs sm:text-sm">
            Mappings &amp; Drift (
            {(statusData?.mappings.length ?? 0) + (statusData?.unsyncedCanonical.length ?? 0)})
          </TabsTrigger>
          <TabsTrigger value="events" className="text-xs sm:text-sm">
            Sync Audit ({statusData?.recentSyncEvents.length ?? 0})
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Reference Catalog */}
        <TabsContent value="references" className="mt-4 space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">
                Filter Synced Mews References
              </CardTitle>
              <CardDescription className="text-xs">
                Inspect synchronization timestamps, reconciliation status, and staleness flags by
                reference class.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <label htmlFor="sync-search-input" className="text-xs font-medium text-foreground">
                    Search Reference
                  </label>
                  <Input
                    id="sync-search-input"
                    type="search"
                    className={INPUT_CLASS}
                    placeholder="Mews ID, name, or entity..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="sync-type-filter" className="text-xs font-medium text-foreground">
                    Reference Type
                  </label>
                  <NativeSelect
                    id="sync-type-filter"
                    className={INPUT_CLASS}
                    value={referenceTypeFilter}
                    onChange={(e) => setReferenceTypeFilter(e.target.value)}
                  >
                    <option value="">All stable reference types</option>
                    {STABLE_MEWS_REFERENCE_TYPES.map((rt) => (
                      <option key={rt} value={rt}>
                        {rt}
                      </option>
                    ))}
                  </NativeSelect>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="sync-health-filter"
                    className="text-xs font-medium text-foreground"
                  >
                    Health State
                  </label>
                  <NativeSelect
                    id="sync-health-filter"
                    className={INPUT_CLASS}
                    value={healthFilter}
                    onChange={(e) => setHealthFilter(e.target.value)}
                  >
                    <option value="">All health states</option>
                    <option value="healthy">Healthy</option>
                    <option value="stale">Stale</option>
                    <option value="unreconciled">Unreconciled</option>
                    <option value="failed">Failed</option>
                  </NativeSelect>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">
                Mews Reference Sync Ledger (<code className="font-mono">mews_reference_sync</code>)
              </CardTitle>
              <CardDescription className="text-xs">
                Stable external identifiers synchronized from Mews configuration/get.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {loading && !statusData ? (
                <div className="flex items-center justify-center py-8 text-xs text-muted-foreground">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Loading Mews reference sync status...
                </div>
              ) : filteredItems.length === 0 ? (
                <div className="rounded-md border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                  No Mews reference sync records match the current scope and filter.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground">
                        <th className="py-2 pr-3 font-medium">Type</th>
                        <th className="py-2 px-3 font-medium">Reference ID &amp; Name</th>
                        <th className="py-2 px-3 font-medium">Property</th>
                        <th className="py-2 px-3 font-medium">Canonical Binding</th>
                        <th className="py-2 px-3 font-medium">Health</th>
                        <th className="py-2 pl-3 font-medium">Synced / Reconciled</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {filteredItems.map((item) => (
                        <tr key={item.id} className="align-top">
                          <td className="py-2.5 pr-3 whitespace-nowrap">
                            <span className="rounded bg-muted px-2 py-0.5 font-mono text-[11px] text-foreground">
                              {item.referenceType}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-foreground">
                              {item.referenceName ?? "Unnamed reference"}
                            </div>
                            <div className="font-mono text-[11px] text-muted-foreground">
                              {item.referenceId}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-muted-foreground">
                            {item.locationName ?? item.locationId ?? "Portfolio"}
                          </td>
                          <td className="py-2.5 px-3">
                            {item.linkedEntity ? (
                              <div>
                                <span className="font-medium text-foreground">
                                  {item.linkedEntity.name ?? item.linkedEntity.id}
                                </span>
                                <div className="font-mono text-[11px] text-muted-foreground">
                                  {item.linkedEntity.table}:{item.linkedEntity.id}
                                </div>
                              </div>
                            ) : (
                              <span className="text-muted-foreground">Unbound</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${healthBadgeTone(
                                item.healthState,
                              )}`}
                            >
                              {item.healthState}
                            </span>
                            {item.staleReasons.length > 0 && (
                              <div className="mt-1 font-mono text-[10px] text-muted-foreground">
                                {item.staleReasons.join(", ")}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 pl-3 whitespace-nowrap text-muted-foreground">
                            <div>Synced: {formatTimestamp(item.syncedAt)}</div>
                            <div className="text-[11px]">
                              Reconciled: {formatTimestamp(item.reconciledAt)}
                              {item.ageHours !== null ? ` (${item.ageHours}h ago)` : ""}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 2: Mappings & Canonical Drift */}
        <TabsContent value="mappings" className="mt-4 space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-primary" />
                Unsynced Canonical Mews Bindings
              </CardTitle>
              <CardDescription className="text-xs">
                Canonical D1 records whose bound Mews identifier is missing from{" "}
                <code className="font-mono">mews_reference_sync</code> or marked stale/retired.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {(statusData?.unsyncedCanonical.length ?? 0) === 0 ? (
                <div className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                  All canonical D1 Mews bindings in scope have active reference sync records.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground">
                        <th className="py-2 pr-3 font-medium">Table</th>
                        <th className="py-2 px-3 font-medium">Entity</th>
                        <th className="py-2 px-3 font-medium">Property</th>
                        <th className="py-2 px-3 font-medium">Mews Reference</th>
                        <th className="py-2 pl-3 font-medium">Issue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {(statusData?.unsyncedCanonical ?? []).map((u) => (
                        <tr key={`${u.table}:${u.entityId}`}>
                          <td className="py-2 pr-3 font-mono text-[11px]">{u.table}</td>
                          <td className="py-2 px-3">
                            <span className="font-medium text-foreground">{u.entityName}</span>{" "}
                            <span className="font-mono text-[11px] text-muted-foreground">
                              ({u.entityId})
                            </span>
                          </td>
                          <td className="py-2 px-3 text-muted-foreground">
                            {u.locationName ?? u.locationId ?? "Portfolio"}
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px]">
                            {u.referenceType}:{u.mewsReferenceId}
                          </td>
                          <td className="py-2 pl-3">
                            <span className="rounded bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] text-amber-600 dark:text-amber-400">
                              {u.issue}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">
                Property Mews Mappings (<code className="font-mono">mews_mappings</code>)
              </CardTitle>
              <CardDescription className="text-xs">
                Reconciled internal-to-Mews entity mappings and staleness states.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {(statusData?.mappings.length ?? 0) === 0 ? (
                <div className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                  No <code className="font-mono">mews_mappings</code> rows in this property scope.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground">
                        <th className="py-2 pr-3 font-medium">Collection</th>
                        <th className="py-2 px-3 font-medium">Internal Record</th>
                        <th className="py-2 px-3 font-medium">Mews Record</th>
                        <th className="py-2 px-3 font-medium">Property</th>
                        <th className="py-2 px-3 font-medium">Status</th>
                        <th className="py-2 pl-3 font-medium">Last Synced</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {(statusData?.mappings ?? []).map((m) => (
                        <tr key={m.id}>
                          <td className="py-2 pr-3 font-mono text-[11px]">{m.type}</td>
                          <td className="py-2 px-3">
                            <div className="font-medium text-foreground">{m.internalName}</div>
                            <div className="font-mono text-[11px] text-muted-foreground">
                              {m.internalId}
                            </div>
                          </td>
                          <td className="py-2 px-3">
                            <div className="font-medium text-foreground">{m.mewsName}</div>
                            <div className="font-mono text-[11px] text-muted-foreground">
                              {m.mewsId}
                            </div>
                          </td>
                          <td className="py-2 px-3 text-muted-foreground">
                            {m.locationName ?? m.locationId}
                          </td>
                          <td className="py-2 px-3">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                m.mappingStatus === "mapped"
                                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                  : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                              }`}
                            >
                              {m.mappingStatus}
                            </span>
                          </td>
                          <td className="py-2 pl-3 text-muted-foreground">
                            {formatTimestamp(m.lastSyncedAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 3: Recent Sync Audit Events */}
        <TabsContent value="events" className="mt-4 space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <Clock className="h-4 w-4 text-primary" />
                Recent Sync Execution History
              </CardTitle>
              <CardDescription className="text-xs">
                Redacted audit trail of Mews reference synchronization runs and failures.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {(statusData?.recentSyncEvents.length ?? 0) === 0 ? (
                <div className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                  No synchronization runs recorded in <code className="font-mono">audit_logs</code>{" "}
                  for this scope yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground">
                        <th className="py-2 pr-3 font-medium">Timestamp</th>
                        <th className="py-2 px-3 font-medium">Action</th>
                        <th className="py-2 px-3 font-medium">Actor</th>
                        <th className="py-2 px-3 font-medium">Scope</th>
                        <th className="py-2 pl-3 font-medium">Outcome Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {(statusData?.recentSyncEvents ?? []).map((ev) => (
                        <tr key={ev.id}>
                          <td className="py-2 pr-3 whitespace-nowrap text-muted-foreground">
                            {formatTimestamp(ev.createdAt)}
                          </td>
                          <td className="py-2 px-3">
                            <span
                              className={`rounded px-2 py-0.5 font-mono text-[11px] font-medium ${
                                ev.action.includes("failed")
                                  ? "bg-destructive/10 text-destructive"
                                  : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                              }`}
                            >
                              {ev.action}
                            </span>
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px]">
                            {ev.actor ?? "system"}
                          </td>
                          <td className="py-2 px-3 text-muted-foreground">
                            {ev.locationName ?? ev.locationId ?? "Portfolio"}
                          </td>
                          <td className="py-2 pl-3 font-mono text-[11px] text-muted-foreground">
                            {JSON.stringify(ev.metadata)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
