"use client";

import { useCallback, useState } from "react";
import { Info } from "lucide-react";
import {
  AUTO_PUBLISH_EVENTS_KEY,
  ENGINE_OPTION_DEFINITIONS,
  LAYOUT_OPTIONS,
  notifyEngineOptionsChanged,
  type EngineOptionValue,
} from "@/shared/engine-options";
import { Button } from "../ui/button.tsx";
import { NativeSelect } from "../ui/native-select.tsx";
import { Card } from "../ui/card.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../ui/tooltip.tsx";
import type { DashboardApi } from "../../../src/dashboard/api";
import { EmptyPanel, ErrorPanel, LoadingPanel } from "../../../src/dashboard/states";
import { useDashboardResource } from "../../../src/dashboard/useDashboardResource";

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

function stateKey(settingKey: string, locationId: string | null): string {
  return locationId ? `${settingKey}::${locationId}` : settingKey;
}

function Toggle({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  disabled: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={[
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        "disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "border-primary bg-primary" : "border-border bg-muted",
      ].join(" ")}
    >
      <span
        aria-hidden="true"
        className={[
          "block size-4 rounded-full bg-background shadow-sm transition-transform",
          checked ? "translate-x-5" : "translate-x-1",
        ].join(" ")}
      />
    </button>
  );
}

export function EngineOptionsPanel({ api }: { api: DashboardApi }) {
  const load = useCallback(
    () => api.get<EngineOptionsResponse>("/api/admin/engine-options"),
    [api],
  );
  const { data, loading, error, reload } = useDashboardResource(load);
  const [scopeId, setScopeId] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Record<string, EngineOptionValueState>>({});
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  function resolvedState(
    entry: EngineOptionEntry,
    locationId: string | null,
  ): EngineOptionValueState {
    const override = overrides[stateKey(entry.settingKey, locationId)];
    if (override) return override;
    if (locationId) {
      const propertyState = entry.properties[locationId];
      if (propertyState) return propertyState;
    }
    return entry.tenant;
  }

  async function save(
    entry: EngineOptionEntry,
    value: EngineOptionValue,
    locationId: string | null,
  ) {
    const key = stateKey(entry.settingKey, locationId);
    setPendingKey(key);
    setActionError(null);

    try {
      const body: {
        settingKey: string;
        value: EngineOptionValue;
        locationId?: string;
      } = {
        settingKey: entry.settingKey,
        value,
      };

      if (locationId && !entry.isGlobal) body.locationId = locationId;

      const result = await api.patch<{
        settingKey: string;
        value: EngineOptionValue;
        source: EngineOptionValueState["source"];
      }>("/api/admin/engine-options", body);

      const previous = resolvedState(entry, locationId);
      const savedState: EngineOptionValueState = {
        value: result.value,
        source: result.source,
        configured: true,
        enabled: previous.enabled,
      };

      const nextStates: Record<string, EngineOptionValueState> = {
        [key]: savedState,
      };

      if (!locationId) {
        for (const [propertyId, propertyState] of Object.entries(entry.properties)) {
          if (propertyState.source === "property") continue;
          nextStates[stateKey(entry.settingKey, propertyId)] = savedState;
        }
      }

      setOverrides((current) => ({ ...current, ...nextStates }));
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
  const visibleDefinitions = ENGINE_OPTION_DEFINITIONS.filter(
    (definition) =>
      entryByKey.has(definition.settingKey) &&
      (scopeId === null || !definition.isGlobal),
  );

  const groupNames = Array.from(
    new Set(visibleDefinitions.map((definition) => definition.groupName)),
  );

  return (
    <section className="min-w-0 space-y-5" aria-label="Engine options">
      <div className="flex flex-wrap items-center justify-end gap-3">
        <label className="flex min-w-0 items-center gap-2 text-sm font-medium">
          <span>Scope</span>
          <NativeSelect
            className="min-w-[220px]"
            value={scopeId ?? ""}
            onChange={(event) => setScopeId(event.target.value || null)}
          >
            <option value="">All Properties</option>
            {data.locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </NativeSelect>
        </label>
      </div>

      <TooltipProvider delayDuration={200}>
        <Card className="p-8 sm:p-12">
          {groupNames.map((groupName, groupIndex) => (
            <section
              key={groupName}
              className={groupIndex === 0 ? "" : "mt-8 border-t border-border pt-8"}
            >
              <h3 className="mb-6 text-lg font-semibold">{groupName}</h3>

              <div className="space-y-6">
                {visibleDefinitions
                  .filter((definition) => definition.groupName === groupName)
                  .map((definition) => {
                    const entry = entryByKey.get(definition.settingKey)!;
                    const effectiveScopeId = definition.isGlobal ? null : scopeId;
                    const state = resolvedState(entry, effectiveScopeId);
                    const key = stateKey(definition.settingKey, effectiveScopeId);
                    const pending = pendingKey === key;

                    return (
                      <div
                        key={definition.settingKey}
                        className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <strong className="text-sm">{entry.portalName}</strong>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                className="inline-flex size-5 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                aria-label={`About ${entry.portalName}`}
                              >
                                <Info className="size-3.5" aria-hidden="true" />
                              </button>
                            </TooltipTrigger>
                            <TooltipContent className="max-w-xs">
                              {entry.description}
                            </TooltipContent>
                          </Tooltip>
                        </div>

                        <div className="flex min-w-0 flex-wrap items-center gap-2 lg:justify-end">
                          {entry.settingKey === AUTO_PUBLISH_EVENTS_KEY ? (
                            <NativeSelect
                              aria-label={entry.portalName}
                              value={String(state.value === true)}
                              disabled={pending}
                              onChange={(event) => void save(entry, event.target.value === "true", effectiveScopeId)}
                            >
                              <option value="false">Save as Draft</option>
                              <option value="true">Auto-Publish</option>
                            </NativeSelect>
                          ) : entry.valueType === "boolean" ? (
                            <Toggle
                              checked={state.value === true}
                              disabled={pending}
                              label={entry.portalName}
                              onChange={(checked) =>
                                void save(entry, checked, effectiveScopeId)
                              }
                            />
                          ) : (
                            <div
                              className="flex flex-wrap gap-1"
                              role="group"
                              aria-label={`${entry.portalName} layout`}
                            >
                              {LAYOUT_OPTIONS.map((option) => {
                                const selected = state.value === option;
                                return (
                                  <Button
                                    key={option}
                                    variant={selected ? "default" : "outline"}
                                    size="sm"
                                    aria-pressed={selected}
                                    disabled={pending}
                                    onClick={() =>
                                      void save(entry, option, effectiveScopeId)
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
            </section>
          ))}
        </Card>
      </TooltipProvider>

      {actionError && (
        <p role="alert" className="text-sm text-destructive">
          {actionError}
        </p>
      )}
    </section>
  );
}
