"use client";

import React, { useCallback, useEffect, useState } from "react";
import type { DashboardApi } from "../../../src/dashboard/api.ts";
import { useAdminProperty } from "../../lib/property-context.tsx";
import { Button } from "../ui/button.tsx";
import { HumanSelect } from "../ui/human-select.tsx";
import { AlertCircle, CheckCircle2, Compass, RefreshCw } from "lucide-react";
import { PolicyAssignmentsEditor } from "./PolicyAssignmentsEditor.tsx";

interface RateOption { id: string; name: string; location_id: string | null }

interface GeoState {
  rateId: string;
  locationId: string | null;
  enabled: boolean;
  enabledSource: string;
  mode: string;
  regionIds: string[];
  regions: Array<{ region_id: string; name: string }>;
}

const MODES = [
  { value: "none", label: "No restriction" },
  { value: "exclude_us", label: "Exclude United States" },
  { value: "exclude_north_america", label: "Exclude North America" },
  { value: "international_all", label: "All international" },
  { value: "international_selected", label: "Selected regions" },
] as const;

export function RateTargetingPanel({ api }: { api: DashboardApi }) {
  const { canEdit = true, currentPropertyId } = useAdminProperty();
  const [rates, setRates] = useState<RateOption[]>([]);
  const [regions, setRegions] = useState<Array<{ code: string; name: string }>>([]);
  const [rateId, setRateId] = useState("");
  const [geo, setGeo] = useState<GeoState | null>(null);
  const [mode, setMode] = useState("none");
  const [regionIds, setRegionIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadLookups = useCallback(async () => {
    const payload = await api.get<{ rates?: RateOption[]; geoRegions?: Array<{ code: string; name: string }> }>("/api/admin/policies/lookups");
    const scoped = currentPropertyId && currentPropertyId !== "all"
      ? (payload.rates ?? []).filter((rate) => !rate.location_id || rate.location_id === currentPropertyId)
      : payload.rates ?? [];
    setRates(scoped);
    setRegions(payload.geoRegions ?? []);
    setRateId((previous) => previous || scoped[0]?.id || "");
  }, [api, currentPropertyId]);

  const loadGeo = useCallback(async (id: string) => {
    if (!id) { setGeo(null); return; }
    setLoading(true);
    setError(null);
    try {
      const payload = await api.get<GeoState>(`/api/admin/rates/${encodeURIComponent(id)}/geo-targeting`);
      setGeo(payload);
      setMode(payload.mode);
      setRegionIds(payload.regionIds);
    } catch (cause: any) {
      setError(cause?.message ?? "Unable to load rate targeting.");
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => { void loadLookups().catch((cause: any) => setError(cause?.message ?? "Unable to load rates.")); }, [loadLookups]);
  useEffect(() => { void loadGeo(rateId); }, [rateId, loadGeo]);

  const save = async () => {
    if (!rateId) return;
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const payload = await api.put<GeoState>(`/api/admin/rates/${encodeURIComponent(rateId)}/geo-targeting`, {
        mode,
        regionIds: mode === "international_selected" ? regionIds : [],
      });
      setGeo(payload);
      setMode(payload.mode);
      setRegionIds(payload.regionIds);
      setFeedback("Rate targeting saved.");
    } catch (cause: any) {
      setError(cause?.message ?? "Unable to save rate targeting.");
    } finally {
      setSaving(false);
    }
  };

  const toggleRegion = (code: string) =>
    setRegionIds((previous) => previous.includes(code) ? previous.filter((entry) => entry !== code) : [...previous, code]);

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold"><Compass className="h-4 w-4 text-primary" /> Rate geo targeting</h2>
            <p className="text-xs text-muted-foreground">Property-scoped eligibility rules. The rate's property decides who may edit it.</p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => void loadGeo(rateId)} disabled={!rateId || loading}>
            <RefreshCw className="mr-1 h-3.5 w-3.5" /> Refresh
          </Button>
        </div>

        {error ? <p role="alert" className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"><AlertCircle className="h-4 w-4" /> {error}</p> : null}
        {feedback ? <p role="status" className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs"><CheckCircle2 className="h-4 w-4 text-emerald-600" /> {feedback}</p> : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium">Rate</span>
            <HumanSelect
              value={rateId}
              onChange={(event) => setRateId(event.target.value)}
              options={rates.map((rate) => ({ value: rate.id, label: rate.name }))}
              placeholder="Select a rate…"
            />
          </label>
          <div className="flex flex-col gap-1 text-xs">
            <span className="font-medium">Targeting switch at this property</span>
            <span className={`inline-flex h-9 items-center rounded-md border border-border px-3 ${geo?.enabled ? "bg-emerald-500/10 text-emerald-700" : "bg-muted text-muted-foreground"}`}>
              {geo ? `${geo.enabled ? "On" : "Off"} (${geo.enabledSource})` : "No rate selected"}
            </span>
          </div>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium">Mode</span>
            <HumanSelect
              value={mode}
              onChange={(event) => setMode(event.target.value)}
              options={MODES.map((entry) => ({ value: entry.value, label: entry.label }))}
              disabled={!geo || !canEdit || saving}
            />
          </label>
        </div>

        {mode === "international_selected" ? (
          <fieldset className="rounded-md border border-border p-3">
            <legend className="px-1 text-xs font-medium">Selected regions</legend>
            <div className="grid gap-1 sm:grid-cols-3">
              {regions.map((region) => (
                <label key={region.code} className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={regionIds.includes(region.code)} onChange={() => toggleRegion(region.code)} disabled={!geo || !canEdit || saving} />
                  {region.name}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}

        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] text-muted-foreground">
            {geo?.regions?.length ? `Stored regions: ${geo.regions.map((region) => region.name).join(", ")}` : "No region rows stored for this mode."}
          </p>
          <Button type="button" size="sm" onClick={() => void save()} disabled={!geo || !canEdit || saving}>Save targeting</Button>
        </div>
      </section>

      {rateId ? (
        <PolicyAssignmentsEditor
          api={api}
          targetType="rate"
          targetId={rateId}
          targetLabel={rates.find((rate) => rate.id === rateId)?.name}
          canEdit={canEdit}
        />
      ) : null}
    </div>
  );
}
