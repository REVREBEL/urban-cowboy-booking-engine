"use client";

/**
 * COW-163 — Users & Access administration panel.
 *
 * Scoped directory over the D1 `users` / `user_locations` tables with an
 * access-change audit trail. The Worker is authoritative for every rule; this
 * panel only reflects server-computed manageability and surfaces the stable
 * machine error codes. Nothing here grants access.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, Check, History, Loader2, Plus, RefreshCw, ShieldCheck, UserPlus } from "lucide-react";
import { createAdminDashboardApi } from "../../lib/dashboard-api.ts";
import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card.tsx";

interface DirectoryLocation {
  id: string;
  name: string | null;
}

interface DirectoryUser {
  id: string;
  email: string;
  displayName: string | null;
  role: "viewer" | "editor" | "admin";
  status: "invited" | "active" | "suspended" | "archived";
  isGlobal: boolean;
  locations: DirectoryLocation[];
  lastSignInAt: string | null;
  createdAt: string;
  isSelf: boolean;
  manageable: boolean;
  blockedReason: string | null;
  envListed: { admin: boolean; portfolio: boolean; grants: string[] };
}

interface DirectoryResponse {
  scope: "portfolio" | "locations";
  caller: {
    email: string;
    canManageUsers: boolean;
    canGrantAdmin: boolean;
    directoryRole: "viewer" | "editor" | "admin" | null;
    authorizedLocations: string[] | null;
  };
  items: DirectoryUser[];
}

interface AuditEntry {
  id: string;
  action: string;
  actor: string | null;
  targetId: string | null;
  createdAt: string;
  metadata: Record<string, unknown>;
}

interface PropertyScopeResponse {
  portfolio: boolean;
  items: { id: string; name: string | null; slug?: string }[];
}

const ROLE_OPTIONS = ["viewer", "editor", "admin"] as const;
const SELECT_CLASS =
  "w-full rounded-md border border-input bg-background px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring";

function statusTone(status: DirectoryUser["status"]): string {
  switch (status) {
    case "active":
      return "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400";
    case "invited":
      return "bg-sky-500/10 text-sky-600 dark:text-sky-400";
    case "suspended":
      return "bg-amber-500/10 text-amber-600 dark:text-amber-400";
    default:
      return "bg-muted text-muted-foreground";
  }
}

function formatTimestamp(value: string | null): string {
  if (!value) return "never";
  const date = new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function describeAudit(entry: AuditEntry): string {
  const meta = entry.metadata ?? {};
  const before = (meta.before ?? {}) as Record<string, unknown>;
  const after = (meta.after ?? {}) as Record<string, unknown>;
  const compact = (v: unknown) => (Array.isArray(v) ? v.join(", ") || "none" : String(v ?? "—"));
  switch (entry.action) {
    case "user_invited":
      return `invited as ${compact(after.role)} · locations: ${compact(after.locations)}`;
    case "user_role_changed":
      return `role ${compact(before.role)} → ${compact(after.role)}`;
    case "user_status_changed":
      return `status ${compact(before.status)} → ${compact(after.status)}`;
    case "user_global_changed":
      return `portfolio scope ${before.isGlobal ? "granted" : "removed"}`;
    case "user_locations_changed":
      return `locations ${compact(before.locations)} → ${compact(after.locations)}`;
    case "user_self_registered":
      return "self-registered from a verified Access session";
    case "user_directory_activated":
      return "invited account bound on first sign-in";
    default:
      return entry.action;
  }
}

export function UsersAccessPanel({ canManage }: { canManage: boolean }) {
  const api = useMemo(() => createAdminDashboardApi(), []);
  const [tab, setTab] = useState<"team" | "audit">("team");
  const [directory, setDirectory] = useState<DirectoryResponse | null>(null);
  const [properties, setProperties] = useState<PropertyScopeResponse | null>(null);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [tierDenied, setTierDenied] = useState(false);

  // Invite dialog state
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState<(typeof ROLE_OPTIONS)[number]>("editor");
  const [inviteLocations, setInviteLocations] = useState<string[]>([]);
  const [inviteReason, setInviteReason] = useState("");

  // Per-user edit state
  const [draftRole, setDraftRole] = useState<Record<string, string>>({});
  const [locationsUser, setLocationsUser] = useState<DirectoryUser | null>(null);
  const [locationsDraft, setLocationsDraft] = useState<string[]>([]);
  const [locationsForeign, setLocationsForeign] = useState<DirectoryLocation[]>([]);
  const [changeReason, setChangeReason] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    setTierDenied(false);
    try {
      const [dir, scope, auditPage] = await Promise.all([
        api.get<DirectoryResponse>("/api/admin/users"),
        api.get<PropertyScopeResponse>("/api/admin/property-scope").catch(() => null),
        api.get<{ items: AuditEntry[] }>("/api/admin/users/audit", { limit: 100 }),
      ]);
      setDirectory(dir);
      setProperties(scope);
      setAudit(auditPage.items ?? []);
    } catch (err) {
      if ((err as { code?: string | null })?.code === "user_admin_requires_admin") {
        // Directory capability separation: editors are content admins only.
        setTierDenied(true);
      } else {
        setError(err instanceof Error ? err.message : "Failed to load the directory.");
      }
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const selectableLocations = useMemo(() => {
    if (!properties) return [];
    if (properties.portfolio) return properties.items;
    const allowed = new Set(directory?.caller.authorizedLocations ?? []);
    return properties.items.filter((item) => allowed.has(item.id));
  }, [properties, directory]);
  const scopeUnavailable = properties === null;

  const runMutation = useCallback(
    async (key: string, fn: () => Promise<unknown>, successMessage: string) => {
      setBusy(key);
      setError(null);
      setSuccess(null);
      try {
        await fn();
        setSuccess(successMessage);
        await loadAll();
        return true;
      } catch (err) {
        const code = (err as { code?: string | null })?.code;
        setError(code ? `${code}` : err instanceof Error ? err.message : "Request failed.");
        return false;
      } finally {
        setBusy(null);
      }
    },
    [loadAll],
  );

  const submitInvite = async () => {
    const ok = await runMutation(
      "invite",
      () =>
        api.post("/api/admin/users", {
          email: inviteEmail,
          displayName: inviteName || null,
          role: inviteRole,
          locationIds: inviteLocations,
          reason: inviteReason.trim(),
        }),
      `Invited ${inviteEmail}.`,
    );
    if (ok) {
      setInviteOpen(false);
      setInviteEmail("");
      setInviteName("");
      setInviteRole("editor");
      setInviteLocations([]);
      setInviteReason("");
    }
  };

  const saveRole = (user: DirectoryUser) => {
    const role = draftRole[user.id];
    if (!role || role === user.role) return;
    if (role === "admin" &&
        !window.confirm(`Grant the admin role to ${user.email}? Admins can manage other users' access.`)) {
      return;
    }
    // Demoting a portfolio admin below admin must also drop the global flag,
    // or the Worker rejects the impossible global-non-admin tier.
    const dropsGlobal = user.isGlobal && role !== "admin";
    const label = dropsGlobal
      ? `Demote ${user.email} from portfolio admin to ${role}? Portfolio (all-property) scope is removed in the same change.`
      : `Change ${user.email} from ${user.role} to ${role}?`;
    if (!window.confirm(label)) return;
    const body: Record<string, unknown> = {
      role,
      reason: changeReason || `role set to ${role} from the Users & Access panel`,
    };
    if (dropsGlobal) body.isGlobal = false;
    void runMutation(
      `role-${user.id}`,
      () => api.patch(`/api/admin/users/${user.id}`, body),
      `Role updated for ${user.email}.`,
    ).then((ok) => {
      if (ok) {
        setDraftRole((prev) => {
          const next = { ...prev };
          delete next[user.id];
          return next;
        });
        setChangeReason("");
      }
    });
  };

  const changeStatus = (user: DirectoryUser, status: string, label: string) => {
    if (!window.confirm(`${label} ${user.email}?`)) return;
    // A dedicated reason per action: never inherit the role draft's reason,
    // which was typed for a different change.
    const reason = window.prompt(`${label} ${user.email} — audit reason (required):`, "");
    if (reason === null) return;
    if (!reason.trim()) {
      setError("An audit reason is required for access changes.");
      return;
    }
    void runMutation(
      `status-${user.id}`,
      () => api.patch(`/api/admin/users/${user.id}`, { status, reason: reason.trim() }),
      `${label} ${user.email}.`,
    );
  };

  const openLocations = (user: DirectoryUser) => {
    const allowed = new Set(selectableLocations.map((loc) => loc.id));
    setLocationsDraft(user.locations.map((loc) => loc.id).filter((id) => allowed.has(id)));
    setLocationsForeign(user.locations.filter((loc) => !allowed.has(loc.id)));
    setLocationsUser(user);
    setChangeReason("");
  };

  const saveLocations = () => {
    if (!locationsUser) return;
    if (scopeUnavailable) {
      setError("Location scope is unavailable; refresh before editing location grants.");
      return;
    }
    const portfolio = directory?.caller.authorizedLocations === null;
    const authorized = new Set(directory?.caller.authorizedLocations ?? []);
    // Preserve every foreign grant the dialog promises to keep: portfolio
    // callers can send all of them; scoped callers can only send the ones
    // inside their live scope (the Worker preserves out-of-scope grants).
    const foreignPayloadIds = locationsForeign
      .filter((loc) => portfolio || authorized.has(loc.id))
      .map((loc) => loc.id);
    const payloadIds = Array.from(new Set([...locationsDraft, ...foreignPayloadIds]));
    const keptIds = locationsForeign.map((loc) => loc.id);
    const resultingIds = Array.from(new Set([...locationsDraft, ...keptIds]));
    const previous = locationsUser.locations.map((l) => l.id).sort().join(",");
    const next = resultingIds.sort().join(",");
    if (!window.confirm(`Replace location access for ${locationsUser.email}${next ? ` with: ${next}` : " with no locations (access is removed)"}?`)) return;
    void runMutation(
      `locations-${locationsUser.id}`,
      () =>
        api.put(`/api/admin/users/${locationsUser.id}/locations`, {
          locationIds: payloadIds,
          reason: changeReason || `location grants edited from the Users & Access panel`,
        }),
      `Location access updated for ${locationsUser.email}.`,
    ).then((ok) => {
      if (ok && previous === next) setSuccess("No effective change; grants re-confirmed.");
      if (ok) setLocationsUser(null);
    });
  };

  const blockedReasonLabel: Record<string, string> = {
    self: "You cannot change your own access.",
    target_portfolio: "Only portfolio admins can manage this user.",
    target_admin: "Only portfolio admins can manage admins.",
    outside_scope: "This user is outside your location scope.",
    target_immutable: "Archived users are managed by portfolio admins.",
    multi_property: "This user spans properties outside your scope; portfolio authority is required.",
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
            <ShieldCheck className="h-5 w-5 text-primary" aria-hidden="true" />
            Users &amp; Access
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Scoped directory, role tiers and location grants. Every access change is authorized by the
            Worker and recorded with before/after evidence.
          </p>
        </div>
        {canManage && (
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void loadAll()} disabled={loading}>
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </Button>
            <Button size="sm" onClick={() => setInviteOpen(true)}>
              <UserPlus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Invite user
            </Button>
          </div>
        )}
      </div>

      {tierDenied ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            Your directory tier has content administration, not user
            administration. Users &amp; Access is managed by property and
            portfolio admins.
          </CardContent>
        </Card>
      ) : (
        <>
      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div role="status" className="flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/5 p-3 text-sm text-emerald-700 dark:text-emerald-400">
          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{success}</span>
        </div>
      )}

      <Tabs value={tab} onValueChange={(value) => setTab(value as "team" | "audit")}>
        <TabsList className="grid w-full max-w-xs grid-cols-2">
          <TabsTrigger value="team">Team</TabsTrigger>
          <TabsTrigger value="audit">Access audit</TabsTrigger>
        </TabsList>

        <TabsContent value="team" className="mt-4 space-y-3">
          {loading ? (
            <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading directory…
            </div>
          ) : !directory ? null : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">
                  {directory.scope === "portfolio" ? "Portfolio directory" : "Location-scoped directory"}
                </span>
                <span>{directory.items.length} account(s)</span>
                {!directory.caller.canGrantAdmin && (
                  <span>Role grants above “editor” require a portfolio admin.</span>
                )}
              </div>
              {directory.items.length === 0 && (
                <Card>
                  <CardContent className="py-8 text-center text-sm text-muted-foreground">
                    No directory accounts yet. Invite editors and viewers, or let team members
                    self-register on their first verified sign-in.
                  </CardContent>
                </Card>
              )}
              {directory.items.map((user) => (
                <Card key={user.id}>
                  <CardContent className="flex flex-col gap-3 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {user.displayName || user.email}
                          {user.isSelf && (
                            <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">you</span>
                          )}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className={`rounded-full px-2 py-0.5 font-medium ${statusTone(user.status)}`}>
                          {user.status}
                        </span>
                        <span className="rounded-full border border-border px-2 py-0.5 font-medium uppercase tracking-wider text-muted-foreground">
                          {user.isGlobal ? "portfolio" : user.role}
                        </span>
                        {(user.envListed.admin || user.envListed.portfolio || user.envListed.grants.length > 0) && (
                          <span
                            className="rounded-full border border-amber-500/40 px-2 py-0.5 font-medium text-amber-600 dark:text-amber-400"
                            title="This email also appears in the server-side Access env allowlists (bootstrap). The directory row is authoritative while it exists; removing the row alone never grants access, and env grants apply only before first registration."
                          >
                            env allowlist
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {user.locations.length === 0 ? (
                        <span className="text-[11px] text-muted-foreground">No location grants</span>
                      ) : (
                        user.locations.map((loc) => (
                          <span key={loc.id} className="rounded-md bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                            {loc.name || loc.id}
                          </span>
                        ))
                      )}
                    </div>

                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <p className="text-[11px] text-muted-foreground">
                        Last sign-in: {formatTimestamp(user.lastSignInAt)} · invited/added {formatTimestamp(user.createdAt)}
                      </p>
                      {!canManage ? null : user.blockedReason ? (
                        <p className="text-[11px] text-muted-foreground italic" title={blockedReasonLabel[user.blockedReason] ?? ""}>
                          {blockedReasonLabel[user.blockedReason] ?? "Managed by a portfolio admin."}
                        </p>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="w-32">
                            <label className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground" htmlFor={`role-${user.id}`}>
                              Role
                            </label>
                            <select
                              id={`role-${user.id}`}
                              className={SELECT_CLASS}
                              value={draftRole[user.id] ?? user.role}
                              disabled={busy === `role-${user.id}`}
                              onChange={(event) => setDraftRole((prev) => ({ ...prev, [user.id]: event.target.value }))}
                            >
                              {ROLE_OPTIONS.map((role) => (
                                <option key={role} value={role} disabled={role === "admin" && !directory.caller.canGrantAdmin}>
                                  {role}
                                </option>
                              ))}
                            </select>
                          </div>
                          {(draftRole[user.id] ?? user.role) !== user.role && (
                            <input
                              className="h-8 w-44 rounded-md border border-input bg-background px-2 text-xs"
                              placeholder="Reason (audited)"
                              value={changeReason}
                              onChange={(event) => setChangeReason(event.target.value)}
                              aria-label={`Reason for access change on ${user.email}`}
                            />
                          )}
                          {(draftRole[user.id] ?? user.role) !== user.role && (
                            <Button size="sm" onClick={() => saveRole(user)} disabled={busy !== null}>
                              Save role
                            </Button>
                          )}
                          {!user.isGlobal && (
                            <Button variant="outline" size="sm" onClick={() => openLocations(user)} disabled={busy !== null}>
                              Locations
                            </Button>
                          )}
                          {user.status === "active" && (
                            <Button variant="outline" size="sm" onClick={() => changeStatus(user, "suspended", "Suspend")} disabled={busy !== null}>
                              Suspend
                            </Button>
                          )}
                          {user.status === "suspended" && (
                            <Button variant="outline" size="sm" onClick={() => changeStatus(user, "active", "Reinstate")} disabled={busy !== null}>
                              Reinstate
                            </Button>
                          )}
                          {(user.status === "invited" || user.status === "active" || user.status === "suspended") && (
                            <Button variant="outline" size="sm" onClick={() => changeStatus(user, "archived", "Archive")} disabled={busy !== null}>
                              Archive
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </>
          )}
        </TabsContent>

        <TabsContent value="audit" className="mt-4 space-y-3">
          {loading ? (
            <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading audit trail…
            </div>
          ) : audit.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center text-sm text-muted-foreground">
                No access changes recorded yet.
              </CardContent>
            </Card>
          ) : (
            audit.map((entry) => {
              const target = directory?.items.find((item) => item.id === entry.targetId);
              return (
                <div key={entry.id} className="flex items-start gap-3 rounded-xl border border-border bg-card p-4">
                  <History className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] text-foreground">{entry.action}</span>
                      <span className="text-xs text-muted-foreground">
                        {target ? target.email : entry.targetId ? `user ${entry.targetId}` : "directory"}
                      </span>
                      <span className="ml-auto text-[11px] text-muted-foreground">{formatTimestamp(entry.createdAt)}</span>
                    </div>
                    <p className="mt-1 text-sm text-foreground">{describeAudit(entry)}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      by {entry.actor ?? "system"}
                      {typeof entry.metadata.reason === "string" && entry.metadata.reason ? ` · ${entry.metadata.reason}` : ""}
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </TabsContent>
      </Tabs>
        </>
      )}

      {/* Invite dialog */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus className="h-4 w-4" aria-hidden="true" /> Invite a team member
            </DialogTitle>
            <DialogDescription>
              Creates a scoped directory account. The invitee binds it on first Cloudflare Access
              sign-in; the Access allowlist itself is managed in the Cloudflare dashboard.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <label htmlFor="invite-email" className="text-xs font-medium text-foreground">Work email</label>
              <input
                id="invite-email"
                type="email"
                className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={inviteEmail}
                onChange={(event) => setInviteEmail(event.target.value)}
                placeholder="manager@urbancowboy.com"
              />
            </div>
            <div>
              <label htmlFor="invite-name" className="text-xs font-medium text-foreground">Display name (optional)</label>
              <input
                id="invite-name"
                className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={inviteName}
                onChange={(event) => setInviteName(event.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="invite-role" className="text-xs font-medium text-foreground">Role</label>
                <select
                  id="invite-role"
                  className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={inviteRole}
                  onChange={(event) => setInviteRole(event.target.value as (typeof ROLE_OPTIONS)[number])}
                >
                  {ROLE_OPTIONS.map((role) => (
                    <option key={role} value={role} disabled={role === "admin" && !directory?.caller.canGrantAdmin}>
                      {role}
                      {role === "admin" && !directory?.caller.canGrantAdmin ? " (portfolio admins only)" : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <span className="text-xs font-medium text-foreground">Reason (audited)</span>
                <input
                  className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={inviteReason}
                  onChange={(event) => setInviteReason(event.target.value)}
                  placeholder="Onboarding new outlets manager"
                />
              </div>
            </div>
            <div>
              <span className="text-xs font-medium text-foreground">Locations</span>
              <div className="mt-1 grid gap-1.5 rounded-md border border-border p-3 sm:grid-cols-2">
                {selectableLocations.length === 0 && (
                  <p className="text-xs text-muted-foreground">No selectable locations.</p>
                )}
                {selectableLocations.map((loc) => (
                  <label key={loc.id} className="flex items-center gap-2 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={inviteLocations.includes(loc.id)}
                      onChange={(event) =>
                        setInviteLocations((prev) =>
                          event.target.checked ? [...prev, loc.id] : prev.filter((id) => id !== loc.id),
                        )
                      }
                    />
                    {loc.name || loc.id}
                  </label>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => void submitInvite()}
              disabled={busy === "invite" || !inviteEmail.trim() || !inviteReason.trim()}
            >
              {busy === "invite" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
              Send invite
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Locations editor dialog */}
      <Dialog open={locationsUser !== null} onOpenChange={(open) => !open && setLocationsUser(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Location access — {locationsUser?.email}</DialogTitle>
            <DialogDescription>
              Replaces this account's selectable location grants. Grants
              outside your selectable scope are kept unchanged; removing every
              in-scope grant strips your side of their access. The change is
              audited with before/after values.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            {scopeUnavailable && (
              <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                Location scope could not be loaded. Refresh before editing
                location grants.
              </p>
            )}
            <div className="grid gap-1.5 rounded-md border border-border p-3 sm:grid-cols-2">
              {selectableLocations.length === 0 && (
                <p className="text-xs text-muted-foreground">No selectable locations.</p>
              )}
              {selectableLocations.map((loc) => (
                <label key={loc.id} className="flex items-center gap-2 text-xs text-foreground">
                  <input
                    type="checkbox"
                    checked={locationsDraft.includes(loc.id)}
                    onChange={(event) =>
                      setLocationsDraft((prev) =>
                        event.target.checked ? [...prev, loc.id] : prev.filter((id) => id !== loc.id),
                      )
                    }
                  />
                  {loc.name || loc.id}
                </label>
              ))}
            </div>
            {locationsForeign.length > 0 && (
              <p className="text-[11px] text-muted-foreground">
                Kept unchanged (outside your selectable scope):{" "}
                {locationsForeign.map((loc) => loc.name || loc.id).join(", ")}
              </p>
            )}
            <div>
              <label htmlFor="loc-reason" className="text-xs font-medium text-foreground">Reason (audited)</label>
              <input
                id="loc-reason"
                className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={changeReason}
                onChange={(event) => setChangeReason(event.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setLocationsUser(null)}>
              Cancel
            </Button>
            <Button size="sm" onClick={saveLocations} disabled={busy !== null || scopeUnavailable}>
              {busy === `locations-${locationsUser?.id}` ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
              Replace grants
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
