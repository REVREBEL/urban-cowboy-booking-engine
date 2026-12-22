"use client";

import React from "react";
import { Button } from "../../ui/button.tsx";
import { Input } from "../../ui/input.tsx";
import { Textarea } from "../../ui/textarea.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../ui/card.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../ui/tabs.tsx";
import { ThemePreview } from "./ThemePreview.tsx";
import * as themeApi from "../../../lib/theme-api-client.ts";
import type { ThemeRevision } from "../../../lib/theme-api-client.ts";
import {
  DARK_TOKEN_GROUPS,
  DIMENSION_FIELDS,
  LIGHT_TOKEN_GROUPS,
  TYPOGRAPHY_TOKENS,
  clonePayload,
  downloadTextFile,
  exportThemeCss,
  exportThemeJson,
  parseThemeCss,
  parseThemeJson,
  tokenLabel,
  type ThemePermission,
  type TokenGroup,
} from "../../../lib/theme-editor.ts";
import { validateThemePayload, type ThemeDetail, type ThemePayload, type ThemeSummary } from "../../../../src/shared/theme-api.ts";
import { PendingLoadTracker, ThemeSelectionCoordinator } from "../../../lib/theme-editor-coordinator.ts";

export interface CustomThemesPanelProps {
  readonly permission: ThemePermission;
}

function workingPayload(detail: ThemeDetail): ThemePayload {
  if (
    detail.draftVersion && detail.draftLight && detail.draftDark && detail.draftDimensions
  ) {
    return {
      light: detail.draftLight,
      dark: detail.draftDark,
      dimensions: detail.draftDimensions,
    };
  }
  return {
    light: detail.light ?? {},
    dark: detail.dark ?? {},
    dimensions: detail.dimensions ?? {},
  };
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function StatusBadge({ label, tone }: { label: string; tone: "published" | "draft" | "neutral" }) {
  const classes = tone === "published"
    ? "border-emerald-600/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
    : tone === "draft"
      ? "border-amber-600/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
      : "border-border bg-muted text-muted-foreground";
  return <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${classes}`}>{label}</span>;
}

export function CustomThemesPanel({ permission }: CustomThemesPanelProps) {
  const canManage = permission === "manage";
  const [themes, setThemes] = React.useState<ThemeSummary[]>([]);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<ThemeDetail | null>(null);
  const [payload, setPayload] = React.useState<ThemePayload | null>(null);
  const [baseline, setBaseline] = React.useState<string>("");
  const [note, setNote] = React.useState("");
  const [revisions, setRevisions] = React.useState<ThemeRevision[]>([]);
  const [mode, setMode] = React.useState<"light" | "dark">("light");
  const [format, setFormat] = React.useState<"css" | "json">("css");
  const [importText, setImportText] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [loadingDetail, setLoadingDetail] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const coordinatorRef = React.useRef<ThemeSelectionCoordinator | null>(null);
  if (!coordinatorRef.current) coordinatorRef.current = new ThemeSelectionCoordinator();
  const coordinator = coordinatorRef.current;
  const loadsRef = React.useRef<PendingLoadTracker | null>(null);
  if (!loadsRef.current) loadsRef.current = new PendingLoadTracker(setLoadingDetail);
  const selectedIdRef = React.useRef<string | null>(null);

  const selectTheme = React.useCallback((id: string | null) => {
    coordinator.select(id);
    if (selectedIdRef.current === id) return;
    selectedIdRef.current = id;
    setSelectedId(id);
    // Never leave the previous theme's detail or payload editable against a new ID.
    setDetail(null);
    setPayload(null);
    setBaseline("");
    setRevisions([]);
    setNote("");
    setError(null);
    setMessage(null);
  }, [coordinator]);

  const loadDetail = React.useCallback(async (id: string, isCurrent: () => boolean) => {
    const loads = loadsRef.current!;
    loads.begin();
    try {
      const loaded = await themeApi.getTheme(id);
      const revisions = await themeApi.listThemeRevisions(id);
      if (!isCurrent()) return;
      if (loaded.id !== id) throw new Error(`Theme response mismatch: expected ${id}, received ${loaded.id}.`);
      const working = workingPayload(loaded);
      setDetail(loaded);
      setPayload(working);
      setBaseline(JSON.stringify(working));
      setNote("");
      setRevisions(revisions);
    } finally {
      // Every acquired lock is released, even when this load was superseded.
      loads.end();
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    themeApi.listThemes()
      .then((list) => {
        if (!active) return;
        setThemes(list);
        const current = coordinator.currentId;
        selectTheme(current && list.some((theme) => theme.id === current)
          ? current
          : (list[0]?.id ?? null));
      })
      .catch((err: unknown) => { if (active) setError(describeError(err)); });
    return () => { active = false; };
  }, [coordinator, selectTheme]);

  React.useEffect(() => {
    if (!selectedId) return;
    let active = true;
    setError(null);
    const isCurrent = coordinator.beginDetail(selectedId);
    loadDetail(selectedId, () => active && isCurrent()).catch((err: unknown) => {
      if (active && isCurrent()) setError(describeError(err));
    });
    return () => { active = false; };
  }, [selectedId, loadDetail, coordinator]);

  const retryDetail = React.useCallback(() => {
    const id = selectedIdRef.current;
    if (!id) return;
    setError(null);
    const isCurrent = coordinator.beginDetail(id);
    loadDetail(id, isCurrent).catch((err: unknown) => {
      if (isCurrent()) setError(describeError(err));
    });
  }, [coordinator, loadDetail]);

  const refresh = React.useCallback(async (actionId: string | null) => {
    if (!actionId) return;
    await coordinator.refresh(
      actionId,
      async () => { setThemes(await themeApi.listThemes()); },
      (isCurrent) => loadDetail(actionId, isCurrent),
    );
  }, [coordinator, loadDetail]);

  const run = React.useCallback(async (label: string, action: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    setMessage(null);
    try {
      await action();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(null);
    }
  }, []);

  const dirty = payload !== null && JSON.stringify(payload) !== baseline;
  const locked = busy !== null || loadingDetail;
  const detailMatches = detail !== null && payload !== null && detail.id === selectedId;
  const canEdit = canManage && !locked && detailMatches;
  const canPublish = canEdit && !dirty && detail?.draftVersion != null;

  const updateToken = (scope: "light" | "dark", token: string, value: string) => {
    setPayload((current) => current ? {
      ...current,
      [scope]: { ...current[scope], [token]: value },
    } : current);
  };

  const updateDimension = (key: string, value: string) => {
    setPayload((current) => current ? {
      ...current,
      dimensions: { ...current.dimensions, [key]: value },
    } : current);
  };

  const updateTypography = (token: string, value: string) => {
    setPayload((current) => {
      if (!current) return current;
      const next = clonePayload(current);
      next.light[token] = value;
      if (token in next.dark) next.dark[token] = value;
      return next;
    });
  };

  const saveDraft = () => {
    if (!canEdit || !payload || !selectedId) return;
    try {
      validateThemePayload(payload);
    } catch (err) {
      setError(describeError(err));
      return;
    }
    void run("save", async () => {
      const result = await themeApi.saveThemeDraft(selectedId, payload, note);
      await refresh(selectedId);
      setMessage(`Draft revision ${result.version} saved. Publish when ready.`);
    });
  };

  const discardDraft = () => {
    if (!canEdit || !selectedId) return;
    void run("discard", async () => {
      await themeApi.discardThemeDraft(selectedId);
      await refresh(selectedId);
      setMessage("Draft discarded. The published theme is unchanged.");
    });
  };

  const publish = () => {
    if (!canPublish || !selectedId || !detail || detail.id !== selectedId) return;
    void run("publish", async () => {
      await themeApi.publishTheme(selectedId);
      await refresh(selectedId);
      setMessage("Theme published. The public stylesheet cache was invalidated.");
    });
  };

  const revalidate = () => {
    if (!canEdit || !selectedId) return;
    void run("revalidate", async () => {
      await themeApi.revalidateThemeCss(selectedId);
      setMessage("Public CSS revalidation confirmed.");
    });
  };

  const restore = (version: number) => {
    if (!canEdit || !selectedId) return;
    void run(`restore-${version}`, async () => {
      const result = await themeApi.restoreThemeRevision(selectedId, version, note || `Restore version ${version}`);
      await refresh(selectedId);
      setMessage(`Restored revision ${version} as published revision ${result.version}.`);
    });
  };

  const applyImport = () => {
    if (!canEdit || !payload) return;
    setError(null);
    setMessage(null);
    try {
      const imported = format === "css"
        ? parseThemeCss(importText, payload)
        : parseThemeJson(importText, payload);
      setPayload(imported);
      setImportText("");
      setMessage(`${format.toUpperCase()} imported into the editor. Save Draft to persist it.`);
    } catch (err) {
      setError(`Import failed: ${describeError(err)}`);
    }
  };

  const renderTokenGroup = (group: TokenGroup, scope: "light" | "dark") => {
    const values = scope === "light" ? payload?.light : payload?.dark;
    return (
      <fieldset key={group.label} disabled={!canManage || locked} className="space-y-2 rounded-md border border-border p-3">
        <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group.label}</legend>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {group.tokens.map((token) => (
            <label key={token} className="flex flex-col gap-1 text-xs">
              <span className="font-medium">{tokenLabel(token)}</span>
              <Input
                value={values?.[token] ?? ""}
                onChange={(event) => updateToken(scope, token, event.target.value)}
                aria-label={token}
                spellCheck={false}
                className="font-mono text-xs"
              />
            </label>
          ))}
        </div>
      </fieldset>
    );
  };

  if (permission === "none") {
    return (
      <div role="alert" className="rounded-md border border-border p-4">
        <h2 className="text-lg font-semibold">Platform themes are restricted</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Only REVREBEL system administrators and support staff can view this section. No theme data was loaded.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {message && <p role="status" className="rounded-md border border-emerald-600/40 bg-emerald-500/10 p-3 text-sm text-emerald-800 dark:text-emerald-200">{message}</p>}
      {error && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}

      <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Themes</CardTitle>
            <CardDescription>Default and tenant themes managed by the booking Worker.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {themes.length === 0 && <p className="text-sm text-muted-foreground">No themes available.</p>}
            {themes.map((theme) => (
              <button
                key={theme.id}
                type="button"
                onClick={() => {
                  if (theme.id === selectedId && !locked && !detailMatches) retryDetail();
                  else selectTheme(theme.id);
                }}
                disabled={locked}
                aria-current={theme.id === selectedId ? "true" : undefined}
                className={`w-full rounded-md border p-3 text-left text-sm transition-colors ${theme.id === selectedId ? "border-primary bg-primary/5" : "border-border hover:bg-muted"}`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-medium">{theme.name}</span>
                  {theme.draftVersion ? <StatusBadge label={`Draft v${theme.draftVersion}`} tone="draft" /> : null}
                </span>
                <span className="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>{theme.tenantId ? `Tenant: ${theme.tenantId}` : "Platform default"}</span>
                  {theme.publishedVersion ? <StatusBadge label={`Published v${theme.publishedVersion}`} tone="published" /> : <StatusBadge label="Unpublished" tone="neutral" />}
                </span>
              </button>
            ))}
          </CardContent>
        </Card>

        {!detailMatches ? (
          <Card>
            <CardContent className="flex flex-col items-start gap-2 p-6 text-sm text-muted-foreground">
              <span>
                {loadingDetail ? "Loading selected theme…"
                  : error && selectedId ? "The selected theme could not be loaded."
                    : "Select a theme to edit its tokens and publication state."}
              </span>
              {!locked && error && selectedId && (
                <Button type="button" size="sm" variant="outline" onClick={retryDetail}>Retry loading theme</Button>
              )}
            </CardContent>
          </Card>
        ) : (
          <div className="flex min-w-0 flex-col gap-4">
            <Card>
              <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <CardTitle>{detail.name}</CardTitle>
                  <CardDescription>
                    {detail.tenantId ? `Tenant ${detail.tenantId}` : "Platform default"} · key {detail.themeKey} · published v{detail.publishedVersion ?? "—"}
                    {detail.draftVersion ? ` · draft v${detail.draftVersion}` : ""}
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {dirty && <StatusBadge label="Unsaved changes" tone="draft" />}
                  {!canManage && <StatusBadge label="Read-only" tone="neutral" />}
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" size="sm" onClick={saveDraft} disabled={!canManage || locked || !dirty}>Save Draft</Button>
                  <Button type="button" size="sm" variant="outline" onClick={discardDraft} disabled={!canManage || locked || !detail.draftVersion}>Discard Draft</Button>
                  <Button type="button" size="sm" onClick={publish} disabled={!canPublish}>Publish</Button>
                  {busy && <span className="text-xs text-muted-foreground">Working: {busy}…</span>}
                </div>
                {dirty && <p className="text-xs text-amber-700 dark:text-amber-300">Save Draft before publishing — unsaved edits are not published.</p>}
                <div className="flex flex-col gap-2 border-t border-border pt-3">
                  <label className="flex flex-col gap-1 text-xs" htmlFor="theme-revision-note">
                    <span className="font-medium">Revision note</span>
                    <Input id="theme-revision-note" value={note} onChange={(event) => setNote(event.target.value)} disabled={!canManage || locked} placeholder="Describe this change" />
                  </label>
                  <p className="text-xs text-muted-foreground">
                    Drafts and publications are written atomically by the Worker and recorded in the immutable revision history.
                  </p>
                </div>
              </CardContent>
            </Card>

            <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
              <Card className="min-w-0">
                <CardContent className="p-4">
                  <Tabs defaultValue="light">
                    <TabsList className="flex-wrap">
                      <TabsTrigger value="light">Light</TabsTrigger>
                      <TabsTrigger value="dark">Dark</TabsTrigger>
                      <TabsTrigger value="typography">Typography</TabsTrigger>
                      <TabsTrigger value="dimensions">Dimensions</TabsTrigger>
                      <TabsTrigger value="import">Import / Export</TabsTrigger>
                      <TabsTrigger value="history">History</TabsTrigger>
                    </TabsList>

                    <TabsContent value="light" className="space-y-3">
                      {LIGHT_TOKEN_GROUPS.map((group) => renderTokenGroup(group, "light"))}
                    </TabsContent>
                    <TabsContent value="dark" className="space-y-3">
                      {DARK_TOKEN_GROUPS.map((group) => renderTokenGroup(group, "dark"))}
                    </TabsContent>
                    <TabsContent value="typography">
                      <fieldset disabled={!canManage || locked} className="space-y-2 rounded-md border border-border p-3">
                        <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Shared font stacks</legend>
                        <p className="text-xs text-muted-foreground">These values are written to both light and dark token maps.</p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {TYPOGRAPHY_TOKENS.map((token) => (
                            <label key={token} className="flex flex-col gap-1 text-xs">
                              <span className="font-medium">{tokenLabel(token)}</span>
                              <Input value={payload.light[token] ?? ""} onChange={(event) => updateTypography(token, event.target.value)} aria-label={token} spellCheck={false} className="font-mono text-xs" />
                            </label>
                          ))}
                          <label className="flex flex-col gap-1 text-xs">
                            <span className="font-medium">tracking normal (light)</span>
                            <Input value={payload.light["--tracking-normal"] ?? ""} onChange={(event) => updateToken("light", "--tracking-normal", event.target.value)} aria-label="--tracking-normal" spellCheck={false} className="font-mono text-xs" />
                          </label>
                        </div>
                      </fieldset>
                    </TabsContent>
                    <TabsContent value="dimensions">
                      <fieldset disabled={!canManage || locked} className="space-y-2 rounded-md border border-border p-3">
                        <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Application dimensions</legend>
                        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                          {DIMENSION_FIELDS.map((field) => (
                            <label key={field.key} className="flex flex-col gap-1 text-xs">
                              <span className="font-medium">{field.label}</span>
                              <Input
                                value={payload.dimensions[field.key] ?? ""}
                                onChange={(event) => updateDimension(field.key, event.target.value)}
                                aria-label={field.key}
                                placeholder={field.hint}
                                spellCheck={false}
                                className="font-mono text-xs"
                              />
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    </TabsContent>
                    <TabsContent value="import" className="space-y-3">
                      <div className="flex flex-col gap-2 rounded-md border border-border p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Import</span>
                          <Button type="button" size="sm" variant={format === "css" ? "default" : "outline"} onClick={() => setFormat("css")}>CSS</Button>
                          <Button type="button" size="sm" variant={format === "json" ? "default" : "outline"} onClick={() => setFormat("json")}>JSON</Button>
                        </div>
                        <Textarea
                          value={importText}
                          onChange={(event) => setImportText(event.target.value)}
                          disabled={!canManage || locked}
                          rows={8}
                          aria-label={`Theme ${format} import`}
                          placeholder={format === "css" ? ":root { --background: ... } .dark { ... }" : '{"light": {}, "dark": {}, "dimensions": {}}'}
                          className="font-mono text-xs"
                        />
                        <div className="flex flex-wrap gap-2">
                          <Button type="button" size="sm" onClick={applyImport} disabled={!canManage || locked || !importText.trim()}>Import into editor</Button>
                          <Button type="button" size="sm" variant="outline" onClick={() => {
                            if (!detailMatches || detail.id !== selectedId) return;
                            downloadTextFile(`theme-${selectedId}.css`, exportThemeCss(payload, selectedId ?? "theme", detail.publishedVersion ?? 0), "text/css");
                          }}>Export CSS</Button>
                          <Button type="button" size="sm" variant="outline" onClick={() => {
                            if (!detailMatches || detail.id !== selectedId) return;
                            downloadTextFile(`theme-${selectedId}.json`, exportThemeJson(payload), "application/json");
                          }}>Export JSON</Button>
                        </div>
                        <p className="text-xs text-muted-foreground">Imports only change local editor state. Keys missing from an import keep their current value.</p>
                      </div>
                    </TabsContent>
                    <TabsContent value="history" className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs text-muted-foreground">Immutable revisions, newest first. Restoring appends a new published revision.</p>
                        {error?.includes("cache") && <Button type="button" size="sm" variant="outline" onClick={revalidate} disabled={!canEdit}>Retry CSS revalidation</Button>}
                      </div>
                      <ul className="divide-y divide-border rounded-md border border-border">
                        {revisions.map((revision) => (
                          <li key={revision.version} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                            <div className="min-w-0">
                              <p className="flex flex-wrap items-center gap-2 font-medium">
                                Revision {revision.version}
                                {revision.version === detail.publishedVersion && <StatusBadge label="Published" tone="published" />}
                                {revision.version === detail.draftVersion && <StatusBadge label="Draft" tone="draft" />}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {revision.actor} · {revision.createdAt.replace("T", " ").slice(0, 19)} UTC
                              </p>
                              {revision.note && <p className="truncate text-xs">{revision.note}</p>}
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => restore(revision.version)}
                              disabled={!canEdit || revision.version === detail.publishedVersion}
                            >
                              Restore
                            </Button>
                          </li>
                        ))}
                      </ul>
                    </TabsContent>
                  </Tabs>
                </CardContent>
              </Card>

              <Card className="h-fit">
                <CardContent className="p-4">
                  <ThemePreview payload={payload} name={detail.name} mode={mode} onModeChange={setMode} permission={permission} />
                </CardContent>
              </Card>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
