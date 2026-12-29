"use client";

/**
 * COW-186 shared Squarespace image upload form.
 *
 * Used by the Media Library panel (room select visible) and the media asset
 * picker's Upload tab (room locked to the gallery being edited). Files are
 * submitted one request at a time: per-file progress, natural failure
 * isolation, and each request stays inside the proxy's upload window. When the
 * server reports `processing`, the form retries the same file with its
 * `pendingImageId` (the provider upload is not repeated) before falling back to
 * a manual retry control.
 */

import { useImageConfig } from "@/components/global";
import React, { useCallback, useEffect, useRef, useState } from "react";
import type { DashboardApi } from "../../../src/dashboard/api.ts";
import { Button } from "../ui/button.tsx";
import { Input } from "../ui/input.tsx";
import { NativeSelect } from "../ui/native-select.tsx";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Image as ImageIcon,
  Layers,
  Upload,
  UploadCloud,
} from "lucide-react";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 10;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
/** processing retries: initial submit + this many automatic pendingImageId retries. */
const AUTO_PENDING_RETRIES = 2;
const PENDING_RETRY_DELAY_MS = 1_500;

export interface UploadedAssetSummary {
  id: string;
  mediaId?: string;
  filename: string | null;
  originalFilename?: string | null;
  sourceUrl: string | null;
  altText?: string | null;
  caption?: string | null;
  width: number | null;
  height: number | null;
  version?: number | null;
}

export interface MediaUploadResultItem {
  filename: string;
  status: "registered" | "duplicate" | "processing" | "failed";
  message?: string | null;
  error?: string | null;
  mediaAssetId?: string | null;
  version?: number | null;
  sourceUrl?: string | null;
  width?: number | null;
  height?: number | null;
  pendingImageId?: string | null;
  squarespaceImageId?: string | null;
  squarespaceProductId?: string | null;
  existingAsset?: UploadedAssetSummary | null;
}

interface MediaUploadResponse {
  results?: MediaUploadResultItem[];
  summary?: { total: number; registered: number; duplicates: number; processing: number; failed: number };
}

interface RoomOption {
  id: string;
  name: string;
  location_id: string | null;
}

type FileState = {
  file: File;
  status: "queued" | "uploading" | "registered" | "duplicate" | "processing" | "failed";
  message: string | null;
  pendingImageId: string | null;
  autoRetriesLeft: number;
  asset: UploadedAssetSummary | null;
  existingAsset: UploadedAssetSummary | null;
};

function clientValidationError(file: File): string | null {
  if (!ALLOWED_TYPES.includes(file.type)) {
    return "Only JPEG, PNG and WebP images can be uploaded.";
  }
  if (file.size > MAX_FILE_BYTES) {
    return `File exceeds the ${MAX_FILE_BYTES / 1024 / 1024}MB per-file limit.`;
  }
  return null;
}

function toAssetSummary(
  source: UploadedAssetSummary & { mediaAssetId?: string | null; filename?: string | null },
): UploadedAssetSummary {
  const id = source.id || source.mediaAssetId || "";
  return {
    id,
    mediaId: id,
    filename: source.filename ?? null,
    originalFilename: source.filename ?? null,
    sourceUrl: source.sourceUrl ?? null,
    altText: source.altText ?? null,
    caption: source.caption ?? null,
    width: source.width ?? null,
    height: source.height ?? null,
    version: source.version ?? null,
  };
}

export function MediaUploadForm({
  api,
  roomTypeId,
  locationId,
  altText: altTextDefault = "",
  onAsset,
  allowDuplicateControl = false,
}: {
  api: DashboardApi;
  /** Locks uploads to one room type (e.g. the gallery being edited). */
  roomTypeId?: string | null;
  /** Property scope used to filter the room-type select when unlocked. */
  locationId?: string | null;
  altText?: string;
  /** Called once for every newly registered asset (registered or reused duplicate). */
  onAsset?: (asset: UploadedAssetSummary) => void;
  allowDuplicateControl?: boolean;
}) {
  const { storageProvider } = useImageConfig();
  const uploadAvailable = storageProvider === "squarespace";
  const lockedRoomTypeId = roomTypeId?.trim() || null;
  const [rooms, setRooms] = useState<RoomOption[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(false);
  const [roomsError, setRoomsError] = useState<string | null>(null);
  const [selectedRoomTypeId, setSelectedRoomTypeId] = useState<string>(lockedRoomTypeId ?? "");
  const [altText, setAltText] = useState(altTextDefault);
  const [caption, setCaption] = useState("");
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [files, setFiles] = useState<FileState[]>([]);
  const submittingFileRef = useRef<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelledRef = useRef(0);

  // Load the room-type options only when the form chooses the target itself.
  useEffect(() => {
    if (lockedRoomTypeId) return;
    const requestId = ++cancelledRef.current;
    setRoomsLoading(true);
    setRoomsError(null);
    api.getAdminRooms<RoomOption>()
      .then((list) => {
        if (requestId !== cancelledRef.current) return;
        const scoped = locationId && locationId !== "all"
          ? list.filter((room) => !room.location_id || room.location_id === locationId)
          : list;
        setRooms(scoped);
        if (scoped.length === 1) setSelectedRoomTypeId(scoped[0].id);
      })
      .catch((cause: unknown) => {
        if (requestId !== cancelledRef.current) return;
        setRoomsError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (requestId === cancelledRef.current) setRoomsLoading(false);
      });
  }, [api, lockedRoomTypeId, locationId]);

  const patchFile = useCallback((index: number, patch: Partial<FileState>) => {
    setFiles((current) => {
      const inFlight = submittingFileRef.current;
      if (inFlight !== null && inFlight !== index) {
        // Another file is being submitted; only allow updates to that file
        console.warn('Ignoring patchFile for different index during submission');
        return current;
      }
      return current.map((entry, i) => (i === index ? { ...entry, ...patch } : entry));
    });
  }, []);

  // `retriesLeft` and `pendingImageId` are passed explicitly (not read back from
  // state) because the recursive retry runs inside one closure where setFiles has
  // not re-rendered yet; reading state there would never decrement and could
  // retry forever or omit the updated pendingImageId.
  const submitOne = useCallback(async (index: number, retriesLeft?: number, pendingImageId?: string): Promise<void> => {
    const entry = files[index];
    if (!entry) return;
    const remainingRetries = retriesLeft ?? entry.autoRetriesLeft;
    const validation = clientValidationError(entry.file);
    if (validation) {
      patchFile(index, { status: "failed", message: validation });
      return;
    }
    patchFile(index, { status: "uploading", message: null });

    const form = new FormData();
    form.set("roomTypeId", selectedRoomTypeId || lockedRoomTypeId || "");
    form.set("altText", altText.trim() ? altText.trim() : "");
    form.set("caption", caption.trim() ? caption.trim() : "");
    if (allowDuplicate) form.set("allowDuplicate", "true");
    // Use explicitly passed pendingImageId (for retries) or fall back to entry's value
    const activePendingImageId = pendingImageId ?? entry.pendingImageId;
    if (activePendingImageId) form.set("pendingImageId", activePendingImageId);
    form.set("file", entry.file);

    try {
      const response = await api.uploadAdminMediaForm<MediaUploadResponse>(form);
      const result = response.results?.[0];
      if (!result) {
        patchFile(index, { status: "failed", message: "Upload returned no result for this file." });
        return;
      }
      if (result.status === "registered" && result.mediaAssetId) {
        const asset = toAssetSummary({
          id: result.mediaAssetId,
          filename: entry.file.name,
          sourceUrl: result.sourceUrl ?? null,
          altText: altText.trim() || null,
          caption: caption.trim() || null,
          width: result.width ?? null,
          height: result.height ?? null,
          version: result.version ?? null,
        });
        patchFile(index, { status: "registered", message: null, pendingImageId: null, asset });
        onAsset?.(asset);
        return;
      }
      if (result.status === "duplicate") {
        if (result.existingAsset) {
          patchFile(index, {
            status: "duplicate",
            message: result.message ?? "An identical image is already registered.",
            existingAsset: toAssetSummary(result.existingAsset),
          });
        } else {
          patchFile(index, { status: "failed", message: result.message ?? "Duplicate upload rejected." });
        }
        return;
      }
      if (result.status === "processing" && result.pendingImageId) {
        patchFile(index, {
          status: "processing",
          message: result.message ?? "Squarespace is still processing the image.",
          pendingImageId: result.pendingImageId,
          autoRetriesLeft: remainingRetries,
        });
        if (remainingRetries > 0) {
          patchFile(index, { autoRetriesLeft: remainingRetries - 1 });
          await new Promise((resolve) => setTimeout(resolve, PENDING_RETRY_DELAY_MS));
          await submitOne(index, remainingRetries - 1, result.pendingImageId);
        }
        return;
      }
      patchFile(index, {
        status: "failed",
        message: result.message ?? result.error ?? "Upload failed.",
        // A server-returned pendingImageId is the explicit resume signal: a
        // provider image already exists and retry must poll, never re-upload.
        // Terminal failures carry none, so the ID is cleared.
        pendingImageId: result.pendingImageId ?? null,
      });
    } catch (cause: unknown) {
      patchFile(index, {
        status: "failed",
        message: cause instanceof Error ? cause.message : String(cause),
      });
    }
  }, [files, selectedRoomTypeId, lockedRoomTypeId, altText, caption, allowDuplicate, api, onAsset, patchFile]);

  const handleSubmit = async () => {
    if (!uploadAvailable) return;
    if (!selectedRoomTypeId && !lockedRoomTypeId) {
      setError("Select a room type to choose the Squarespace product that hosts the images.");
      return;
    }
    const queued = files.filter((entry) => entry.status === "queued" || entry.status === "failed");
    if (!queued.length) {
      setError("Choose at least one image file to upload.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      // One file per request keeps each upload inside the proxy window and
      // isolates failures; successful files stay registered even when a later
      // file fails.
      for (let index = 0; index < files.length; index += 1) {
        const entry = files[index];
        if (entry.status === "queued" || entry.status === "failed") {
          patchFile(index, { pendingImageId: entry.pendingImageId });
          await submitOne(index, undefined, entry.pendingImageId ?? undefined);
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleFilesChosen = (chosen: FileList | null) => {
    if (!chosen?.length) return;
    const next: FileState[] = [];
    for (const file of Array.from(chosen).slice(0, MAX_FILES)) {
      const validation = clientValidationError(file);
      next.push({
        file,
        status: validation ? "failed" : "queued",
        message: validation,
        pendingImageId: null,
        autoRetriesLeft: AUTO_PENDING_RETRIES,
        asset: null,
        existingAsset: null,
      });
    }
    const overflow = Array.from(chosen).length - next.length;
    setError(overflow > 0 ? `Only the first ${MAX_FILES} files were added.` : null);
    setFiles(next);
  };

  const registeredCount = files.filter((f) => f.status === "registered").length;

  return (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="flex flex-col gap-1">
          <span className="font-medium text-foreground">Room Type</span>
          {lockedRoomTypeId ? (
            <span className="flex min-h-9 items-center rounded-md border border-input bg-muted/50 px-3 font-mono text-[11px] text-muted-foreground">
              <ImageIcon className="mr-1.5 h-3.5 w-3.5 shrink-0" />
              {lockedRoomTypeId}
            </span>
          ) : (
            <NativeSelect
              value={selectedRoomTypeId}
              onChange={(e) => setSelectedRoomTypeId(e.target.value)}
              disabled={roomsLoading}
            >
              <option value="">
                {roomsLoading ? "Loading room types..." : "Select a room type..."}
              </option>
              {rooms.map((room) => (
                <option key={room.id} value={room.id}>
                  {room.name || room.id}
                </option>
              ))}
            </NativeSelect>
          )}
          {roomsError && <span className="text-destructive">{roomsError}</span>}
          <span className="text-[10px] text-muted-foreground">
            Uploads go to the hidden Squarespace product mapped to this room (Mews SKU).
          </span>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-medium text-foreground">Alt Text (all selected files)</span>
          <Input
            type="text"
            placeholder="Descriptive text for accessibility"
            value={altText}
            onChange={(e) => setAltText(e.target.value)}
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-medium text-foreground">Caption (all selected files)</span>
          <Input
            type="text"
            placeholder="Public editorial caption"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
          />
        </label>

        {allowDuplicateControl && (
          <label className="flex items-center gap-2 pt-5">
            <input
              type="checkbox"
              checked={allowDuplicate}
              onChange={(e) => setAllowDuplicate(e.target.checked)}
              className="rounded border-input text-primary focus:ring-primary"
            />
            <span className="font-medium text-foreground">
              Register even if identical content exists
            </span>
          </label>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="cursor-pointer inline-flex items-center gap-1.5 rounded border border-input bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted">
          <Upload className="h-3 w-3" />
          {files.length ? `Choose ${MAX_FILES} files max` : "Choose Images (JPEG/PNG/WebP)"}
          <input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            disabled={submitting}
            onChange={(e) => {
              handleFilesChosen(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        {files.length > 0 && (
          <Button variant="ghost" size="sm" type="button" disabled={submitting} onClick={() => setFiles([])}>
            Clear
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          className="gap-1.5"
          disabled={!uploadAvailable || submitting || !files.some((f) => f.status === "queued" || f.status === "failed")}
          onClick={handleSubmit}
        >
          <UploadCloud className="h-3.5 w-3.5" />
          {submitting ? "Uploading..." : `Upload ${files.length || ""}`.trim()}
        </Button>
      </div>

      {!uploadAvailable && <p role="status" className="text-sm text-muted-foreground">Image uploads require a configured, supported storage provider.</p>}

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-2.5 text-destructive">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {error}
        </div>
      )}

      {files.length > 0 && (
        <ul className="space-y-1.5">
          {files.map((entry, index) => (
            <li
              key={`${entry.file.name}-${index}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-2.5 py-1.5"
            >
              <span className="flex min-w-0 items-center gap-2">
                {entry.status === "registered" && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-primary" />}
                {entry.status === "processing" && <Clock className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />}
                {entry.status === "duplicate" && <Layers className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />}
                {(entry.status === "failed" || entry.status === "queued" || entry.status === "uploading") && (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                )}
                <span className="truncate font-mono text-[11px]">{entry.file.name}</span>
                {entry.status === "registered" && entry.asset && (
                  <span className="shrink-0 text-[10px] text-muted-foreground">{entry.asset.id}</span>
                )}
              </span>
              <span className="flex shrink-0 items-center gap-2">
                {entry.message && (
                  <span
                    className={`max-w-[280px] truncate text-[11px] ${
                      entry.status === "failed" ? "text-destructive" : "text-muted-foreground"
                    }`}
                    title={entry.message}
                  >
                    {entry.message}
                  </span>
                )}
                {entry.status === "duplicate" && entry.existingAsset && (
                  <Button
                    variant="secondary"
                    size="sm"
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      patchFile(index, { status: "registered", asset: entry.existingAsset, message: "Reusing the existing asset." });
                      onAsset?.(entry.existingAsset as UploadedAssetSummary);
                    }}
                  >
                    Use Existing
                  </Button>
                )}
                {(entry.status === "failed" || entry.status === "processing") && (
                  <Button
                    variant="outline"
                    size="sm"
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      // Queue the file for retry; handleSubmit will process it with the submission lock
                      patchFile(index, { status: "queued", autoRetriesLeft: AUTO_PENDING_RETRIES });
                    }}
                  >
                    Retry
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      {registeredCount > 0 && (
        <p className="text-[11px] text-muted-foreground">
          {registeredCount} image{registeredCount === 1 ? "" : "s"} registered. Add them to a room gallery and
          publish to make them visible to guests; uploads never publish directly.
        </p>
      )}
    </div>
  );
}
