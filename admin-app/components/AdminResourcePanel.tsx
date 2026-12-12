"use client";

import { useCallback, useMemo, useState } from "react";
import type { DashboardApi } from "../../src/dashboard/api.ts";
import { EmptyPanel, ErrorPanel, LoadingPanel } from "../../src/dashboard/states.tsx";
import { useDashboardResource } from "../../src/dashboard/useDashboardResource.ts";
import {
  RESOURCE_SECTIONS,
  displayFields,
  recordLabel,
  recordsFromResponse,
  type ResourceSectionConfig,
} from "../lib/resource-fields.ts";
import { TableDefinitionHeader, SchemaHelpTooltip } from "./ui/schema-help.tsx";
import { HumanSelect } from "./ui/human-select.tsx";
import { CardSelect } from "./ui/card-select.tsx";
import { HexColorField } from "./ui/hex-color-field.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog.tsx";
import { Button } from "./ui/button.tsx";
import {
  auditUnresolvedReferences,
  formatAuditInventorySummary,
} from "../lib/display-resolver.ts";

const SECTION_TABLES: Record<string, string> = {
  media: "media_assets",
  rates: "rates",
  policies: "policies",
  "add-ons": "extras",
  upgrades: "upgrades",
  recovery: "recovery_campaigns",
  analytics: "analytics_daily",
  locations: "locations",
  rooms: "rooms",
  outlets: "outlets",
  "guest-recovery": "recovery_campaigns",
  "rate-cards": "rates",
};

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
  const [formAccentColor, setFormAccentColor] = useState("#991B1B");
  const [formColorValid, setFormColorValid] = useState(true);
  const [formStatus, setFormStatus] = useState("active");
  const [formCategory, setFormCategory] = useState("cat-general");

  const tableName = SECTION_TABLES[section];

  // Audit reference resolution health across loaded records
  const auditSummary = useMemo(() => {
    if (!data?.length) return null;
    const audit = auditUnresolvedReferences(
      data,
      [
        { fieldName: "category_id", domain: "categories" },
        { fieldName: "type_id", domain: "types" },
        { fieldName: "location_id", domain: "locations" },
        { fieldName: "room_type_id", domain: "room_types" },
      ],
      { tenantId: "urban-cowboy" },
    );
    if (audit.totalReferences === 0) return null;
    return formatAuditInventorySummary(audit);
  }, [data]);

  return (
    <div className="space-y-4">
      {/* Table definition header renders persistently across all states */}
      {tableName ? <TableDefinitionHeader tableName={tableName} /> : null}

      {/* Reference health audit summary banner if foreign references exist */}
      {auditSummary ? (
        <div className="flex items-center justify-between rounded-md border border-border/80 bg-muted/30 px-3 py-1.5 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Reference Integrity Audit:</span>
          <span className="font-mono text-[11px]">{auditSummary}</span>
        </div>
      ) : null}

      {loading ? (
        <LoadingPanel label={`Loading ${config.label}`} />
      ) : error ? (
        <ErrorPanel message={error} onRetry={reload} />
      ) : !data?.length ? (
        <EmptyPanel message={`No ${config.label} records found.`} />
      ) : (
        <ul className="space-y-2">
          {data.map((record, index) => {
            const fields = displayFields(record, config);
            const label = recordLabel(record, config);
            return (
              <li
                key={String(record.id ?? index)}
                className="card flex flex-col justify-between gap-3 p-3 sm:flex-row sm:items-start"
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
                    {fields.slice(1).map((field, fIdx) => (
                      <div key={`${field.label}-${fIdx}`} className="flex min-w-0 gap-2">
                        <dt className="shrink-0 font-medium">{field.label}:</dt>
                        <dd className="min-w-0 break-all">{field.value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setInspectingRecord(record)}
                    className="h-7 text-xs"
                  >
                    Inspect / Form
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Record Inspection & Shared Form Validation Dialog */}
      <Dialog open={inspectingRecord !== null} onOpenChange={(open) => !open && setInspectingRecord(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Inspect Resource Form</DialogTitle>
            <DialogDescription>
              {inspectingRecord
                ? `Schema-validated form view for ${recordLabel(inspectingRecord, config)}`
                : "Resource details"}
            </DialogDescription>
          </DialogHeader>

          {inspectingRecord && (
            <div className="space-y-4 py-2 text-xs">
              {/* Form field with SchemaHelpTooltip beside label */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <label htmlFor="field-resource-name" className="font-medium text-foreground">
                    Display Name
                  </label>
                  <SchemaHelpTooltip
                    tableName={tableName}
                    column="name"
                    label="Display Name"
                  />
                </div>
                <input
                  id="field-resource-name"
                  type="text"
                  readOnly
                  value={recordLabel(inspectingRecord, config)}
                  className="flex h-9 w-full rounded-md border border-input bg-muted/40 px-3 py-1 text-xs text-foreground"
                />
              </div>

              {/* HumanSelect with strict human-readable options */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <label htmlFor="field-resource-category" className="font-medium text-foreground">
                    Category Mapping
                  </label>
                  <SchemaHelpTooltip
                    tableName={tableName}
                    column="category_id"
                    label="Category Mapping"
                  />
                </div>
                <HumanSelect
                  id="field-resource-category"
                  value={formCategory}
                  onChange={(e) => setFormCategory(e.target.value)}
                  options={[
                    { value: "cat-general", label: "General Amenities" },
                    { value: "cat-dining", label: "Dining & Bar" },
                    { value: "cat-wellness", label: "Wellness & Spa" },
                  ]}
                />
              </div>

              {/* HexColorField with strict uppercase #RRGGBB validation */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <label htmlFor="field-resource-color" className="font-medium text-foreground">
                    Accent Color
                  </label>
                  <SchemaHelpTooltip
                    tableName={tableName}
                    column="accent_color_code"
                    description="Canonical uppercase six-digit RGB hex color with leading # (e.g. #991B1B)."
                  />
                </div>
                <HexColorField
                  id="field-resource-color"
                  value={formAccentColor}
                  onChange={setFormAccentColor}
                  onValidationChange={setFormColorValid}
                />
              </div>

              {/* CardSelect with roving tabindex and keyboard navigation */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="font-medium text-foreground">Status / Visibility</span>
                  <SchemaHelpTooltip
                    tableName={tableName}
                    column="status"
                    label="Status"
                  />
                </div>
                <CardSelect
                  value={formStatus}
                  onChange={setFormStatus}
                  options={[
                    { id: "active", title: "Active", description: "Publicly visible in guest flows" },
                    { id: "draft", title: "Draft", description: "Internal staging only" },
                    { id: "archived", title: "Archived", description: "Retired from selection", disabled: true },
                  ]}
                />
              </div>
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
            <Button
              variant="default"
              size="sm"
              disabled={!formColorValid}
              onClick={() => setInspectingRecord(null)}
            >
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
