/**
 * COW-146 Engine Options panel for the nine v10 `sys_app_settings` definitions.
 *
 * Values resolve through system defaults, tenant overrides, and property
 * overrides. Unconfigured booleans render an explicit On/Off pair with
 * neither option selected, so an administrator can save either value in one
 * click (needed for options whose system default is true); unconfigured
 * layouts show nothing selected. Controls never write on render: only an
 * explicit user edit PATCHes an override, and there is no reset/inherit
 * action. A successful PATCH also notifies stale flag consumers through
 * notifyEngineOptionsChanged().
 */
import { useCallback, useState } from "react";
import {
  ENGINE_OPTION_DEFINITIONS,
  LAYOUT_OPTIONS,
  notifyEngineOptionsChanged,
  type EngineOptionValue,
} from "@/shared/engine-options";
import { Button } from "@/components/ui/Button";
import type { DashboardApi } from "./api";
import { EmptyPanel, ErrorPanel, LoadingPanel } from "./states";
import { useDashboardResource } from "./useDashboardResource";

interface EngineOptionValueState {
  value: EngineOptionValue;
  source: "system" | "tenant" | "property";
  configured: boolean;
  enabled: boolean;
}

interface EngineOptionEntry {
  settingKey: string;
  groupName: string;
  portalName: string;
  description: string;
  valueType: "boolean" | "string";
  defaultValue: EngineOptionValue;
  isGlobal: boolean;
  tenant: EngineOptionValueState;
  properties: Record<string, EngineOptionValueState>;
}

interface EngineOptionsResponse {
  definitions: EngineOptionEntry[];
  locations: Array<{ id: string; slug: string; name: string }>;
  rateCardsEnabled: boolean;
}

const SOURCE_LABELS: Record<EngineOptionValueState["source"], string> = {
  system: "System default",
  tenant: "Tenant override",
  property: "Property override",
};

function stateKey(settingKey: string, locationId: string | null): string {
  return locationId ? `${settingKey}::${locationId}` : settingKey;
}

function SourceBadge({ state }: { state: EngineOptionValueState }) {
  if (!state.configured) {
    return (
      <span className="rounded border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
        Not configured
      </span>
    );
  }
  const overridden = state.source !== "system";
  return (
    <span
      className={
        overridden
          ? "rounded bg-accent px-2 py-0.5 text-[11px] font-medium text-accent-foreground"
          : "rounded bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"
      }
    >
      {SOURCE_LABELS[state.source]}
    </span>
  );
}

export function EngineOptionsPanel({ api }: { api: DashboardApi }) {
  const load = useCallback(
    () => api.get<EngineOptionsResponse>("/api/admin/engine-options"),
    [api],
  );
  const { data, loading, error, reload } = useDashboardResource(load);
  // Selected scope per property-capable setting key: null = tenant level.
  const [scopeBySetting, setScopeBySetting] = useState<Record<string, string | null>>({});
  // Successful PATCH responses kept locally so no reload is needed; keyed like stateKey.
  const [overrides, setOverrides] = useState<Record<string, EngineOptionValueState>>({});
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  function resolvedState(entry: EngineOptionEntry, locationId: string | null): EngineOptionValueState {
    const override = overrides[stateKey(entry.settingKey, locationId)];
    if (override) return override;
    if (locationId) {
      const propertyState = entry.properties[locationId];
      if (propertyState) return propertyState;
    }
    return entry.tenant;
  }

  async function save(entry: EngineOptionEntry, value: EngineOptionValue, locationId: string | null) {
    const key = stateKey(entry.settingKey, locationId);
    setPendingKey(key);
    setActionError(null);
    try {
      const body: { settingKey: string; value: EngineOptionValue; locationId?: string } = {
        settingKey: entry.settingKey,
        value,
      };
      // A property override is only valid for non-global definitions.
      if (locationId && !entry.isGlobal) body.locationId = locationId;
      const result = await api.patch<{ settingKey: string; value: EngineOptionValue; source: EngineOptionValueState["source"] }>(
        "/api/admin/engine-options",
        body,
      );
      const previous = resolvedState(entry, locationId);
      const savedState: EngineOptionValueState = {
        value: result.value,
        source: result.source,
        configured: true,
        enabled: previous.enabled,
      };
      const nextStates: Record<string, EngineOptionValueState> = { [key]: savedState };
      if (!locationId) {
        // A tenant save changes every inheriting property. Keep explicit
        // property overrides intact, but update the rest from the new tenant
        // value so switching scope does not show the pre-save snapshot.
        for (const [propertyId, propertyState] of Object.entries(entry.properties)) {
          if (propertyState.source === "property") continue;
          nextStates[stateKey(entry.settingKey, propertyId)] = savedState;
        }
      }
      setOverrides((current) => ({ ...current, ...nextStates }));
      // COW-146 review: sidebar, landing count and direct-route guards reload
      // on ENGINE_OPTIONS_CHANGE_EVENT; this panel updates its own overlay.
      notifyEngineOptionsChanged();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPendingKey(null);
    }
  }

  if (loading) return <LoadingPanel label="Loading engine options" />;
  if (error) return <ErrorPanel message={error} onRetry={reload} />;
  if (!data) return <EmptyPanel message="Engine options are unavailable." />;

  const entryByKey = new Map(data.definitions.map((entry) => [entry.settingKey, entry]));
  // The shared contract orders the groups and their settings; definitions the
  // API has not resolved yet are simply not rendered.
  const groupNames: string[] = [];
  for (const definition of ENGINE_OPTION_DEFINITIONS) {
    if (!entryByKey.has(definition.settingKey)) continue;
    if (!groupNames.includes(definition.groupName)) groupNames.push(definition.groupName);
  }

  return (
    <section className="card space-y-4 p-4" aria-label="Engine options">
      <div>
        <h2 className="font-heading text-xl text-foreground">Engine options</h2>
        <p className="text-sm text-muted-foreground">
          Booking engine switches and layouts, resolved from system defaults, tenant overrides,
          and property overrides. Unconfigured controls show their default state until you save
          an override.
        </p>
      </div>

      {groupNames.map((groupName) => (
        <div key={groupName} className="space-y-2">
          <h3 className="font-heading text-lg text-foreground">{groupName}</h3>
          {ENGINE_OPTION_DEFINITIONS.filter(
            (definition) =>
              definition.groupName === groupName && entryByKey.has(definition.settingKey),
          ).map((definition) => {
            const entry = entryByKey.get(definition.settingKey)!;
            const scopeId = definition.isGlobal ? null : scopeBySetting[definition.settingKey] ?? null;
            const state = resolvedState(entry, scopeId);
            const key = stateKey(definition.settingKey, scopeId);
            const pending = pendingKey === key;
            return (
              <div key={definition.settingKey} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
                <div className="min-w-0 space-y-0.5">
                  <strong className="text-sm">{entry.portalName}</strong>
                  <p className="text-xs text-muted-foreground">{entry.description}</p>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {!definition.isGlobal && (
                    <label className="oc-field">
                      <span className="sr-only">{entry.portalName} scope</span>
                      <select
                        className="oc-input"
                        value={scopeId ?? ""}
                        onChange={(event) =>
                          setScopeBySetting((current) => ({
                            ...current,
                            [definition.settingKey]: event.target.value || null,
                          }))
                        }
                      >
                        <option value="">Tenant level</option>
                        {data.locations.map((location) => (
                          <option key={location.id} value={location.id}>
                            {location.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <SourceBadge state={state} />
                  {entry.valueType === "boolean" ? (
                    state.configured ? (
                      <label className="oc-field">
                        <span className="sr-only">{entry.portalName}</span>
                        <input
                          className="oc-switch"
                          type="checkbox"
                          checked={state.configured && state.value === true}
                          disabled={pending}
                          onChange={(event) =>
                            void save(entry, event.target.checked, scopeId)
                          }
                        />
                      </label>
                    ) : (
                      // COW-146 review: an unconfigured boolean shows an
                      // explicit On/Off pair with NEITHER option aria-pressed,
                      // so either value can be saved in one click (a plain
                      // unchecked switch misrepresented default-true options
                      // and could not reach Off in a single action).
                      <div
                        className="oc-segmented"
                        role="group"
                        aria-label={`${entry.portalName} on or off`}
                      >
                        <Button
                          variant="outline"
                          colorScheme="light"
                          size="small"
                          textCase="title"
                          disabled={pending}
                          onClick={() => void save(entry, false, scopeId)}
                        >
                          Off
                        </Button>
                        <Button
                          variant="outline"
                          colorScheme="light"
                          size="small"
                          textCase="title"
                          disabled={pending}
                          onClick={() => void save(entry, true, scopeId)}
                        >
                          On
                        </Button>
                      </div>
                    )
                  ) : (
                    <div className="oc-segmented" role="group" aria-label={`${entry.portalName} layout`}>
                      {LAYOUT_OPTIONS.map((option) => {
                        const selected = state.configured && state.value === option;
                        return (
                          <Button
                            key={option}
                            variant={selected ? "filled" : "outline"}
                            colorScheme="light"
                            size="small"
                            textCase="title"
                            aria-pressed={selected}
                            disabled={pending}
                            onClick={() =>
                              void save(entry, option, scopeId)
                            }
                          >
                            {option === "card" ? "Card Layout" : "Photo Layout"}
                          </Button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ))}

      {actionError && (
        <p role="alert" className="text-sm text-destructive">{actionError}</p>
      )}
    </section>
  );
}
