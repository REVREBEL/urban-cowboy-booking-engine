"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import type { DashboardApi } from "../../../src/dashboard/api.ts";
import { Button } from "../ui/button.tsx";
import { HumanSelect } from "../ui/human-select.tsx";
import { AlertCircle, CheckCircle2, Plus, RefreshCw, Trash2 } from "lucide-react";

export interface PolicyAssignmentItem {
  id: string;
  policyId: string;
  policyName?: string;
  policy_name?: string;
  targetType: string;
  targetId: string | null;
  enabled: number;
  memberOnly: number;
  displayOrder: number;
  overridePriority: number;
  bookingStartDate: string | null;
  bookingStartTime: string | null;
  bookingEndDate: string | null;
  bookingEndTime: string | null;
  stayStartDate: string | null;
  stayStartTime: string | null;
  stayEndDate: string | null;
  stayEndTime: string | null;
}

export interface PolicyLookupItem {
  id: string;
  name: string;
  type_id?: string;
  typeId?: string;
  slug?: string;
}

export type AssignmentTargetType = "property" | "room_type" | "rate";

const TARGET_SEGMENT: Record<AssignmentTargetType, string> = {
  property: "locations",
  room_type: "rooms",
  rate: "rates",
};

const POLICY_TYPE: Record<AssignmentTargetType, string> = {
  property: "property",
  room_type: "room_type",
  rate: "rate",
};

const targetPath = (targetType: AssignmentTargetType, targetId: string) =>
  `/api/admin/policy-targets/${TARGET_SEGMENT[targetType]}/${encodeURIComponent(targetId)}/assignments`;

const assignmentBody = (item: PolicyAssignmentItem) => ({
  policyId: item.policyId,
  enabled: item.enabled === 1,
  memberOnly: item.memberOnly === 1,
  displayOrder: item.displayOrder,
  overridePriority: item.overridePriority,
  bookingStartDate: item.bookingStartDate,
  bookingStartTime: item.bookingStartTime,
  bookingEndDate: item.bookingEndDate,
  bookingEndTime: item.bookingEndTime,
  stayStartDate: item.stayStartDate,
  stayStartTime: item.stayStartTime,
  stayEndDate: item.stayEndDate,
  stayEndTime: item.stayEndTime,
});

/**
 * Contextual assignment editor shared by Locations, Rooms and Rates.
 * The Worker replaces the full assignment list atomically, so every action
 * sends the complete item set and keeps ids for unchanged policies.
 */
export function PolicyAssignmentsEditor({
  api,
  targetType,
  targetId,
  targetLabel,
  canEdit,
  onChanged,
}: {
  api: DashboardApi;
  targetType: AssignmentTargetType;
  targetId: string;
  targetLabel?: string;
  canEdit: boolean;
  onChanged?: () => void;
}) {
  const [items, setItems] = useState<PolicyAssignmentItem[]>([]);
  const [inherited, setInherited] = useState<PolicyAssignmentItem[]>([]);
  const [definitions, setDefinitions] = useState<PolicyLookupItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [selectedPolicy, setSelectedPolicy] = useState("");
  const [priority, setPriority] = useState("0");
  const [order, setOrder] = useState("0");

  const path = targetPath(targetType, targetId);

  const load = useCallback(async () => {
    if (!targetId) return;
    setLoading(true);
    setError(null);
    try {
      const [assignments, policies] = await Promise.all([
        api.get<{ items?: PolicyAssignmentItem[]; inherited?: PolicyAssignmentItem[] }>(path),
        api.get<{ items?: PolicyLookupItem[] }>(`/api/admin/policies?type=${POLICY_TYPE[targetType]}`),
      ]);
      setItems(assignments.items ?? []);
      setInherited(assignments.inherited ?? []);
      setDefinitions(policies.items ?? []);
    } catch (cause: any) {
      setError(cause?.message ?? "Unable to load policy assignments.");
    } finally {
      setLoading(false);
    }
  }, [api, path, targetId, targetType]);

  useEffect(() => { void load(); }, [load]);

  const available = useMemo(
    () => definitions.filter((definition) => !items.some((item) => item.policyId === definition.id)),
    [definitions, items],
  );

  const save = useCallback(async (next: PolicyAssignmentItem[]) => {
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const result = await api.put<{ items?: PolicyAssignmentItem[]; inherited?: PolicyAssignmentItem[] }>(path, { items: next.map(assignmentBody) });
      setItems(result.items ?? []);
      setInherited(result.inherited ?? []);
      setFeedback("Assignments saved.");
      onChanged?.();
    } catch (cause: any) {
      setError(cause?.message ?? "Unable to save policy assignments.");
    } finally {
      setSaving(false);
    }
  }, [api, path, onChanged]);

  const add = async () => {
    if (!selectedPolicy) return;
    const definition = definitions.find((entry) => entry.id === selectedPolicy);
    if (!definition) return;
    const next: PolicyAssignmentItem[] = [
      ...items,
      {
        id: "",
        policyId: definition.id,
        policyName: definition.name,
        targetType,
        targetId,
        enabled: 1,
        memberOnly: 0,
        displayOrder: Number(order) || items.length,
        overridePriority: Number(priority) || 0,
        bookingStartDate: null, bookingStartTime: null, bookingEndDate: null, bookingEndTime: null,
        stayStartDate: null, stayStartTime: null, stayEndDate: null, stayEndTime: null,
      },
    ];
    await save(next);
    setSelectedPolicy("");
    setPriority("0");
    setOrder(String(next.length));
  };

  const remove = async (policyId: string) => {
    await save(items.filter((item) => item.policyId !== policyId));
  };

  const move = async (policyId: string, direction: -1 | 1) => {
    const index = items.findIndex((item) => item.policyId === policyId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= items.length) return;
    const next = [...items];
    [next[index], next[target]] = [next[target], next[index]];
    await save(next.map((item, position) => ({ ...item, displayOrder: position })));
  };

  const updatePriority = async (policyId: string, value: string) => {
    const next = items.map((item) => item.policyId === policyId ? { ...item, overridePriority: Number(value) || 0 } : item);
    await save(next);
  };

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Policy assignments</h2>
          <p className="text-xs text-muted-foreground">
            {targetLabel ? `${targetLabel} · ` : ""}Priority decides which policy wins when windows overlap.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading || saving}>
          <RefreshCw className="mr-1 h-3.5 w-3.5" /> Refresh
        </Button>
      </div>

      {error ? (
        <p role="alert" className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <AlertCircle className="h-4 w-4" /> {error}
        </p>
      ) : null}
      {feedback ? (
        <p role="status" className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" /> {feedback}
        </p>
      ) : null}

      {loading ? (
        <p role="status" className="text-xs text-muted-foreground">Loading assignments…</p>
      ) : items.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-3 py-4 text-xs text-muted-foreground">
          No policies are assigned at this level.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
          {items.map((item) => (
            <li key={item.policyId} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
              <span className="min-w-40 flex-1 font-medium">{item.policyName ?? item.policy_name ?? item.policyId}</span>
              <label className="flex items-center gap-1 text-muted-foreground">
                Order
                <input
                  className="w-14 rounded border border-input bg-background px-1 py-0.5 text-xs"
                  type="number" min={0}
                  defaultValue={item.displayOrder}
                  disabled={!canEdit || saving}
                  onBlur={(event) => {
                    const value = Number(event.target.value) || 0;
                    if (value !== item.displayOrder) {
                      void save(items.map((row) => row.policyId === item.policyId ? { ...row, displayOrder: value } : row));
                    }
                  }}
                />
              </label>
              <label className="flex items-center gap-1 text-muted-foreground">
                Priority
                <input
                  className="w-14 rounded border border-input bg-background px-1 py-0.5 text-xs"
                  type="number" min={0}
                  defaultValue={item.overridePriority}
                  disabled={!canEdit || saving}
                  onBlur={(event) => {
                    const value = Number(event.target.value) || 0;
                    if (value !== item.overridePriority) void updatePriority(item.policyId, String(value));
                  }}
                />
              </label>
              <span className={`rounded-full px-2 py-0.5 ${item.enabled === 1 ? "bg-emerald-500/10 text-emerald-700" : "bg-muted text-muted-foreground"}`}>
                {item.enabled === 1 ? "Enabled" : "Disabled"}
              </span>
              {item.memberOnly === 1 ? <span className="rounded-full bg-primary/10 px-2 py-0.5 text-primary">Members</span> : null}
              <div className="flex items-center gap-1">
                <Button type="button" variant="ghost" size="sm" disabled={!canEdit || saving} onClick={() => void move(item.policyId, -1)} aria-label={`Move ${item.policyName ?? item.policyId} up`}>↑</Button>
                <Button type="button" variant="ghost" size="sm" disabled={!canEdit || saving} onClick={() => void move(item.policyId, 1)} aria-label={`Move ${item.policyName ?? item.policyId} down`}>↓</Button>
                <Button type="button" variant="ghost" size="sm" disabled={!canEdit || saving} onClick={() => void remove(item.policyId)} aria-label={`Remove ${item.policyName ?? item.policyId}`}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {inherited.length ? (
        <div className="rounded-md border border-dashed border-border p-3">
          <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Inherited context (read-only)</p>
          <ul className="flex flex-wrap gap-1.5">
            {inherited.map((item) => (
              <li key={`${item.targetType}:${item.policyId}`} className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                {item.policyName ?? item.policy_name ?? item.policyId} · {item.targetType} · priority {item.overridePriority}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {canEdit ? (
        <div className="flex flex-wrap items-end gap-2 rounded-md border border-border bg-muted/20 p-3">
          <label className="flex min-w-48 flex-col gap-1 text-xs">
            <span className="font-medium">Add policy</span>
            <HumanSelect
              value={selectedPolicy}
              onChange={(event) => setSelectedPolicy(event.target.value)}
              options={available.map((definition) => ({ value: definition.id, label: definition.name }))}
              placeholder="Select a definition…"
              disabled={saving || available.length === 0}
            />
          </label>
          <label className="flex w-20 flex-col gap-1 text-xs">
            <span className="font-medium">Priority</span>
            <input className="rounded border border-input bg-background px-2 py-1.5 text-xs" type="number" min={0} value={priority} onChange={(event) => setPriority(event.target.value)} disabled={saving} />
          </label>
          <label className="flex w-20 flex-col gap-1 text-xs">
            <span className="font-medium">Order</span>
            <input className="rounded border border-input bg-background px-2 py-1.5 text-xs" type="number" min={0} value={order} onChange={(event) => setOrder(event.target.value)} disabled={saving} />
          </label>
          <Button type="button" size="sm" onClick={() => void add()} disabled={!selectedPolicy || saving}>
            <Plus className="mr-1 h-3.5 w-3.5" /> Assign
          </Button>
        </div>
      ) : null}
    </section>
  );
}
