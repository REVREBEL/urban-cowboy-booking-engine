import type { EditorialEntityLinkInput } from "../types/editor-contracts.ts";
// COW-37 centralized dashboard API client.
//
// One place builds /api URLs and turns failed responses into typed errors.
// Protected Worker routes use Cloudflare Access (COW-31): the browser sends the
// Access cookie on same-origin requests and Cloudflare injects the verified JWT
// header before the request reaches the Worker. No Supabase token is forwarded
// here; that token authorizes Supabase data only.

export const DASHBOARD_TENANT = "urban-cowboy";

export type DashboardModule = "events" | "add-ons" | "offers" | "upgrades";

export class DashboardApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly data: any;

  constructor(message: string, status: number, code: string | null = null, data: any = null) {
    super(message);
    this.name = "DashboardApiError";
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export interface DashboardApiOptions {
  fetchImpl?: typeof fetch;
  locationId?: string;
}

// Bound every dashboard network call so a stalled connection rejects into the
// panel's existing error/retry state instead of leaving it loading forever.
const REQUEST_TIMEOUT_MS = 10_000;
// Multipart uploads carry multi-megabyte binaries; match the maximum proxy
// timeout (admin API_REQUEST_TIMEOUT_MS, 1-60s) so the client does not cut a
// large upload the proxy would have accepted.
const UPLOAD_TIMEOUT_MS = 60_000;

interface DeadlineSignal {
  signal: AbortSignal;
  /** Release timers and listeners once the fetch settles. */
  dispose: () => void;
}

/**
 * Combine the deadline with the caller's signal. A runtime can have timeout()
 * but not any(), so composition must not depend on any() being present or the
 * caller's cancellation would be silently dropped.
 */
function requestSignal(existing?: AbortSignal | null, timeoutMs: number = REQUEST_TIMEOUT_MS): DeadlineSignal {
  if (typeof AbortSignal.timeout === "function" && typeof AbortSignal.any === "function") {
    const deadline = AbortSignal.timeout(timeoutMs);
    return {
      signal: AbortSignal.any(existing ? [existing, deadline] : [deadline]),
      dispose: () => {},
    };
  }

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let deadline: AbortSignal | undefined;
  if (typeof AbortSignal.timeout === "function") {
    deadline = AbortSignal.timeout(timeoutMs);
  } else {
    timer = setTimeout(() => controller.abort(), timeoutMs);
  }

  const abortFromDeadline = () => controller.abort(deadline?.reason);
  if (deadline) {
    if (deadline.aborted) abortFromDeadline();
    else deadline.addEventListener("abort", abortFromDeadline, { once: true });
  }
  const abortFromCaller = () => controller.abort(existing?.reason);
  if (existing) {
    if (existing.aborted) abortFromCaller();
    else existing.addEventListener("abort", abortFromCaller, { once: true });
  }

  return {
    signal: controller.signal,
    dispose: () => {
      if (timer) clearTimeout(timer);
      deadline?.removeEventListener("abort", abortFromDeadline);
      existing?.removeEventListener("abort", abortFromCaller);
    },
  };
}

export interface DashboardApi {
  get<T>(path: string, params?: Record<string, string | number | undefined>, init?: RequestInit): Promise<T>;
  post<T>(path: string, body: unknown): Promise<T>;
  put<T>(path: string, body: unknown): Promise<T>;
  patch<T>(path: string, body: unknown): Promise<T>;
  delete<T>(path: string): Promise<T>;
  del<T>(path: string): Promise<T>;
  getD1Module<T>(module: DashboardModule, tenant?: string): Promise<T[]>;
  getContentItems<T>(kind?: string, tenant?: string, location?: string): Promise<T[]>;
  getAdminRooms<T>(): Promise<T[]>;
  getRoomGallery<T>(roomId: string): Promise<T>;
  /** COW-84 durable hotspot editor; writes are COW-34 revisioned and admin-scoped. */
  getRoomHotspots<T>(roomId: string): Promise<T>;
  createRoomHotspot<T>(roomId: string, input: unknown): Promise<T>;
  updateRoomHotspot<T>(roomId: string, mappingId: string, input: unknown): Promise<T>;
  deleteRoomHotspot<T>(roomId: string, mappingId: string, input: unknown): Promise<T>;
  planHotspotReplacement<T>(roomId: string, input: unknown): Promise<T>;
  applyHotspotReplacement<T>(roomId: string, input: unknown): Promise<T>;
  publishRoomHotspots<T>(roomId: string, input: unknown): Promise<T>;
  rollbackRoomHotspots<T>(roomId: string, input: unknown): Promise<T>;
  /** COW-84 image catalog for linking room gallery photos. */
  getAdminMedia<T>(params?: Record<string, string | number | undefined>): Promise<T[]>;
  getAdminMediaPage<T>(params?: Record<string, string | number | undefined>): Promise<{
    items: T[];
    nextCursor: string | null;
    hasMore: boolean;
  }>;
  getAdminMediaItem<T>(mediaId: string): Promise<T>;
  createAdminMedia<T>(input: unknown): Promise<T>;
  /** COW-186: multipart Squarespace image upload (one file per call from the UI). */
  saveEventWithImage?<T>(eventId: string | null, formData: FormData): Promise<T>;
  uploadAdminMediaForm<T>(formData: FormData): Promise<T>;
  replaceAdminMediaVersion<T>(mediaId: string, input: unknown): Promise<T>;
  setAdminMediaPlacement<T>(mediaId: string, input: unknown): Promise<T>;
  retireAdminMedia<T>(mediaId: string, input?: unknown): Promise<T>;
  linkAdminMediaAlias<T>(mediaId: string, input: unknown): Promise<T>;
  /** COW-73 amenity admin reads and the shared COW-38 editor writes. */
  getAdminAmenities<T>(): Promise<T[]>;
  getRoomAmenities<T>(roomId: string): Promise<T>;
  getEditorItem<T>(itemId: string): Promise<T>;
  createEditorItem<T>(input: {
    kind: string;
    slug: string;
    payload: unknown;
    locationId?: string | null;
    entityLink?: EditorialEntityLinkInput;
    groupName?: string | null;
    portalName?: string | null;
  }): Promise<T>;
  saveEditorDraft<T>(itemId: string, input: { payload: unknown; expectedRevisionId: string }): Promise<T>;
  publishEditorItem<T>(itemId: string): Promise<T>;
  rollbackEditorItem<T>(itemId: string, revisionId: string): Promise<T>;
}

function errorFrom(status: number, text: string): DashboardApiError {
  let code: string | null = null;
  let message = `Request failed with ${status}`;
  let data: any = null;
  try {
    const body: unknown = JSON.parse(text);
    if (body && typeof body === "object") {
      data = body;
      const record = body as { error?: unknown; message?: unknown };
      if (typeof record.error === "string") code = record.error;
      if (typeof record.message === "string") message = record.message;
      else if (code) message = code;
    }
  } catch {
    if (text.trim()) message = text.trim().slice(0, 300);
  }
  return new DashboardApiError(message, status, code, data);
}

export function createDashboardApi(options: DashboardApiOptions = {}): DashboardApi {
  const doFetch = options.fetchImpl ?? fetch;
  const scopedLocation = options.locationId && options.locationId !== "all" ? options.locationId : undefined;

  function scopedPath(path: string): string {
    if (!scopedLocation) return path;
    const url = new URL(path, "https://dashboard.invalid");
    for (const key of ["location", "location_id", "locationId"]) {
      if (url.searchParams.has(key) && url.searchParams.get(key) !== scopedLocation) throw new Error("Conflicting property scope");
      url.searchParams.delete(key);
    }
    url.searchParams.set("location", scopedLocation);
    return url.pathname + url.search;
  }

  async function get<T>(
    path: string,
    params: Record<string, string | number | undefined> = {},
    init: RequestInit = {},
  ): Promise<T> {
    if (!path.startsWith("/api/")) throw new Error("Dashboard API paths must start with /api/");
    const query = new URLSearchParams();
    const effectiveParams = { ...params };
    if (scopedLocation && effectiveParams.location === undefined && effectiveParams.location_id === undefined) {
      effectiveParams.location = scopedLocation;
    }
    for (const [key, value] of Object.entries(effectiveParams)) {
      if (value !== undefined && value !== "") query.set(key, String(value));
    }
    const search = query.toString();
    const requestPath = scopedPath(search ? `${path}?${search}` : path);
    const headers = new Headers(init.headers);
    headers.set("accept", "application/json");
    // Same-origin credentials carry the Access cookie. Workers verify the JWT
    // that Cloudflare injects; the dashboard never fabricates that header.
    const timed = requestSignal(init.signal);
    try {
      const response = await doFetch(requestPath, {
        ...init,
        headers,
        credentials: "same-origin",
        signal: timed.signal,
      });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw errorFrom(response.status, text);
      }
      return (await response.json()) as T;
    } finally {
      timed.dispose();
    }
  }

  async function post<T>(path: string, body: unknown): Promise<T> {
    if (!path.startsWith("/api/")) throw new Error("Dashboard API paths must start with /api/");
    const timed = requestSignal();
    try {
      const response = await doFetch(scopedPath(path), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        signal: timed.signal,
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw errorFrom(response.status, text);
      }
      return (await response.json()) as T;
    } finally {
      timed.dispose();
    }
  }

  /**
   * COW-186 multipart upload. The browser sets the Content-Type (with the
   * multipart boundary); passing it manually would corrupt the request body.
   * Uploads may carry multi-megabyte binaries, so the client deadline is the
   * maximum proxy timeout (API_REQUEST_TIMEOUT_MS allows 1-60s) instead of the
   * standard JSON request timeout.
   */
  async function postForm<T>(path: string, formData: FormData): Promise<T> {
    if (!path.startsWith("/api/")) throw new Error("Dashboard API paths must start with /api/");
    const timed = requestSignal(null, UPLOAD_TIMEOUT_MS);
    try {
      const response = await doFetch(scopedPath(path), {
        method: "POST",
        credentials: "same-origin",
        signal: timed.signal,
        body: formData,
      });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw errorFrom(response.status, text);
      }
      return (await response.json()) as T;
    } finally {
      timed.dispose();
    }
  }

  async function put<T>(path: string, body: unknown): Promise<T> {
    if (!path.startsWith("/api/")) throw new Error("Dashboard API paths must start with /api/");
    const timed = requestSignal();
    try {
      const response = await doFetch(scopedPath(path), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        signal: timed.signal,
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw errorFrom(response.status, text);
      }
      return (await response.json()) as T;
    } finally {
      timed.dispose();
    }
  }

  async function patch<T>(path: string, body: unknown): Promise<T> {
    if (!path.startsWith("/api/")) throw new Error("Dashboard API paths must start with /api/");
    const timed = requestSignal();
    try {
      const response = await doFetch(scopedPath(path), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        signal: timed.signal,
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw errorFrom(response.status, text);
      }
      return (await response.json()) as T;
    } finally {
      timed.dispose();
    }
  }

  async function del<T>(path: string, body?: unknown): Promise<T> {
    if (!path.startsWith("/api/")) throw new Error("Dashboard API paths must start with /api/");
    const timed = requestSignal();
    try {
      const response = await doFetch(scopedPath(path), {
        method: "DELETE",
        credentials: "same-origin",
        signal: timed.signal,
        ...(body === undefined
          ? {}
          : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw errorFrom(response.status, text);
      }
      return (await response.json()) as T;
    } finally {
      timed.dispose();
    }
  }

  return {
    get,
    post,
    put,
    patch,
    delete: del,
    del,
    async getD1Module<T>(module: DashboardModule, tenant = DASHBOARD_TENANT): Promise<T[]> {
      // Only add-ons has a dedicated /api/d1 route. events, offers and upgrades
      // are served by /api/content/<module> in worker/index.ts.
      const path = module === "add-ons" ? "/api/d1/add-ons" : `/api/content/${module}`;
      const data = await get<{ items?: T[] }>(path, { tenant });
      return data.items ?? [];
    },
    async getContentItems<T>(kind?: string, tenant = DASHBOARD_TENANT, location?: string): Promise<T[]> {
      const data = await get<{ items?: T[] }>("/api/content/items", { tenant, kind, location });
      return data.items ?? [];
    },
    async getAdminRooms<T>(): Promise<T[]> {
      const data = await get<{ items?: T[] }>("/api/admin/rooms");
      return data.items ?? [];
    },
    async getRoomGallery<T>(roomId: string): Promise<T> {
      return get<T>(`/api/admin/rooms/${encodeURIComponent(roomId)}/photos`);
    },
    async getRoomHotspots<T>(roomId: string): Promise<T> {
      return get<T>(`/api/admin/rooms/${encodeURIComponent(roomId)}/hotspots`);
    },
    async createRoomHotspot<T>(roomId: string, input: unknown): Promise<T> {
      return post<T>(`/api/admin/rooms/${encodeURIComponent(roomId)}/hotspots`, input);
    },
    async updateRoomHotspot<T>(roomId: string, mappingId: string, input: unknown): Promise<T> {
      return patch<T>(
        `/api/admin/rooms/${encodeURIComponent(roomId)}/hotspots/${encodeURIComponent(mappingId)}`,
        input,
      );
    },
    async deleteRoomHotspot<T>(roomId: string, mappingId: string, input: unknown): Promise<T> {
      return del<T>(
        `/api/admin/rooms/${encodeURIComponent(roomId)}/hotspots/${encodeURIComponent(mappingId)}`,
        input,
      );
    },
    async planHotspotReplacement<T>(roomId: string, input: unknown): Promise<T> {
      return post<T>(`/api/admin/rooms/${encodeURIComponent(roomId)}/hotspots/plan`, input);
    },
    async applyHotspotReplacement<T>(roomId: string, input: unknown): Promise<T> {
      return post<T>(`/api/admin/rooms/${encodeURIComponent(roomId)}/hotspots/apply`, input);
    },
    async publishRoomHotspots<T>(roomId: string, input: unknown): Promise<T> {
      return post<T>(`/api/admin/rooms/${encodeURIComponent(roomId)}/hotspots/publish`, input);
    },
    async rollbackRoomHotspots<T>(roomId: string, input: unknown): Promise<T> {
      return post<T>(`/api/admin/rooms/${encodeURIComponent(roomId)}/hotspots/rollback`, input);
    },
    async getAdminMedia<T>(params?: Record<string, string | number | undefined>): Promise<T[]> {
      const data = await get<{ items?: T[] }>("/api/admin/media", params);
      return data.items ?? [];
    },
    async getAdminMediaPage<T>(params?: Record<string, string | number | undefined>): Promise<{
      items: T[];
      nextCursor: string | null;
      hasMore: boolean;
    }> {
      const data = await get<{ items?: T[]; nextCursor?: string | null; hasMore?: boolean }>(
        "/api/admin/media",
        params,
      );
      return {
        items: data.items ?? [],
        nextCursor: data.nextCursor ?? null,
        hasMore: data.hasMore === true,
      };
    },
    async getAdminMediaItem<T>(mediaId: string): Promise<T> {
      return get<T>(`/api/admin/media/${encodeURIComponent(mediaId)}`);
    },
    async createAdminMedia<T>(input: unknown): Promise<T> {
      return post<T>("/api/admin/media", input);
    },
    async saveEventWithImage<T>(eventId: string | null, formData: FormData): Promise<T> {
      return postForm<T>(eventId ? `/api/admin/events/${encodeURIComponent(eventId)}` : "/api/admin/events", formData);
    },
    async uploadAdminMediaForm<T>(formData: FormData): Promise<T> {
      return postForm<T>("/api/admin/media/upload", formData);
    },
    async replaceAdminMediaVersion<T>(mediaId: string, input: unknown): Promise<T> {
      return post<T>(`/api/admin/media/${encodeURIComponent(mediaId)}/replace`, input);
    },
    async setAdminMediaPlacement<T>(mediaId: string, input: unknown): Promise<T> {
      return post<T>(`/api/admin/media/${encodeURIComponent(mediaId)}/placements`, input);
    },
    async retireAdminMedia<T>(mediaId: string, input: unknown = {}): Promise<T> {
      return post<T>(`/api/admin/media/${encodeURIComponent(mediaId)}/retire`, input);
    },
    async linkAdminMediaAlias<T>(mediaId: string, input: unknown): Promise<T> {
      return post<T>(`/api/admin/media/${encodeURIComponent(mediaId)}/aliases`, input);
    },
    async getAdminAmenities<T>(): Promise<T[]> {
      const data = await get<{ items: T[] }>("/api/admin/amenities-features");
      if (!Array.isArray(data.items)) throw new Error("Invalid amenity catalog response");
      return data.items;
    },
    async getRoomAmenities<T>(roomId: string): Promise<T> {
      return get<T>(`/api/admin/rooms/${encodeURIComponent(roomId)}/amenities`);
    },
    async getEditorItem<T>(itemId: string): Promise<T> {
      return get<T>(`/api/content/editor/items/${encodeURIComponent(itemId)}`);
    },
    async createEditorItem<T>(input: {
      kind: string;
      slug: string;
      payload: unknown;
      locationId?: string | null;
      entityLink?: EditorialEntityLinkInput;
      groupName?: string | null;
      portalName?: string | null;
    }): Promise<T> {
      return post<T>("/api/content/editor/items", input);
    },
    async saveEditorDraft<T>(
      itemId: string,
      input: { payload: unknown; expectedRevisionId: string },
    ): Promise<T> {
      return patch<T>(`/api/content/editor/items/${encodeURIComponent(itemId)}`, input);
    },
    async publishEditorItem<T>(itemId: string): Promise<T> {
      return post<T>(`/api/content/editor/items/${encodeURIComponent(itemId)}/publish`, {});
    },
    async rollbackEditorItem<T>(itemId: string, revisionId: string): Promise<T> {
      return post<T>(`/api/content/editor/items/${encodeURIComponent(itemId)}/rollback`, { revisionId });
    },
  };
}
