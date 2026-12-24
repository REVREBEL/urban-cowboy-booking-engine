// COW-159 Wordsmith editor: sys_app_copy definitions grouped and ordered by
// the system catalog, with tenant and property override layers.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { DashboardApi } from "./api";
import { ErrorPanel, LoadingPanel } from "./states";
import { useDashboardResource } from "./useDashboardResource";
import { IconPicker } from "./IconPicker";
import {
  APP_COPY_TEXT_MAX_LENGTH,
  POLICY_LANGUAGE_GROUP,
  POLICY_LANGUAGE_MAX_LENGTH,
  validateAppCopyText,
  type AppCopyDefinitionView,
} from "../types/app-copy";

interface LocationOption { id: string; name: string; slug: string }
interface WordsmithResponse {
  definitions: AppCopyDefinitionView[];
  locations: LocationOption[];
  selectedLocationId: string | null;
}

const sourceLabel: Record<AppCopyDefinitionView["source"], string> = {
  system: "System default",
  tenant: "Tenant override",
  property: "Property override",
};

function displayText(value: string | null): string {
  return value === null ? "—" : value === "" ? "(empty override)" : value;
}

function CopyFieldCard({
  api,
  definition,
  locationId,
  locationName,
  onSaved,
}: {
  api: DashboardApi;
  definition: AppCopyDefinitionView;
  locationId: string | null;
  locationName: string | null;
  onSaved: () => void;
}) {
  const isText = definition.valueType === "text";
  const isPolicy = definition.groupName === POLICY_LANGUAGE_GROUP;
  // The catalog owns the per-record limit; without metadata fall back to the
  // same group-aware legacy rules as validateAppCopyText so the counter and
  // the server can never disagree.
  const maxCharacters = definition.maxCharacters ?? (isPolicy ? POLICY_LANGUAGE_MAX_LENGTH : APP_COPY_TEXT_MAX_LENGTH);
  const [tenantValue, setTenantValue] = useState(
    isText ? definition.tenantOverride?.text ?? "" : definition.tenantOverride?.iconId ?? "",
  );
  const [propertyValue, setPropertyValue] = useState(
    isText ? definition.propertyOverride?.text ?? "" : definition.propertyOverride?.iconId ?? "",
  );
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  useEffect(() => {
    setTenantValue(isText ? definition.tenantOverride?.text ?? "" : definition.tenantOverride?.iconId ?? "");
    setPropertyValue(isText ? definition.propertyOverride?.text ?? "" : definition.propertyOverride?.iconId ?? "");
    setStatus("");
  }, [
    definition.copyKey,
    definition.tenantOverride?.text,
    definition.tenantOverride?.iconId,
    definition.propertyOverride?.text,
    definition.propertyOverride?.iconId,
    isText,
  ]);

  async function write(scope: "tenant" | "property", kind: "save" | "inherit") {
    const value = scope === "tenant" ? tenantValue : propertyValue;
    if (kind === "save" && isText) {
      const problem = validateAppCopyText(definition.groupName, value, definition.maxCharacters);
      if (problem) { setStatus(problem.replaceAll("_", " ")); return; }
    }
    if (kind === "save" && !isText && !value) {
      setStatus("Select an icon first."); return;
    }
    setBusy(true); setStatus("");
    try {
      await api.put(`/api/admin/app-copy/${encodeURIComponent(definition.copyKey)}`, {
        scope,
        ...(scope === "property" ? { locationId } : {}),
        ...(kind === "inherit"
          ? { inherit: true }
          : isText ? { text: value } : { iconId: value }),
      });
      setStatus(kind === "inherit" ? "Override cleared; value inherits." : "Saved.");
      onSaved();
    } catch (cause) {
      setStatus(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  function textControl(
    value: string,
    onChange: (next: string) => void,
    label: string,
    disabled: boolean,
  ) {
    if (isPolicy) {
      return (
        <div className="space-y-1">
          <input
            className="oc-input w-full"
            aria-label={label}
            type="text"
            maxLength={maxCharacters}
            value={value}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value.replace(/[\r\n]/g, " "))}
          />
          <p className={`text-right text-xs ${value.length > maxCharacters ? "text-destructive" : "text-muted-foreground"}`}>
            {value.length}/{maxCharacters}
          </p>
        </div>
      );
    }
    return (
      <textarea
        className="oc-input w-full"
        aria-label={label}
        rows={3}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }

  return (
    <article className="card space-y-3 p-4">
      <header className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-heading text-base">{definition.portalName}</h4>
          <span className="rounded border border-border px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">
            {definition.valueType}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">{definition.description}</p>
        <code className="block text-[11px] text-muted-foreground">{definition.copyKey}</code>
        {(definition.subgroup || definition.contentSlot || definition.groupId) && (
          <p className="text-[11px] text-muted-foreground">
            {[definition.groupId, definition.subgroup, definition.contentSlot].filter(Boolean).join(" · ")}
            {definition.subgroupDescription ? ` — ${definition.subgroupDescription}` : ""}
          </p>
        )}
      </header>

      <div className="rounded-md border border-border bg-muted/20 p-2 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Effective</span>
          <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-medium text-accent-foreground">
            {sourceLabel[definition.source]}
          </span>
        </div>
        {isText ? (
          <p className="mt-1 break-words">{displayText(definition.effectiveText)}</p>
        ) : definition.effectiveIconPath ? (
          <div className="mt-1 flex items-center gap-2">
            <img alt="" src={definition.effectiveIconPath} className="h-7 w-7 object-contain" />
            <code className="text-[11px]">{definition.effectiveIconPath}</code>
          </div>
        ) : <p className="mt-1">No icon</p>}
      </div>

      <section className="space-y-2 rounded-md border border-border p-2">
        <h5 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Tenant override</h5>
        {isText ? textControl(tenantValue, setTenantValue, `${definition.portalName} tenant override`, busy) : (
          <IconPicker
            api={api}
            label={`${definition.portalName} tenant icon`}
            value={tenantValue || null}
            locationId={locationId}
            disabled={busy}
            onChange={(iconId) => setTenantValue(iconId ?? "")}
          />
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="oc-input" disabled={busy} onClick={() => void write("tenant", "save")}>Save tenant</button>
          <button type="button" className="oc-input" disabled={busy} onClick={() => void write("tenant", "inherit")}>Clear tenant</button>
        </div>
      </section>

      <section className="space-y-2 rounded-md border border-border p-2">
        <h5 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Property override{locationName ? ` · ${locationName}` : ""}
        </h5>
        {locationId ? (
          <>
            {isText ? textControl(propertyValue, setPropertyValue, `${definition.portalName} property override`, busy) : (
              <IconPicker
                api={api}
                label={`${definition.portalName} property icon`}
                value={propertyValue || null}
                locationId={locationId}
                disabled={busy}
                onChange={(iconId) => setPropertyValue(iconId ?? "")}
              />
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="oc-input" disabled={busy} onClick={() => void write("property", "save")}>Save property</button>
              <button type="button" className="oc-input" disabled={busy} onClick={() => void write("property", "inherit")}>Clear property</button>
            </div>
          </>
        ) : (
          <p className="text-xs text-muted-foreground">Select a property to edit property overrides.</p>
        )}
      </section>

      {status && <p role="status" className="text-xs">{status}</p>}
    </article>
  );
}

export function WordsmithPanel({ api }: { api: DashboardApi }) {
  const [locationId, setLocationId] = useState<string | undefined>(undefined);
  const load = useCallback(
    () => api.get<WordsmithResponse>("/api/admin/app-copy", locationId ? { location: locationId } : {}),
    [api, locationId],
  );
  const { data, error, loading, reload } = useDashboardResource(load);

  const locationName = useMemo(
    () => data?.locations.find((entry) => entry.id === (data.selectedLocationId ?? locationId))?.name ?? null,
    [data, locationId],
  );
  const activeLocation = data?.selectedLocationId ?? locationId ?? null;
  const groups = useMemo(() => {
    const map = new Map<string, AppCopyDefinitionView[]>();
    for (const definition of data?.definitions ?? []) {
      const list = map.get(definition.groupName) ?? [];
      list.push(definition);
      map.set(definition.groupName, list);
    }
    return [...map.entries()];
  }, [data]);

  if (loading && !data) return <LoadingPanel label="Loading Wordsmith copy" />;
  if (error) return <ErrorPanel message={error} onRetry={reload} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-heading text-xl">Wordsmith</h2>
          <p className="text-sm text-muted-foreground">
            System copy definitions from <code>sys_app_copy</code>. Property overrides win over tenant overrides, then the system default.
          </p>
        </div>
        <div className="flex items-end gap-2">
          {!data?.selectedLocationId && (
            <label className="flex flex-col gap-1 text-sm">
              Property
              <select
                className="oc-input"
                aria-label="Property"
                value={locationId ?? ""}
                onChange={(event) => setLocationId(event.target.value || undefined)}
              >
                <option value="">Portfolio (tenant only)</option>
                {data?.locations.map((location) => (
                  <option key={location.id} value={location.id}>{location.name}</option>
                ))}
              </select>
            </label>
          )}
          <button type="button" className="oc-input" onClick={reload}>Refresh</button>
        </div>
      </div>

      {groups.length === 0 && (
        <p role="status" className="text-sm text-muted-foreground">No system copy definitions are registered.</p>
      )}

      {groups.map(([groupName, definitions]) => (
        <section key={groupName} className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2">
            <h3 className="font-heading text-lg">{groupName}</h3>
            <span className="text-xs text-muted-foreground">{definitions.length} field{definitions.length === 1 ? "" : "s"}</span>
            {groupName === POLICY_LANGUAGE_GROUP && (
              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                Single line · {definitions.find((entry) => entry.maxCharacters != null)?.maxCharacters ?? POLICY_LANGUAGE_MAX_LENGTH} character limit
              </span>
            )}
          </div>
          <div className="grid gap-3 xl:grid-cols-2">
            {definitions.map((definition) => (
              <CopyFieldCard
                key={`${definition.copyKey}:${definition.tenantOverride?.text ?? definition.tenantOverride?.iconId ?? ""}:${definition.propertyOverride?.text ?? definition.propertyOverride?.iconId ?? ""}`}
                api={api}
                definition={definition}
                locationId={activeLocation}
                locationName={locationName}
                onSaved={reload}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
