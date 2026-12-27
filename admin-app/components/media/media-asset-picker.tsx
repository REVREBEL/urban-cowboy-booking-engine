"use client";

import { SmartImage } from "@/components/global";
import React, { useCallback, useEffect, useRef, useState } from "react";
import type { DashboardApi } from "../../../src/dashboard/api.ts";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs.tsx";
import { Button } from "../ui/button.tsx";
import {
  Search,
  Image as ImageIcon,
  Check,
  AlertCircle,
  Layers,
  ExternalLink,
} from "lucide-react";
import { Input } from "../ui/input.tsx";
import { NativeSelect } from "../ui/native-select.tsx";
import { MediaUploadForm, type UploadedAssetSummary } from "./media-upload-form.tsx";


function isHttpSourceUrl(value: string): boolean {
  try {
    const protocol = new URL(value).protocol;
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

export interface MediaPickerAsset {
  id: string;
  mediaId: string;
  filename: string | null;
  originalFilename: string | null;
  sourceUrl: string | null;
  width: number | null;
  height: number | null;
  altText: string | null;
  description: string | null;
  caption: string | null;
  tags: string[];
  status: "active" | "retired";
  currentVersionId: string | null;
  version: number;
  locationId: string | null;
  kind: "image" | "video" | "document";
  sha256: string | null;
  byteSize: number | null;
  mimeType: string | null;
}

export interface PlacementOverrides {
  altTextOverride?: string | null;
  captionOverride?: string | null;
  descriptionOverride?: string | null;
  displayOrder?: number;
}

export interface MediaAssetPickerProps {
  api: DashboardApi;
  value?: string | null;
  onSelect?: (asset: MediaPickerAsset, overrides?: PlacementOverrides) => void;
  locationId?: string | null;
  kind?: "image" | "video" | "document" | "all";
  title?: string;
  description?: string;
  showPlacementOverrides?: boolean;
  initialOverrides?: PlacementOverrides;
  trigger?: React.ReactNode;
  disabled?: boolean;
  /**
   * COW-186: when set, the Upload tab uploads into the Squarespace product
   * mapped to this room type instead of offering a room select. Leave unset in
   * contexts that have no room (property hero, instagram, ...); the tab then
   * lets the administrator pick the room type.
   */
  uploadRoomTypeId?: string | null;
}

export function MediaAssetPicker({
  api,
  value,
  onSelect,
  locationId,
  kind = "image",
  title = "Select Media Asset",
  description = "Choose a registered source URL or register an existing Webflow URL. Permanent storage is decided separately.",
  showPlacementOverrides = true,
  initialOverrides,
  trigger,
  disabled = false,
  uploadRoomTypeId = null,
}: MediaAssetPickerProps) {
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"browse" | "upload" | "upload-image">("browse");

  // Catalog state
  const [catalog, setCatalog] = useState<MediaPickerAsset[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const catalogRequestId = useRef(0);
  const [error, setError] = useState<string | null>(null);

  // Filter state
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedKind, setSelectedKind] = useState<string>(kind);

  // Selected item state
  const [selectedAsset, setSelectedAsset] = useState<MediaPickerAsset | null>(null);
  const catalogRef = useRef<MediaPickerAsset[]>(catalog);

  // Overrides state
  const [altTextOverride, setAltTextOverride] = useState(initialOverrides?.altTextOverride ?? "");
  const [captionOverride, setCaptionOverride] = useState(initialOverrides?.captionOverride ?? "");
  const [descriptionOverride, setDescriptionOverride] = useState(initialOverrides?.descriptionOverride ?? "");
  const [displayOrder, setDisplayOrder] = useState<number>(initialOverrides?.displayOrder ?? 0);

  // Upload/Create Form State
  const [uploadFilename, setUploadFilename] = useState("");
  const [uploadUrl, setUploadUrl] = useState("");
  const [uploadAltText, setUploadAltText] = useState("");
  const [uploadCaption, setUploadCaption] = useState("");
  const [uploadSha256, setUploadSha256] = useState("");
  const [uploadWidth, setUploadWidth] = useState<number | "">("");
  const [uploadHeight, setUploadHeight] = useState<number | "">("");
  const [uploadKind, setUploadKind] = useState<"image" | "video" | "document">(
    kind !== "all" ? kind : "image"
  );
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Duplicate warning state
  const [duplicateMatch, setDuplicateMatch] = useState<MediaPickerAsset | null>(null);

  const fetchCatalog = useCallback(async (cursor?: string | null, append = false) => {
    const requestId = ++catalogRequestId.current;
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError(null);
    try {
      const params: Record<string, string | number | undefined> = {
        status: "active",
        limit: 50,
      };
      if (locationId && locationId !== "all") params.location = locationId;
      if (selectedKind !== "all") params.kind = selectedKind;
      if (searchQuery.trim()) params.q = searchQuery.trim();
      if (cursor) params.cursor = cursor;

      const page = await api.getAdminMediaPage<MediaPickerAsset>(params);
      if (requestId !== catalogRequestId.current) return;
      setCatalog((current) => append
        ? [...current, ...page.items.filter((item) => !current.some((existing) => existing.id === item.id))]
        : page.items);
      setNextCursor(page.nextCursor);
      setHasMore(page.hasMore);

    } catch (err: any) {
      if (requestId === catalogRequestId.current) {
        setError(err?.message || "Failed to load media catalog");
      }
    } finally {
      if (requestId === catalogRequestId.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [api, locationId, selectedKind, searchQuery]);

  useEffect(() => {
    if (open) {
      fetchCatalog();
    }
  }, [open, fetchCatalog]);

  useEffect(() => {
    catalogRef.current = catalog;
  }, [catalog]);

  // Keep controlled selections stable even when they are outside the current page or filter.
  useEffect(() => {
    if (value === null) {
      setSelectedAsset(null);
      return;
    }
    if (value === undefined) return;
    const found = catalogRef.current.find((item) => item.id === value || item.mediaId === value);
    if (found) {
      setSelectedAsset(found);
      return;
    }
    let cancelled = false;
    api.getAdminMediaItem<{ item: MediaPickerAsset }>(value)
      .then((result) => {
        if (!cancelled) setSelectedAsset(result.item);
      })
      .catch(() => {
        if (!cancelled) setSelectedAsset(null);
      });
    return () => {
      cancelled = true;
    };
  }, [api, value]);

  useEffect(() => {
    if (value === undefined || value === null) return;
    const found = catalog.find((item) => item.id === value || item.mediaId === value);
    if (found) setSelectedAsset(found);
  }, [value, catalog]);

  // Duplicate detection on input
  useEffect(() => {
    if (!uploadSha256.trim() && !uploadFilename.trim() && !uploadUrl.trim()) {
      setDuplicateMatch(null);
      return;
    }
    const hash = uploadSha256.trim().toLowerCase();
    const name = uploadFilename.trim().toLowerCase();
    const url = uploadUrl.trim();

    const match = catalog.find((item) => {
      if (hash && item.sha256?.toLowerCase() === hash) return true;
      if (name && item.filename?.toLowerCase() === name) return true;
      if (url && item.sourceUrl === url) return true;
      return false;
    });

    setDuplicateMatch(match ?? null);
  }, [uploadSha256, uploadFilename, uploadUrl, catalog]);

  const handleConfirmSelection = () => {
    if (!selectedAsset) return;
    const overrides: PlacementOverrides = {
      altTextOverride: altTextOverride.trim() || null,
      captionOverride: captionOverride.trim() || null,
      descriptionOverride: descriptionOverride.trim() || null,
      displayOrder: Number.isInteger(displayOrder) ? displayOrder : 0,
    };
    onSelect?.(selectedAsset, overrides);
    setOpen(false);
  };

  const handleCreateAsset = async (allowDuplicate = false) => {
    setUploading(true);
    setUploadError(null);
    try {
      const body = {
        locationId: locationId && locationId !== "all" ? locationId : null,
        kind: uploadKind,
        originalFilename: uploadFilename.trim() || null,
        width: typeof uploadWidth === "number" ? uploadWidth : null,
        height: typeof uploadHeight === "number" ? uploadHeight : null,
        altText: uploadAltText.trim() || null,
        file: {
          sourceUrl: uploadUrl.trim(),
          sha256: uploadSha256.trim() || null,
        },
        metadata: {
          caption: uploadCaption.trim() || null,
        },
        allowDuplicate,
      };

      const result = await api.createAdminMedia<{ success: boolean; mediaAssetId: string }>(body);

      // Select the registered asset immediately; catalog refresh failure is independent.
      void fetchCatalog();

      // Select newly created asset
      const newAsset: MediaPickerAsset = {
        id: result.mediaAssetId,
        mediaId: result.mediaAssetId,
        filename: uploadFilename.trim() || null,
        originalFilename: uploadFilename.trim() || null,
        sourceUrl: uploadUrl.trim() || null,
        width: typeof uploadWidth === "number" ? uploadWidth : null,
        height: typeof uploadHeight === "number" ? uploadHeight : null,
        altText: uploadAltText.trim() || null,
        description: null,
        caption: uploadCaption.trim() || null,
        tags: [],
        status: "active",
        currentVersionId: `${result.mediaAssetId}:v1`,
        version: 1,
        locationId: locationId && locationId !== "all" ? locationId : null,
        kind: uploadKind,
        sha256: uploadSha256.trim() || null,
        byteSize: null,
        mimeType: null,
      };

      setSelectedAsset(newAsset);
      setActiveTab("browse");
    } catch (err: any) {
      if (err?.data?.error === "duplicate_detected" && err?.data?.existingAsset) {
        setDuplicateMatch(err.data.existingAsset);
        setUploadError(
          `Duplicate asset detected (${err.data.existingAsset.originalFilename || err.data.existingAsset.id}). You can select the existing asset or register a duplicate.`
        );
      } else {
        setUploadError(err?.message || "Failed to create media asset");
      }
    } finally {
      setUploading(false);
    }
  };

  const handleSelectDuplicate = () => {
    if (!duplicateMatch) return;
    setSelectedAsset(duplicateMatch);
    setActiveTab("browse");
  };

  // COW-186: a file uploaded into the room's Squarespace product becomes the
  // picker's selection immediately; the catalog refresh is best-effort.
  const handleUploadedAsset = (uploaded: UploadedAssetSummary) => {
    const asset: MediaPickerAsset = {
      id: uploaded.id,
      mediaId: uploaded.id,
      filename: uploaded.filename ?? null,
      originalFilename: uploaded.filename ?? null,
      sourceUrl: uploaded.sourceUrl ?? null,
      width: uploaded.width ?? null,
      height: uploaded.height ?? null,
      altText: uploaded.altText ?? null,
      description: null,
      caption: uploaded.caption ?? null,
      tags: [],
      status: "active",
      currentVersionId: uploaded.version ? `${uploaded.id}:v${uploaded.version}` : `${uploaded.id}:v1`,
      version: uploaded.version ?? 1,
      locationId: locationId && locationId !== "all" ? locationId : null,
      kind: "image",
      sha256: null,
      byteSize: null,
      mimeType: null,
    };
    setSelectedAsset(asset);
    void fetchCatalog();
    setActiveTab("browse");
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ? (
          trigger
        ) : (
          <Button variant="outline" size="sm" disabled={disabled} className="gap-2">
            <ImageIcon className="h-4 w-4" />
            {selectedAsset ? (selectedAsset.filename ?? selectedAsset.id) : "Select Media..."}
          </Button>
        )}
      </DialogTrigger>

      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col gap-4 overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Layers className="h-5 w-5 text-primary" />
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <Tabs
          value={activeTab}
          onValueChange={(val) => setActiveTab(val as "browse" | "upload" | "upload-image")}
          className="flex-1 flex flex-col overflow-hidden"
        >
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="browse">Browse Library ({catalog.length})</TabsTrigger>
            <TabsTrigger value="upload-image">Upload Image</TabsTrigger>
            <TabsTrigger value="upload">Register Webflow URL</TabsTrigger>
          </TabsList>

          {/* BROWSE TAB */}
          <TabsContent value="browse" className="flex-1 flex flex-col gap-4 overflow-hidden pt-2">
            {/* Search & filters */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  type="search"
                  placeholder="Search by filename or alt text..."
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

              <Button variant="ghost" size="sm" onClick={() => fetchCatalog()}>
                Refresh
              </Button>
            </div>

            {/* Asset Grid */}
            <div className="flex-1 overflow-y-auto min-h-[250px] max-h-[380px] rounded-md border border-border p-2">
              {loading ? (
                <div className="flex h-48 items-center justify-center text-xs text-muted-foreground">
                  Loading media catalog...
                </div>
              ) : error ? (
                <div className="flex h-48 flex-col items-center justify-center gap-2 text-xs text-destructive">
                  <span>{error}</span>
                  <Button variant="outline" size="sm" onClick={() => fetchCatalog()}>
                    Retry
                  </Button>
                </div>
              ) : catalog.length === 0 ? (
                <div className="flex h-48 flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
                  <span>No matching media assets found.</span>
                  <Button variant="outline" size="sm" onClick={() => setActiveTab("upload")}>
                    Add New Asset
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                  {catalog.map((asset) => {
                    const isSelected = selectedAsset?.id === asset.id;
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => setSelectedAsset(asset)}
                        className={`group relative flex flex-col items-start rounded-md border p-1.5 text-left transition-all hover:border-primary/60 focus:outline-hidden focus:ring-2 focus:ring-primary ${
                          isSelected
                            ? "border-primary bg-primary/5 ring-1 ring-primary"
                            : "border-border bg-card"
                        }`}
                      >
                        {/* Thumbnail */}
                        <div className="relative aspect-square w-full overflow-hidden rounded bg-muted">
                          {asset.kind === "image" && asset.sourceUrl ? (
                            <SmartImage
                              originalWidth={asset.width}
                              mimeType={asset.mimeType}
                              src={asset.sourceUrl}
                              alt={asset.altText ?? asset.filename ?? "Media thumbnail"}
                              className="h-full w-full object-cover transition-transform group-hover:scale-105"
                              onError={(e) => {
                                (e.target as HTMLElement).style.display = "none";
                              }}
                            />
                          ) : asset.kind === "video" && asset.sourceUrl ? (
                            <video
                              src={asset.sourceUrl}
                              aria-label={asset.filename ?? "Media video preview"}
                              className="h-full w-full object-cover"
                              muted
                              preload="metadata"
                            />
                          ) : asset.kind === "document" && asset.sourceUrl ? (
                            <a
                              href={asset.sourceUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="flex h-full w-full items-center justify-center gap-1 text-xs text-primary"
                            >
                              <ExternalLink className="h-4 w-4" />
                              Open document
                            </a>
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                              <ImageIcon className="h-8 w-8 opacity-40" />
                            </div>
                          )}
                          {/* Selection Badge */}
                          {isSelected && (
                            <div className="absolute right-1.5 top-1.5 rounded-full bg-primary p-0.5 text-primary-foreground shadow-xs">
                              <Check className="h-3 w-3" />
                            </div>
                          )}
                          {/* Version Badge */}
                          <div className="absolute bottom-1.5 left-1.5 rounded bg-background/90 px-1 py-0.5 text-[10px] font-mono font-medium text-foreground shadow-xs">
                            v{asset.version}
                          </div>
                        </div>

                        {/* Title & metadata */}
                        <div className="mt-1.5 w-full truncate text-[11px] font-medium text-foreground">
                          {asset.filename ?? asset.id}
                        </div>
                        <div className="text-[10px] text-muted-foreground truncate w-full">
                          {asset.width && asset.height
                            ? `${asset.width}×${asset.height}`
                            : asset.kind}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
              {hasMore && !loading && (
                <div className="flex justify-center py-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={loadingMore || !nextCursor}
                    onClick={() => fetchCatalog(nextCursor, true)}
                  >
                    {loadingMore ? "Loading..." : "Load more"}
                  </Button>
                </div>
              )}
            </div>

            {/* Placement Overrides Form */}
            {selectedAsset && showPlacementOverrides && (
              <div className="rounded-md border border-border/80 bg-muted/20 p-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-foreground">Placement Overrides</span>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    Target: {selectedAsset.id} (v{selectedAsset.version})
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-muted-foreground">Alt Text Override</span>
                    <Input
                      type="text"
                      placeholder={selectedAsset.altText || "Inherit asset alt text"}
                      value={altTextOverride}
                      onChange={(e) => setAltTextOverride(e.target.value)}

                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-muted-foreground">Caption Override</span>
                    <Input
                      type="text"
                      placeholder={selectedAsset.caption || "Inherit asset caption"}
                      value={captionOverride}
                      onChange={(e) => setCaptionOverride(e.target.value)}

                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-muted-foreground">Display Order</span>
                    <Input
                      type="number"
                      value={displayOrder}
                      onChange={(e) => setDisplayOrder(parseInt(e.target.value, 10) || 0)}

                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-muted-foreground">Description Override</span>
                    <Input
                      type="text"
                      placeholder="Optional placement description"
                      value={descriptionOverride}
                      onChange={(e) => setDescriptionOverride(e.target.value)}

                    />
                  </label>
                </div>
              </div>
            )}
          </TabsContent>

          {/* UPLOAD IMAGE TAB (COW-186 Squarespace product upload) */}
          <TabsContent value="upload-image" className="flex-1 overflow-y-auto space-y-3 pt-2 text-xs">
            {kind !== "all" && kind !== "image" ? (
              <p className="text-muted-foreground">
                Squarespace uploads are image-only. Use Register Webflow URL for other media kinds.
              </p>
            ) : (
              <MediaUploadForm
                api={api}
                roomTypeId={uploadRoomTypeId}
                locationId={locationId}
                allowDuplicateControl
                onAsset={handleUploadedAsset}
              />
            )}
          </TabsContent>

          {/* REGISTER EXISTING SOURCE URL TAB */}
          <TabsContent value="upload" className="flex-1 overflow-y-auto space-y-3 pt-2 text-xs">
            {duplicateMatch && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-amber-900 dark:text-amber-200"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <div className="flex-1 space-y-1">
                  <div className="font-semibold text-xs">Duplicate Asset Detected</div>
                  <p className="text-[11px]">
                    An asset with this filename or SHA-256 hash already exists:{" "}
                    <span className="font-mono font-medium">
                      {duplicateMatch.filename ?? duplicateMatch.id}
                    </span>{" "}
                    (Version {duplicateMatch.version}). Reusing existing assets preserves
                    provenance.
                  </p>
                  <div className="flex gap-2 pt-1">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={handleSelectDuplicate}
                    >
                      Select Existing Asset
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleCreateAsset(true)}
                    >
                      Register as Duplicate
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {uploadError && (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive">
                {uploadError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-foreground">Media Kind</span>
                <NativeSelect
                  value={uploadKind}
                  onChange={(e) => setUploadKind(e.target.value as "image" | "video" | "document")}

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
                  placeholder="e.g. cabin-suite-hero.jpg"
                  value={uploadFilename}
                  onChange={(e) => setUploadFilename(e.target.value)}

                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-medium text-foreground">Existing Webflow Source URL</span>
                <Input
                  type="url"
                  placeholder="https://cdn.prod.website-files.com/..."
                  value={uploadUrl}
                  onChange={(e) => setUploadUrl(e.target.value)}

                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-medium text-foreground">Alt Text</span>
                <Input
                  type="text"
                  placeholder="Descriptive text for accessibility"
                  value={uploadAltText}
                  onChange={(e) => setUploadAltText(e.target.value)}

                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-medium text-foreground">Caption</span>
                <Input
                  type="text"
                  placeholder="Public editorial caption"
                  value={uploadCaption}
                  onChange={(e) => setUploadCaption(e.target.value)}

                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-medium text-foreground">SHA-256 Checksum</span>
                <Input
                  type="text"
                  placeholder="Hex string for content integrity"
                  value={uploadSha256}
                  onChange={(e) => setUploadSha256(e.target.value)}
                  className="font-mono"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-foreground">Width (px)</span>
                  <Input
                    type="number"
                    placeholder="1920"
                    value={uploadWidth}
                    onChange={(e) =>
                      setUploadWidth(e.target.value ? parseInt(e.target.value, 10) : "")
                    }

                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-foreground">Height (px)</span>
                  <Input
                    type="number"
                    placeholder="1080"
                    value={uploadHeight}
                    onChange={(e) =>
                      setUploadHeight(e.target.value ? parseInt(e.target.value, 10) : "")
                    }

                  />
                </label>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <Button
                type="button"
                disabled={uploading || !isHttpSourceUrl(uploadUrl)}
                onClick={() => handleCreateAsset(false)}
                className="gap-1.5"
              >
                <ExternalLink className="h-4 w-4" />
                {uploading ? "Registering..." : "Register URL (v1)"}
              </Button>
            </div>
          </TabsContent>
        </Tabs>

        <DialogFooter className="flex items-center justify-between border-t border-border pt-3">
          <div className="text-xs text-muted-foreground truncate">
            {selectedAsset ? (
              <span>
                Selected:{" "}
                <strong className="text-foreground">
                  {selectedAsset.filename ?? selectedAsset.id}
                </strong>{" "}
                (v{selectedAsset.version})
              </span>
            ) : (
              "No asset selected"
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="default"
              size="sm"
              disabled={!selectedAsset}
              onClick={handleConfirmSelection}
            >
              Use Selected Asset
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
