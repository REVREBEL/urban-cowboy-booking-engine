"use client";
import { Button } from "../ui/button.tsx";
import { NativeSelect } from "../ui/native-select.tsx";
import { Input } from "../ui/input.tsx";
import { Textarea } from "../ui/textarea.tsx";
/** Manage tenant-scoped application settings independently of legacy site-settings revisions. */
import { useCallback, useState } from "react";
import type { DashboardApi } from "../../../src/dashboard/api";
import { writableAppSetting } from "../../../src/dashboard/appSettingsPayload";
import { EmptyPanel, ErrorPanel, LoadingPanel } from "../../../src/dashboard/states";
import { useDashboardResource } from "../../../src/dashboard/useDashboardResource";

type ValueType = "boolean" | "string" | "number" | "json";
type Setting = {
  id?: string;
  settingKey: string;
  groupName: string;
  portalName: string;
  description: string | null;
  valueType: ValueType;
  defaultValue: unknown;
  value: unknown | null;
  enabled: boolean;
  isGlobal: boolean;
  targetTable: string | null;
  targetId: string | null;
  locationIds: string[];
};
type Location = { id: string; name: string; slug: string };
type Registry = { items: Array<Setting & { id: string }>; locations: Location[] };
const BLANK: Setting = {
  settingKey: "", groupName: "General", portalName: "", description: null,
  valueType: "boolean", defaultValue: false, value: null,
  enabled: false, isGlobal: false, targetTable: null, targetId: null, locationIds: [],
};

function encodeValue(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value) ?? "";
}
function decodeValue(text: string, type: ValueType): unknown {
  if (type === "string") return text;
  if (type === "boolean") return text === "true";
  if (type === "number") {
    const num = Number(text);
    if (!text.trim() || !Number.isFinite(num)) throw Error("Enter a valid number");
    return num;
  }
  return JSON.parse(text);
}

export function AppSettingsRegistryPanel({ api }: { api: DashboardApi }) {
  const load = useCallback(() => api.get<Registry>("/api/admin/app-settings"), [api]);
  const { data, loading, error, reload } = useDashboardResource(load);
  const [editing, setEditing] = useState<Setting | null>(null);
  const [defaultText, setDefaultText] = useState("false");
  const [valueText, setValueText] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  function begin(row: Setting) {
    setEditing({ ...row, locationIds: [...row.locationIds] });
    setDefaultText(encodeValue(row.defaultValue));
    setValueText(row.value === null ? "" : encodeValue(row.value));
    setFormError(null);
  }
  function update(changes: Partial<Setting>) {
    setEditing((prev) => prev ? { ...prev, ...changes } : prev);
  }
  async function save() {
    if (!editing) return;
    setBusy(true);
    setFormError(null);
    try {
      const body = {
        ...writableAppSetting(editing),
        defaultValue: decodeValue(defaultText, editing.valueType),
        value: valueText.trim() ? decodeValue(valueText, editing.valueType) : null,
        targetTable: editing.targetTable?.trim() || null,
        targetId: editing.targetId?.trim() || null,
        locationIds: editing.isGlobal ? [] : editing.locationIds,
      };
      if (editing.id) await api.patch(`/api/admin/app-settings/${encodeURIComponent(editing.id)}`, body);
      else await api.post("/api/admin/app-settings", body);
      setEditing(null);
      reload();
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause));
    } finally { setBusy(false); }
  }
  if (loading) return <LoadingPanel label="Loading application settings" />;
  if (error) return <ErrorPanel message={error} onRetry={reload} />;
  if (!data) return <EmptyPanel message="Application settings are unavailable." />;
  const groups = Array.from(new Set(data.items.map((item) => item.groupName))).sort();
  return (
    <section className="rounded-xl border border-border bg-card space-y-4 p-4 sm:p-6" aria-label="Application settings registry">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-xl text-foreground">Application settings registry</h2>
          <p className="text-sm text-muted-foreground">Global controls, property assignments, and specific feature targets.</p>
        </div>
        <Button type="button" variant="outline" onClick={() => begin({ ...BLANK })}>Add setting</Button>
      </div>
      {data.items.length === 0 && <p className="text-sm text-muted-foreground">No settings registered yet.</p>}
      {groups.map((group) => (
        <div key={group} className="space-y-2">
          <h3 className="font-heading text-lg">{group}</h3>
          {data.items.filter((item) => item.groupName === group).map((item) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
              <div>
                <strong className="text-sm">{item.portalName}</strong>
                <p className="text-xs text-muted-foreground">{item.settingKey} · {item.isGlobal ? "Global" : `${item.locationIds.length} locations`} · {item.enabled ? "On" : "Off"}</p>
                {item.targetTable && <p className="text-xs text-muted-foreground">{item.targetTable} / {item.targetId}</p>}
              </div>
              <Button type="button" variant="outline" onClick={() => begin(item)}>Edit</Button>
            </div>
          ))}
        </div>
      ))}
      {editing && (
        <form className="space-y-3 rounded-md border p-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
          <h3 className="font-heading text-lg">{editing.id ? "Edit setting" : "New setting"}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid min-w-0 gap-2 text-sm font-medium"><span>Setting key</span><Input required maxLength={160} value={editing.settingKey} onChange={e=>update({settingKey:e.target.value})}/></label>
            <label className="grid min-w-0 gap-2 text-sm font-medium"><span>Group name</span><Input required maxLength={120} value={editing.groupName} onChange={e=>update({groupName:e.target.value})}/></label>
            <label className="grid min-w-0 gap-2 text-sm font-medium"><span>Portal name</span><Input required maxLength={200} value={editing.portalName} onChange={e=>update({portalName:e.target.value})}/></label>
            <label className="grid min-w-0 gap-2 text-sm font-medium"><span>Value type</span><NativeSelect className="w-full" value={editing.valueType} onChange={e=>{const type=e.target.value as ValueType;update({valueType:type});setDefaultText(type==="boolean"?"false":type==="string"?"":type==="number"?"0":"{}");setValueText("");}}>{["boolean","string","number","json"].map(type=><option key={type}>{type}</option>)}</NativeSelect></label>
            <label className="grid min-w-0 gap-2 text-sm font-medium"><span>Default value</span><Input required={editing.valueType!=="string"} value={defaultText} onChange={e=>setDefaultText(e.target.value)}/></label>
            <label className="grid min-w-0 gap-2 text-sm font-medium"><span>Override value (blank = use default)</span><Input value={valueText} onChange={e=>setValueText(e.target.value)}/></label>
            <label className="grid min-w-0 gap-2 text-sm font-medium"><span>Target table / resource</span><Input placeholder="room_types or app_copy" value={editing.targetTable ?? ""} onChange={e=>update({targetTable:e.target.value || null})}/></label>
            <label className="grid min-w-0 gap-2 text-sm font-medium"><span>Target ID</span><Input placeholder="feature-1" value={editing.targetId ?? ""} onChange={e=>update({targetId:e.target.value || null})}/></label>
          </div>
          <label className="grid min-w-0 gap-2 text-sm font-medium"><span>Description</span><Textarea maxLength={2000} rows={2} value={editing.description ?? ""} onChange={e=>update({description:e.target.value || null})}/></label>
          <div className="flex flex-wrap gap-6">
            <label className="grid min-w-0 gap-2 text-sm font-medium"><span>Enabled</span><input className="size-5 accent-primary" type="checkbox" checked={editing.enabled} onChange={e=>update({enabled:e.target.checked})}/></label>
            <label className="grid min-w-0 gap-2 text-sm font-medium"><span>Global (all locations)</span><input className="size-5 accent-primary" type="checkbox" checked={editing.isGlobal} onChange={e=>update({isGlobal:e.target.checked,locationIds:e.target.checked?[]:editing.locationIds})}/></label>
          </div>
          <fieldset className="space-y-2" disabled={editing.isGlobal}>
            <legend className="text-sm font-medium">Applicable locations {editing.isGlobal ? "— disabled for global settings" : ""}</legend>
            <div className="flex flex-wrap gap-4">
              {data.locations.map((location)=><label key={location.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editing.locationIds.includes(location.id)} onChange={e=>update({locationIds:e.target.checked?[...editing.locationIds,location.id]:editing.locationIds.filter(id=>id!==location.id)})}/>{location.name}</label>)}
            </div>
          </fieldset>
          {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
          <div className="flex gap-3">
            <Button type="submit" disabled={busy}>{busy?"Saving…":"Save setting"}</Button>
            <Button type="button" variant="outline" onClick={()=>setEditing(null)} disabled={busy}>Cancel</Button>
          </div>
        </form>
      )}
    </section>
  );
}
