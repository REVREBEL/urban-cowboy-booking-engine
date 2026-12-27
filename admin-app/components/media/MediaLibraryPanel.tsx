"use client";

import { SmartImage } from "@/components/global";
import React, { useCallback, useEffect, useRef, useState } from "react";
import type { DashboardApi } from "../../../src/dashboard/api.ts";
import { useDashboardResource } from "../../../src/dashboard/useDashboardResource.ts";
import { EmptyPanel, ErrorPanel, LoadingPanel } from "../../../src/dashboard/states.tsx";
import { useAdminProperty } from "../../lib/property-context.tsx";
import { TableDefinitionHeader } from "../ui/schema-help.tsx";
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
import {
  Search,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Layers,
  History,
  MapPin,
  CheckCircle2,
  AlertCircle,
  Clock,
  ShieldCheck,
  FileCode,
  ArrowUpRight,
  Archive,
  Upload,
} from "lucide-react";
import { Input } from "../ui/input.tsx";
import { NativeSelect } from "../ui/native-select.tsx";
import { MediaUploadForm } from "./media-upload-form.tsx";


function isHttpSourceUrl(value: string): boolean {
  try {
    const protocol = new URL(value).protocol;
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

interface MediaAssetSummary {
  id: string;
  mediaId: string;
  filename: string | null;
  originalFilename: string | null;
  sourceAssetId: string | null;
  sourceUrl: string | null;
  width: number | null;
  height: number | null;
  altText: string | null;
  description: string | null;
  caption: string | null;
  tags: string[];
  attribution: string | null;
  status: "active" | "retired";
  currentVersionId: string | null;
  version: number;
  locationId: string | null;
  kind: "image" | "video" | "document";
  cloudinaryPublicId: string | null;
  cloudinaryVersion: string | null;
  sha256: string | null;
  byteSize: number | null;
  mimeType: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  placementsCount: number;
}

interface MediaAssetDetailResponse {
  item: MediaAssetSummary;
  versions: Array<{
    id: string;
    version: number;
    sourceAssetId: string | null;
    sourceUrl: string | null;
    width: number | null;
    height: number | null;
    cloudinaryPublicId: string | null;
    cloudinaryVersion: string | null;
    sha256: string | null;
    byteSize: number | null;
    mimeType: string | null;
    createdAt: string;
  }>;
  aliases: Array<{
    id: string;
    aliasType: string;
    aliasValue: string;
    createdAt: string;
  }>;
  placements: Array<{
    id: string;
    targetTable: string;
    targetId: string;
    placementType: string;
    altTextOverride: string | null;
    captionOverride: string | null;
    descriptionOverride: string | null;
    displayOrder: number;
    excluded: boolean;
    createdAt: string;
    updatedAt: string;
  }>;
  revisions: Array<{
    id: string;
    action: string;
    fromVersionId: string | null;
    toVersionId: string | null;
    targetTable: string | null;
    targetId: string | null;
    actor: string | null;
    note: string | null;
    metadataJson: string | null;
    createdAt: string;
  }>;
}

export function MediaLibraryPanel({ api }: { api: DashboardApi }) {
  const { currentPropertyId } = useAdminProperty();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedKind, setSelectedKind] = useState("all");
  const [selectedStatus, setSelectedStatus] = useState("active");
  const [additionalItems, setAdditionalItems] = useState<MediaAssetSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const catalogRequestId = useRef(0);

  const buildMediaParams = useCallback((): Record<string, string | number | undefined> => {
    const params: Record<string, string | number | undefined> = { limit: 50 };
    if (currentPropertyId && currentPropertyId !== "all") params.location = currentPropertyId;
    if (selectedKind !== "all") params.kind = selectedKind;
    if (selectedStatus !== "all") params.status = selectedStatus;
    if (searchQuery.trim()) params.q = searchQuery.trim();
    return params;
  }, [currentPropertyId, selectedKind, selectedStatus, searchQuery]);

  const loadMedia = useCallback(async () => {
    const requestId = ++catalogRequestId.current;
    setAdditionalItems([]);
    setNextCursor(null);
    setHasMore(false);
    setLoadingMore(false);
    setLoadMoreError(null);
    const page = await api.getAdminMediaPage<MediaAssetSummary>(buildMediaParams());
    if (requestId === catalogRequestId.current) {
      setNextCursor(page.nextCursor);
      setHasMore(page.hasMore);
    }
    return page.items;
  }, [api, buildMediaParams]);

  const { data, loading, error, reload } = useDashboardResource(loadMedia);
  const items = [...(data ?? []), ...additionalItems];

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    const requestId = catalogRequestId.current;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const page = await api.getAdminMediaPage<MediaAssetSummary>({
        ...buildMediaParams(),
        cursor: nextCursor,
      });
      if (requestId === catalogRequestId.current) {
        setAdditionalItems((current) => [
          ...current,
          ...page.items.filter((item) =>
            !current.some((existing) => existing.id === item.id) &&
            !(data ?? []).some((existing) => existing.id === item.id)
          ),
        ]);
        setNextCursor(page.nextCursor);
        setHasMore(page.hasMore);
      }
    } catch (cause: unknown) {
      if (requestId === catalogRequestId.current) {
        setLoadMoreError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      if (requestId === catalogRequestId.current) setLoadingMore(false);
    }
  };

  // Inspector dialog state
  const [inspectingId, setInspectingId] = useState<string | null>(null);
  const [inspectData, setInspectData] = useState<MediaAssetDetailResponse | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const inspectRequestId = useRef(0);
  const inspectingIdRef = useRef<string | null>(null);
  const updateInspectingId = (assetId: string | null) => {
    inspectingIdRef.current = assetId;
    setInspectingId(assetId);
  };

  // Version replacement dialog state
  const [replaceTarget, setReplaceTarget] = useState<MediaAssetSummary | null>(null);
  const [replaceUrl, setReplaceUrl] = useState("");
  const [replaceSha256, setReplaceSha256] = useState("");
  const [replaceWidth, setReplaceWidth] = useState<number | "">("");
  const [replaceHeight, setReplaceHeight] = useState<number | "">("");
  const [replaceNote, setReplaceNote] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [replaceError, setReplaceError] = useState<string | null>(null);

  // Create asset dialog state
  const [createOpen, setCreateOpen] = useState(false);
  const [createFilename, setCreateFilename] = useState("");
  const [createUrl, setCreateUrl] = useState("");
  const [createAltText, setCreateAltText] = useState("");
  const [createCaption, setCreateCaption] = useState("");
  const [createSha256, setCreateSha256] = useState("");
  const [createWidth, setCreateWidth] = useState<number | "">("");
  const [createHeight, setCreateHeight] = useState<number | "">("");
  const [createKind, setCreateKind] = useState<"image" | "video" | "document">("image");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // COW-186 Squarespace upload dialog state
  const [uploadOpen, setUploadOpen] = useState(false);

  // Load details when inspectingId changes
  useEffect(() => {
    const requestId = ++inspectRequestId.current;
    if (!inspectingId) {
      setInspectData(null);
      setInspectError(null);
      setInspectLoading(false);
      return;
    }
    let cancelled = false;
    setInspectLoading(true);
    setInspectError(null);

    api
      .getAdminMediaItem<MediaAssetDetailResponse>(inspectingId)
      .then((res) => {
        if (!cancelled && inspectRequestId.current === requestId) setInspectData(res);
      })
      .catch((err) => {
        if (!cancelled && inspectRequestId.current === requestId) {
          setInspectError(err?.message || "Failed to load asset details");
        }
      })
      .finally(() => {
        if (!cancelled && inspectRequestId.current === requestId) setInspectLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [api, inspectingId]);

  const refreshInspectedAsset = async (assetId: string) => {
    if (inspectingIdRef.current !== assetId) return;
    const requestId = ++inspectRequestId.current;
    const updated = await api.getAdminMediaItem<MediaAssetDetailResponse>(assetId);
    if (inspectRequestId.current === requestId && inspectingIdRef.current === assetId) {
      setInspectData(updated);
    }
  };

  const handleReplaceVersion = async () => {
    if (!replaceTarget) return;
    setReplacing(true);
    setReplaceError(null);
    try {
      await api.replaceAdminMediaVersion(replaceTarget.id, {
        width: typeof replaceWidth === "number" ? replaceWidth : null,
        height: typeof replaceHeight === "number" ? replaceHeight : null,
        file: {
          sourceUrl: replaceUrl.trim(),
          sha256: replaceSha256.trim() || null,
        },
        note: replaceNote.trim() || `Replaced version for ${replaceTarget.id}`,
      });
      setReplaceTarget(null);
      setReplaceUrl("");
      setReplaceSha256("");
      setReplaceWidth("");
      setReplaceHeight("");
      setReplaceNote("");
      reload();
      if (inspectingId === replaceTarget.id) {
        try {
          await refreshInspectedAsset(replaceTarget.id);
        } catch (refreshError: any) {
          setInspectError(refreshError?.message || "Asset updated, but its details could not be refreshed");
        }
      }
    } catch (err: any) {
      setReplaceError(err?.message || "Failed to register replacement source URL");
    } finally {
      setReplacing(false);
    }
  };

  const handleCreateAsset = async () => {
    setCreating(true);
    setCreateError(null);
    try {
      await api.createAdminMedia({
        locationId: currentPropertyId && currentPropertyId !== "all" ? currentPropertyId : null,
        kind: createKind,
        originalFilename: createFilename.trim() || null,
        width: typeof createWidth === "number" ? createWidth : null,
        height: typeof createHeight === "number" ? createHeight : null,
        altText: createAltText.trim() || null,
        file: {
          sourceUrl: createUrl.trim(),
          sha256: createSha256.trim() || null,
        },
        metadata: {
          caption: createCaption.trim() || null,
        },
      });
      setCreateOpen(false);
      setCreateFilename("");
      setCreateUrl("");
      setCreateAltText("");
      setCreateCaption("");
      setCreateSha256("");
      setCreateWidth("");
      setCreateHeight("");
      reload();
    } catch (err: any) {
      setCreateError(err?.message || "Failed to create media asset");
    } finally {
      setCreating(false);
    }
  };

  const handleRetire = async (assetId: string) => {
    if (!confirm(`Are you sure you want to retire asset ${assetId}? Historical links will remain resolvable.`)) return;
    try {
      await api.retireAdminMedia(assetId, { note: "Retired from admin media library" });
      reload();
      if (inspectingId === assetId) {
        try {
          await refreshInspectedAsset(assetId);
        } catch (refreshError: any) {
          setInspectError(refreshError?.message || "Asset retired, but its details could not be refreshed");
        }
      }
    } catch (err: any) {
      alert(`Error retiring asset: ${err?.message || String(err)}`);
    }
  };

  return (
    <div className="space-y-4">
      {/* Persistent schema definition header */}
      <TableDefinitionHeader tableName="media_assets" />

      {/* Action and Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Search filename, alt text, caption..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3"
            />
          </div>

          <NativeSelect
            value={selectedKind}
            onChange={(e) => setSelectedKind(e.target.value)}

          >
            <option value="all">All Kinds</option>
            <option value="image">Images</option>
            <option value="video">Videos</option>
            <option value="document">Documents</option>
          </NativeSelect>

          <NativeSelect
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}

          >
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="retired">Retired Only</option>
          </NativeSelect>

          <Button variant="ghost" size="sm" onClick={() => reload()} className="gap-1.5">
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="default" size="sm" onClick={() => setUploadOpen(true)} className="gap-1.5">
            <Upload className="h-4 w-4" />
            Upload Images
          </Button>
          <Button variant="outline" size="sm" onClick={() => setCreateOpen(true)} className="gap-1.5">
            <Plus className="h-4 w-4" />
            Add Media Asset
          </Button>
        </div>
      </div>

      {/* Main Assets Grid / States */}
      {loading ? (
        <LoadingPanel label="Loading media assets" />
      ) : error ? (
        <ErrorPanel message={error} onRetry={reload} />
      ) : !items.length ? (
        <EmptyPanel message="No media assets match the current filter or exist in D1 yet." />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {items.map((asset) => (
            <div
              key={asset.id}
              className={`flex flex-col justify-between rounded-lg border bg-card p-3 shadow-2xs transition-all hover:border-primary/50 ${
                asset.status === "retired" ? "opacity-60 border-dashed" : "border-border"
              }`}
            >
              <div className="space-y-2">
                {/* Thumbnail Preview */}
                <div className="relative aspect-video w-full overflow-hidden rounded-md bg-muted">
                  {asset.kind === "image" && asset.sourceUrl ? (
                    <SmartImage
                      originalWidth={asset.width}
                      mimeType={asset.mimeType}
                      src={asset.sourceUrl}
                      alt={asset.altText ?? asset.filename ?? "Media asset"}
                      className="h-full w-full object-cover"
                      onError={(e) => {
                        (e.target as HTMLElement).style.display = "none";
                      }}
                    />
                  ) : asset.kind === "video" && asset.sourceUrl ? (
                    <video src={asset.sourceUrl} muted preload="metadata" className="h-full w-full object-cover" />
                  ) : asset.kind === "document" && asset.sourceUrl ? (
                    <a href={asset.sourceUrl} target="_blank" rel="noreferrer" className="flex h-full w-full items-center justify-center text-xs text-primary">
                      Open document
                    </a>
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                      <ImageIcon className="h-10 w-10 opacity-30" />
                    </div>
                  )}

                  {/* Version Badge */}
                  <div className="absolute top-2 left-2 rounded bg-background/90 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-foreground shadow-xs">
                    v{asset.version}
                  </div>

                  {/* Status Badge */}
                  <div className="absolute top-2 right-2">
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        asset.status === "active"
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                          : "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                      }`}
                    >
                      {asset.status}
                    </span>
                  </div>
                </div>

                {/* Metadata info */}
                <div>
                  <h3 className="truncate font-medium text-xs text-foreground" title={asset.filename ?? asset.id}>
                    {asset.filename ?? asset.id}
                  </h3>
                  <p className="font-mono text-[10px] text-muted-foreground truncate" title={asset.id}>
                    ID: {asset.id}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                  {asset.width && asset.height && (
                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                      {asset.width}×{asset.height}
                    </span>
                  )}
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[10px]">
                    {asset.placementsCount} {asset.placementsCount === 1 ? "placement" : "placements"}
                  </span>
                  {asset.locationId && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-primary">
                      <MapPin className="h-2.5 w-2.5" />
                      {asset.locationId}
                    </span>
                  )}
                </div>
              </div>

              {/* Card Actions */}
              <div className="mt-3 pt-2.5 border-t border-border flex items-center justify-between gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => updateInspectingId(asset.id)}
                  className="text-xs flex-1"
                >
                  Inspect
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setReplaceTarget(asset)}
                  className="text-xs flex-1"
                  disabled={asset.status === "retired"}
                >
                  Replace
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
      {!loading && hasMore && (
        <div className="flex justify-center">
          <Button variant="outline" size="sm" disabled={loadingMore || !nextCursor} onClick={loadMore}>
            {loadingMore ? "Loading..." : "Load more"}
          </Button>
        </div>
      )}
      {loadMoreError && (
        <div role="alert" className="text-xs text-destructive">{loadMoreError}</div>
      )}

      {/* INSPECT ASSET DIALOG */}
      <Dialog open={!!inspectingId} onOpenChange={(open) => !open && updateInspectingId(null)}>
        <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col gap-4 overflow-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-primary" />
              Asset Details: {inspectData?.item.filename ?? inspectingId}
            </DialogTitle>
            <DialogDescription>
              Stable media identity is preserved while source URLs are versioned.
            </DialogDescription>
          </DialogHeader>

          {inspectLoading ? (
            <div className="py-12 text-center text-xs text-muted-foreground">Loading asset details...</div>
          ) : inspectError ? (
            <div className="py-8 text-center text-xs text-destructive">{inspectError}</div>
          ) : !inspectData ? null : (
            <div className="flex-1 overflow-y-auto space-y-4">
              {/* Top Fact Sheet */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-md border border-border bg-muted/20 p-3 text-xs">
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase tracking-wider block">Stable Media ID</span>
                  <span className="font-mono font-medium text-foreground text-[11px] select-all">
                    {inspectData.item.id}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase tracking-wider block">Current Version</span>
                  <span className="font-mono font-semibold text-foreground">
                    v{inspectData.item.version}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase tracking-wider block">Dimensions</span>
                  <span className="font-mono text-foreground">
                    {inspectData.item.width && inspectData.item.height
                      ? `${inspectData.item.width}×${inspectData.item.height}`
                      : "—"}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase tracking-wider block">Status</span>
                  <span className="capitalize font-medium text-foreground">{inspectData.item.status}</span>
                </div>
              </div>

              {/* Tabs for Versions, Placements, and Revisions */}
              <Tabs defaultValue="versions" className="w-full">
                <TabsList className="grid w-full grid-cols-3">
                  <TabsTrigger value="versions">
                    Version History ({inspectData.versions.length})
                  </TabsTrigger>
                  <TabsTrigger value="placements">
                    Placements ({inspectData.placements.length})
                  </TabsTrigger>
                  <TabsTrigger value="revisions">
                    Audit Log ({inspectData.revisions.length})
                  </TabsTrigger>
                </TabsList>

                {/* VERSION HISTORY TAB */}
                <TabsContent value="versions" className="space-y-2.5 pt-2">
                  <p className="text-[11px] text-muted-foreground">
                    Each version records a source URL change without altering existing placements.
                  </p>
                  <div className="space-y-2">
                    {inspectData.versions.map((ver) => (
                      <div
                        key={ver.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-2.5 text-xs bg-card"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-foreground">
                              Version {ver.version}
                            </span>
                            {ver.id === inspectData.item.currentVersionId && (
                              <span className="rounded bg-primary/10 text-primary text-[10px] font-medium px-1.5 py-0.5">
                                Current
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-muted-foreground font-mono">
                            ID: {ver.id}
                          </div>
                          {ver.sha256 && (
                            <div className="text-[10px] text-muted-foreground font-mono truncate max-w-sm">
                              SHA256: {ver.sha256}
                            </div>
                          )}
                        </div>
                        <div className="text-right text-[11px] text-muted-foreground">
                          <div>{ver.width && ver.height ? `${ver.width}×${ver.height}` : "Unknown dimensions"}</div>
                          <div className="text-[10px]">{ver.createdAt}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </TabsContent>

                {/* PLACEMENTS TAB */}
                <TabsContent value="placements" className="space-y-2.5 pt-2">
                  <p className="text-[11px] text-muted-foreground">
                    Editorial targets currently referencing this media asset. Placements support contextual overrides.
                  </p>
                  {inspectData.placements.length === 0 ? (
                    <div className="py-6 text-center text-xs text-muted-foreground">
                      No active placements found for this asset.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {inspectData.placements.map((p) => (
                        <div
                          key={p.id}
                          className="flex flex-col gap-1 rounded-md border border-border p-2.5 text-xs bg-card"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-medium text-foreground">
                              {p.targetTable} → {p.targetId} ({p.placementType})
                            </span>
                            <span className="font-mono text-[11px] text-muted-foreground">
                              Order: #{p.displayOrder}
                            </span>
                          </div>
                          {(p.altTextOverride || p.captionOverride) && (
                            <div className="mt-1 space-y-0.5 text-[11px] text-muted-foreground border-l-2 border-primary/40 pl-2">
                              {p.altTextOverride && (
                                <div>Alt Override: <span className="text-foreground">{p.altTextOverride}</span></div>
                              )}
                              {p.captionOverride && (
                                <div>Caption Override: <span className="text-foreground">{p.captionOverride}</span></div>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </TabsContent>

                {/* REVISION AUDIT TAB */}
                <TabsContent value="revisions" className="space-y-2.5 pt-2">
                  <p className="text-[11px] text-muted-foreground">
                    Audit trail of all mutations performed on this media asset.
                  </p>
                  <div className="space-y-2">
                    {inspectData.revisions.map((rev) => (
                      <div
                        key={rev.id}
                        className="flex flex-col gap-1 rounded-md border border-border p-2 text-xs bg-card"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-primary capitalize">
                            {rev.action.replace("_", " ")}
                          </span>
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {rev.createdAt}
                          </span>
                        </div>
                        {rev.actor && (
                          <div className="text-[11px] text-muted-foreground">
                            Actor: <span className="text-foreground">{rev.actor}</span>
                          </div>
                        )}
                        {rev.note && (
                          <div className="text-[11px] text-foreground italic">
                            "{rev.note}"
                          </div>
                        )}
                        {rev.fromVersionId && rev.toVersionId && (
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {rev.fromVersionId} → {rev.toVersionId}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </TabsContent>
              </Tabs>
            </div>
          )}

          <DialogFooter className="flex items-center justify-between border-t border-border pt-3">
            <div>
              {inspectData?.item.status === "active" && (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => handleRetire(inspectData.item.id)}
                >
                  Retire Asset
                </Button>
              )}
            </div>
            <Button variant="outline" size="sm" onClick={() => updateInspectingId(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* REPLACE VERSION MODAL */}
      <Dialog open={!!replaceTarget} onOpenChange={(open) => !open && setReplaceTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="h-5 w-5 text-primary" />
              Replace Media Version
            </DialogTitle>
            <DialogDescription>
              Registering a replacement source URL will advance this asset from{" "}
              <strong>v{replaceTarget?.version}</strong> to{" "}
              <strong>v{(replaceTarget?.version ?? 1) + 1}</strong>. Its stable identity (
              <span className="font-mono">{replaceTarget?.id}</span>) and existing placements are preserved.
            </DialogDescription>
          </DialogHeader>

          {replaceError && (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive">
              {replaceError}
            </div>
          )}

          <div className="space-y-3 text-xs">
            <label className="flex flex-col gap-1">
              <span className="font-medium text-foreground">New Webflow Source URL</span>
              <Input
                type="url"
                placeholder="https://cdn.prod.website-files.com/..."
                value={replaceUrl}
                onChange={(e) => setReplaceUrl(e.target.value)}

              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-medium text-foreground">SHA-256 Checksum (optional)</span>
              <Input
                type="text"
                placeholder="Hex hash of file"
                value={replaceSha256}
                onChange={(e) => setReplaceSha256(e.target.value)}
                className="font-mono"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-foreground">Width (px)</span>
                <Input
                  type="number"
                  placeholder="1920"
                  value={replaceWidth}
                  onChange={(e) => setReplaceWidth(e.target.value ? parseInt(e.target.value, 10) : "")}

                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-foreground">Height (px)</span>
                <Input
                  type="number"
                  placeholder="1080"
                  value={replaceHeight}
                  onChange={(e) => setReplaceHeight(e.target.value ? parseInt(e.target.value, 10) : "")}

                />
              </label>
            </div>

            <label className="flex flex-col gap-1">
              <span className="font-medium text-foreground">Change Note</span>
              <Input
                type="text"
                placeholder="Reason for replacement (e.g. higher resolution color grade)"
                value={replaceNote}
                onChange={(e) => setReplaceNote(e.target.value)}

              />
            </label>
          </div>

          <DialogFooter className="flex justify-end gap-2 border-t border-border pt-3">
            <Button variant="outline" size="sm" onClick={() => setReplaceTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="default"
              size="sm"
              disabled={replacing || !isHttpSourceUrl(replaceUrl)}
              onClick={handleReplaceVersion}
            >
              {replacing ? "Registering..." : `Register v${(replaceTarget?.version ?? 1) + 1}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CREATE ASSET MODAL */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus className="h-5 w-5 text-primary" />
              Register New Media Asset
            </DialogTitle>
            <DialogDescription>
              Creates a stable media asset record with initial immutable version v1.
            </DialogDescription>
          </DialogHeader>

          {createError && (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive">
              {createError}
            </div>
          )}

          <div className="space-y-3 text-xs">
            <label className="flex flex-col gap-1">
              <span className="font-medium text-foreground">Media Kind</span>
              <NativeSelect
                value={createKind}
                onChange={(e) => setCreateKind(e.target.value as "image" | "video" | "document")}

              >
                <option value="image">Image</option>
                <option value="video">Video</option>
                <option value="document">Document</option>
              </NativeSelect>
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-medium text-foreground">Original Filename</span>
              <Input
                type="text"
                placeholder="e.g. catskills-suite.jpg"
                value={createFilename}
                onChange={(e) => setCreateFilename(e.target.value)}

              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-medium text-foreground">Existing Webflow Source URL</span>
              <Input
                type="url"
                placeholder="https://cdn.prod.website-files.com/..."
                value={createUrl}
                onChange={(e) => setCreateUrl(e.target.value)}

              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-foreground">Alt Text</span>
                <Input
                  type="text"
                  placeholder="Accessibility text"
                  value={createAltText}
                  onChange={(e) => setCreateAltText(e.target.value)}

                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-medium text-foreground">Caption</span>
                <Input
                  type="text"
                  placeholder="Editorial caption"
                  value={createCaption}
                  onChange={(e) => setCreateCaption(e.target.value)}

                />
              </label>
            </div>

            <label className="flex flex-col gap-1">
              <span className="font-medium text-foreground">SHA-256 Checksum (optional)</span>
              <Input
                type="text"
                placeholder="Hex string for duplicate detection"
                value={createSha256}
                onChange={(e) => setCreateSha256(e.target.value)}
                className="font-mono"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-foreground">Width (px)</span>
                <Input
                  type="number"
                  placeholder="1920"
                  value={createWidth}
                  onChange={(e) => setCreateWidth(e.target.value ? parseInt(e.target.value, 10) : "")}

                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-foreground">Height (px)</span>
                <Input
                  type="number"
                  placeholder="1080"
                  value={createHeight}
                  onChange={(e) => setCreateHeight(e.target.value ? parseInt(e.target.value, 10) : "")}

                />
              </label>
            </div>
          </div>

          <DialogFooter className="flex justify-end gap-2 border-t border-border pt-3">
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="default"
              size="sm"
              disabled={creating || !isHttpSourceUrl(createUrl)}
              onClick={handleCreateAsset}
            >
              {creating ? "Creating..." : "Create Asset (v1)"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* COW-186 SQUARESPACE UPLOAD MODAL */}
      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Upload className="h-5 w-5 text-primary" />
              Upload Images to Squarespace
            </DialogTitle>
            <DialogDescription>
              Uploads each image to the hidden Squarespace product mapped to the
              selected room type and registers it in this media library. Uploaded
              images are not guest-visible until they are placed in a room gallery
              and published.
            </DialogDescription>
          </DialogHeader>
          <MediaUploadForm
            api={api}
            locationId={currentPropertyId}
            allowDuplicateControl
            onAsset={() => reload()}
          />
          <DialogFooter className="flex justify-end border-t border-border pt-3">
            <Button variant="outline" size="sm" onClick={() => setUploadOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
