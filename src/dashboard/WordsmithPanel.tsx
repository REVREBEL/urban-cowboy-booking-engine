// COW-159/COW-218 Wordsmith editor: definitions come from the catalog API,
// grouped by the catalog group id then subgroup metadata and rendered through
// the reusable content catalog. copyKey stays the persistence identity.
import { useCallback, useMemo, useState } from "react";
import type { DashboardApi } from "./api";
import { ErrorPanel, LoadingPanel } from "./states";
import { useDashboardResource } from "./useDashboardResource";
import { IconPicker } from "./IconPicker";
import { mapAppCopyCatalog } from "./app-copy-mapper";
import { ContentCatalog, type ContentCatalogIconSelectorProps } from "../components/content";
import {
  validateAppCopyText,
  type AppCopyAdminResponse,
} from "../types/app-copy";
import type { ContentCatalogWrite } from "../types/content-catalog";

export function WordsmithPanel({ api }: { api: DashboardApi }) {
  const [locationId, setLocationId] = useState<string | undefined>(undefined);
  const load = useCallback(
    () => api.get<AppCopyAdminResponse>("/api/admin/app-copy", locationId ? { location: locationId } : {}),
    [api, locationId],
  );
  const { data, error, loading, reload } = useDashboardResource(load);

  const activeLocation = data?.selectedLocationId ?? locationId ?? null;
  const locationName = useMemo(
    () => data?.locations.find((entry) => entry.id === activeLocation)?.name ?? null,
    [data, activeLocation],
  );
  const catalog = useMemo(() => mapAppCopyCatalog(data), [data]);

  const onWrite = useCallback(async ({ field, scope, kind, value }: ContentCatalogWrite) => {
    if (kind === "save" && field.valueType === "text") {
      const problem = validateAppCopyText(field.groupName, value, field.maxCharacters);
      if (problem) throw new Error(problem.replaceAll("_", " "));
    }
    if (kind === "save" && field.valueType === "icon" && !value) {
      throw new Error("Select an icon first.");
    }
    if (scope === "property" && !activeLocation) {
      throw new Error("Select a property to edit property overrides.");
    }
    await api.put(`/api/admin/app-copy/${encodeURIComponent(field.id)}`, {
      scope,
      ...(scope === "property" ? { locationId: activeLocation } : {}),
      ...(kind === "inherit"
        ? { inherit: true }
        : field.valueType === "text" ? { text: value } : { iconId: value }),
    });
    reload();
    return kind === "inherit" ? "Override cleared; value inherits." : "Saved.";
  }, [api, activeLocation, reload]);

  const renderIconSelector = useCallback(({
    value,
    label,
    disabled,
    onChange,
  }: ContentCatalogIconSelectorProps) => (
    <IconPicker
      api={api}
      label={label}
      value={value || null}
      locationId={activeLocation}
      disabled={disabled}
      onChange={(iconId) => onChange(iconId ?? "")}
    />
  ), [api, activeLocation]);

  if (loading && !data) return <LoadingPanel label="Loading Wordsmith copy" />;
  if (error) return <ErrorPanel message={error} onRetry={reload} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-heading text-xl">Wordsmith</h2>
          <p className="text-sm text-muted-foreground">
            System copy catalog from <code>sys_app_copy</code>. Property overrides win over tenant overrides, then the system default.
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

      {catalog.definitionCount === 0 && (
        <p role="status" className="text-sm text-muted-foreground">No system copy definitions are registered.</p>
      )}

      <ContentCatalog
        groups={catalog.groups}
        locationId={activeLocation}
        locationName={locationName}
        onWrite={onWrite}
        renderIconSelector={renderIconSelector}
      />
    </div>
  );
}
