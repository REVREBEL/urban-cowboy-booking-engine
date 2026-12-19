"use client";

import { useCallback, useMemo, useState } from "react";
import type { DashboardApi } from "../../src/dashboard/api.ts";
import { EmptyPanel, ErrorPanel, LoadingPanel } from "../../src/dashboard/states.tsx";
import { useDashboardResource } from "../../src/dashboard/useDashboardResource.ts";
import {
  RESOURCE_SECTIONS,
  displayFields,
  recordLabel,
  recordTitleKey,
  recordsFromResponse,
  type ResourceSectionConfig,
} from "../lib/resource-fields.ts";
import { TableDefinitionHeader, SchemaHelpTooltip } from "./ui/schema-help.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog.tsx";
import { Button } from "./ui/button.tsx";
import { Card, CardHeader, CardContent } from "./ui/card.tsx";
import { DashboardLayout } from "./admin-shell/page-layout.tsx";
import {
  auditUnresolvedReferences,
  formatAuditInventorySummary,
} from "../lib/display-resolver.ts";
import { loadAdminReferences } from "../lib/reference-data.ts";
import { getSectionTable } from "../lib/schema-registry.ts";
import { resolveDisplayLabel } from "../lib/display-resolver.ts";
import { useAdminProperty } from "../lib/property-context.tsx";

const FALLBACK: ResourceSectionConfig = {
  path: "",
  label: "records",
  fields: [{ key: "id", label: "ID" }],
};

/**
 * Read-only D1-backed surface for the remaining dashboard sections. Field
 * mapping lives in resource-fields.ts so representative worker responses are
 * covered by tests without rendering React.
 */
export function AdminResourcePanel({
  api,
  section,
}: {
  api: DashboardApi;
  section: string;
}) {
  const config = RESOURCE_SECTIONS[section] ?? FALLBACK;
  const load = useCallback(async () => {
    const value = await api.get<unknown>(config.path);
    return recordsFromResponse(value, config);
  }, [api, config]);
  const { data, loading, error, reload } = useDashboardResource(load);

  const [inspectingRecord, setInspectingRecord] = useState<Record<string, unknown> | null>(null);

  const tableName = getSectionTable(section);
  const { tenantId } = useAdminProperty();
  const loadReferences = useCallback(() => loadAdminReferences(api, tenantId), [api,tenantId]);
  const references = useDashboardResource(loadReferences);
  const store = references.loading || references.error ? undefined : references.data ?? undefined;
  const referenceFields = config.referenceFields ?? [];
  const audit = useMemo(() => {
    if (!data?.length || loading || error) return null;
    const summary = auditUnresolvedReferences(data,referenceFields,{tenantId:tenantId ?? undefined,store});
    return summary.totalReferences ? summary : null;
  }, [data,loading,error,referenceFields,tenantId,store]);
  const describe = (key: string, raw: unknown) => {
    const field = referenceFields.find(f => f.fieldName === key || f.fieldName.replace(/_([a-z])/g,(_,l)=>l.toUpperCase()) === key);
    if (!field || raw == null || raw === "") return raw == null || raw === "" ? "—" : String(raw);
    const values = Array.isArray(raw) ? raw : [raw];
    return values.map(value => {
      const resolved = resolveDisplayLabel(value,field.domain,{tenantId:tenantId ?? undefined,store});
      return resolved.label + (resolved.isUnavailable ? " (raw key: "+String(value)+")" : "");
    }).join(", ") || "—";
  };

  const isAnalytics = section === "analytics";
  const latestDay = isAnalytics && data ? data.map(record => record.day).filter((value): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)).sort().at(-1) : undefined;
  const latest = latestDay ? data?.filter(record => record.day === latestDay) ?? [] : [];
  const metrics = latest.filter(record => typeof record.metric === "string" && typeof record.value === "number");
  const Layout = isAnalytics ? DashboardLayout : "div";

  return (
    <Layout className="space-y-4">
      {isAnalytics && !loading && !error && latestDay && (
        <section aria-label="Latest reporting day" className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold">Latest reporting day</h2>
            <p className="text-sm text-muted-foreground">{latestDay} · Portfolio totals</p>
          </div>
          <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {metrics.map(record => (
              <Card key={String(record.metric)}><CardHeader className="p-4 sm:p-6"><p className="break-words text-sm text-muted-foreground">{String(record.metric).replace(/[_-]+/g, " ")}</p></CardHeader><CardContent className="p-4 pt-0 sm:p-6 sm:pt-0"><p className="text-2xl font-semibold tabular-nums">{new Intl.NumberFormat().format(record.value as number)}</p></CardContent></Card>
            ))}
          </div>
        </section>
      )}

      {/* Table definition header renders persistently across all states */}
      {tableName ? <TableDefinitionHeader tableName={tableName} /> : null}

      {/* Reference health audit summary banner if foreign references exist */}
      {audit ? (
        <div className="rounded-md border border-border/80 bg-muted/30 p-3 text-xs text-muted-foreground space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-foreground">Reference Integrity Audit ({tenantId ?? "unavailable"}):</span>
            <span className="font-mono text-[11px]">{formatAuditInventorySummary(audit)}</span>
          </div>
          {audit.unresolvedItems.length > 0 || audit.lookupUnavailableDomains.length > 0 ? (
            <details className="mt-2 text-[11px]">
              <summary className="cursor-pointer font-medium text-primary hover:underline">
                View audit details ({audit.unresolvedCount} unresolvable, {audit.lookupUnavailableCount} unverified)
              </summary>
              <div className="mt-2 space-y-1.5 pl-2 border-l border-border">
                {audit.lookupUnavailableDomains.length > 0 ? (
                  <p className="text-muted-foreground italic">
                    Reference lookup data not loaded in this view for: {audit.lookupUnavailableDomains.join(", ")}.
                  </p>
                ) : null}
                {audit.unresolvedItems.length > 0 ? (
                  <ul className="list-disc pl-4 space-y-0.5 font-mono text-[10px]">
                    {audit.unresolvedItems.map((item, idx) => (
                      <li key={`${item.recordId}-${item.fieldName}-${idx}`}>
                        Record [{item.recordId}] {item.fieldName}: missing reference {item.foreignKey} in {item.domain}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </details>
          ) : null}
        </div>
      ) : null}

      {loading ? (
        <LoadingPanel label={`Loading ${config.label}`} />
      ) : error ? (
        <ErrorPanel message={error} onRetry={reload} />
      ) : !data?.length ? (
        isAnalytics ? <Card><CardHeader><h2 className="text-lg font-semibold">No performance data yet</h2></CardHeader><CardContent className="text-sm text-muted-foreground">Daily booking engine metrics will appear here as reporting data becomes available.</CardContent></Card> : <EmptyPanel message={`No ${config.label} records found.`} />
      ) : (
        <ul className="overflow-hidden rounded-xl border border-border bg-card divide-y divide-border">
          {data.map((record, index) => {
            const fields = displayFields(record, config).filter(field => field.key !== recordTitleKey(record, config));
            const label = recordLabel(record, config);
            return (
              <li
                key={String(record.id ?? index)}
                className="flex min-w-0 flex-col justify-between gap-4 p-4 sm:flex-row sm:items-start sm:p-5"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-foreground">{label}</p>
                    {label === "Name unavailable" && typeof record.id === "string" ? (
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                        ID: {record.id}
                      </span>
                    ) : null}
                  </div>
                  <dl className="grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
                    {fields.map((field, fIdx) => (
                      <div key={`${field.label}-${fIdx}`} className="flex min-w-0 gap-2">
                        <dt className="shrink-0 font-medium">{field.label}:</dt>
                        <dd className="min-w-0 break-all">{describe(field.key,field.value)}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setInspectingRecord(record)}
                  >
                    Inspect
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Record Inspection Dialog */}
      <Dialog open={inspectingRecord !== null} onOpenChange={(open) => !open && setInspectingRecord(null)}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Inspect Resource</DialogTitle>
            <DialogDescription>
              {inspectingRecord
                ? `Read-only details for ${recordLabel(inspectingRecord, config)}`
                : "Resource details"}
            </DialogDescription>
          </DialogHeader>

          {inspectingRecord && (
            <div className="space-y-4 py-2 text-xs">
              <div className="rounded-md border border-border bg-muted/20 p-2.5 font-mono text-[11px] space-y-1">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Table:</span>
                  <span className="font-semibold text-foreground">{tableName ?? "Dynamic Resource"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Record ID:</span>
                  <span className="text-foreground">{String(inspectingRecord.id ?? "N/A")}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Primary Label:</span>
                  <span className="text-foreground">{recordLabel(inspectingRecord, config)}</span>
                </div>
              </div>

              <div className="space-y-3">
                <h4 className="font-semibold text-foreground text-xs">Schema Fields & Values</h4>
                <div className="divide-y divide-border/60 rounded-md border border-border">
                  {config.fields.map((field) => {
                    const rawValue = inspectingRecord[field.key] ?? inspectingRecord[field.key.replace(/_([a-z])/g, (_, l) => l.toUpperCase())] ?? inspectingRecord[field.key.replace(/[A-Z]/g,l=>"_"+l.toLowerCase())];
                    const displayValue = describe(field.key,rawValue);
                    const isHex = typeof rawValue === "string" && /^#[0-9A-Fa-f]{6}$/.test(rawValue.trim());

                    return (
                      <div key={field.key} className="flex flex-col gap-1 p-2.5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-foreground">{field.label}</span>
                          <SchemaHelpTooltip
                            tableName={tableName}
                            column={field.key.replace(/[A-Z]/g, l => "_"+l.toLowerCase())}
                            label={field.label}
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          {isHex ? (
                            <div
                              className="h-4 w-4 rounded border border-border shrink-0 shadow-2xs"
                              style={{ backgroundColor: rawValue as string }}
                              title={rawValue as string}
                            />
                          ) : null}
                          <span className="font-mono text-[11px] text-muted-foreground break-all">
                            {displayValue}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {Object.keys(inspectingRecord).some((k) => k.includes("color")) ? (
                <p className="text-[11px] text-muted-foreground italic">
                  Note: Color theme persistence is deferred to COW-156 (Themes and typography).
                </p>
              ) : null}
            </div>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setInspectingRecord(null)}
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Layout>
  );
}
