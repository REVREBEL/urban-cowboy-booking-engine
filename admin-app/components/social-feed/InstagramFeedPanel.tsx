"use client";

/**
 * COW-160 — Social Feed (Instagram posts) editor.
 *
 * Property-scoped curated feed. The list and form are driven by the Worker's
 * admin API; slug/shortcode uniqueness, media identity, sanitization and
 * publication are enforced server-side. This panel only owns presentation and
 * input shape.
 */
import * as React from "react";
import type { DashboardApi } from "../../../src/dashboard/api.ts";
import {
  classifyInstagramUrl,
  type InstagramMediaType,
} from "../../../src/lib/instagram.ts";
import { useAdminProperty } from "../../lib/property-context.tsx";
import { createAdminDashboardApi } from "../../lib/dashboard-api.ts";
import { Button } from "../ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../ui/card.tsx";
import {
  MediaAssetPicker,
} from "../media/media-asset-picker.tsx";
import { NativeSelect } from "../ui/native-select.tsx";
import { Input } from "../ui/input.tsx";
import { Textarea } from "../ui/textarea.tsx";


const INPUT_CLASS =
  "w-full";

type PostStatus = "draft" | "published" | "archived";
type StatusFilter = PostStatus | "all";
type MediaFilter = InstagramMediaType | "all";

interface FeedPost {
  id: string;
  locationId: string;
  name: string;
  slug: string;
  mediaType: InstagramMediaType;
  caption: string | null;
  captionRichText: string | null;
  instagramUrl: string;
  shortcode: string;
  instagramUsername: string;
  imageAssetId: string | null;
  imageUrl: string | null;
  sortOrder: number;
  status: PostStatus;
  publishedAt: string | null;
}

const EMPTY_FORM: FeedPost = {
  id: "",
  locationId: "",
  name: "",
  slug: "",
  mediaType: "unknown",
  caption: null,
  captionRichText: null,
  instagramUrl: "",
  shortcode: "",
  instagramUsername: "",
  imageAssetId: null,
  imageUrl: null,
  sortOrder: 0,
  status: "draft",
  publishedAt: null,
};

const pick = (row: Record<string, unknown> | undefined, camel: string, snake: string): unknown =>
  row?.[camel] ?? row?.[snake];

function normalizePost(row: Record<string, unknown>): FeedPost {
  const rawType = String(pick(row, "mediaType", "media_type") ?? "unknown");
  const rawStatus = String(pick(row, "status", "status") ?? "draft");
  return {
    id: String(pick(row, "id", "id") ?? ""),
    locationId: String(pick(row, "locationId", "location_id") ?? ""),
    name: String(pick(row, "name", "name") ?? ""),
    slug: String(pick(row, "slug", "slug") ?? ""),
    mediaType: (["post", "reel", "unknown"].includes(rawType) ? rawType : "unknown") as InstagramMediaType,
    caption: (pick(row, "caption", "caption") as string | null) ?? null,
    captionRichText: (pick(row, "captionRichText", "caption_rich_text") as string | null) ?? null,
    instagramUrl: String(pick(row, "instagramUrl", "instagram_url") ?? ""),
    shortcode: String(pick(row, "shortcode", "shortcode") ?? ""),
    instagramUsername: String(pick(row, "instagramUsername", "instagram_username") ?? ""),
    imageAssetId: (pick(row, "imageAssetId", "image_asset_id") as string | null) ?? null,
    imageUrl: (pick(row, "imageUrl", "image_url") as string | null) ?? null,
    sortOrder: Number(pick(row, "sortOrder", "sort_order") ?? 0),
    status: (["draft", "published", "archived"].includes(rawStatus) ? rawStatus : "draft") as PostStatus,
    publishedAt: (pick(row, "publishedAt", "published_at") as string | null) ?? null,
  };
}

function StatusBadge({ status }: { status: PostStatus }) {
  const tone = status === "published"
    ? "bg-emerald-500/15 text-emerald-700"
    : status === "archived"
      ? "bg-muted text-muted-foreground"
      : "bg-amber-500/15 text-amber-700";
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${tone}`}>
      {status}
    </span>
  );
}

export function InstagramFeedPanel({ api: externalApi }: { api?: DashboardApi }) {
  const { currentProperty, properties } = useAdminProperty();
  const defaultApi = React.useMemo(
    () =>
      createAdminDashboardApi({
        locationId: currentProperty.isPortfolio ? undefined : currentProperty.id,
      }),
    [currentProperty.id, currentProperty.isPortfolio],
  );
  const api = externalApi ?? defaultApi;
  const propertyOptions = React.useMemo(
    () => properties.filter((property) => !property.isPortfolio && property.id),
    [properties],
  );
  const scopedPropertyId = currentProperty.isPortfolio ? "" : currentProperty.id;

  const [posts, setPosts] = React.useState<FeedPost[]>([]);
  const [filterLocation, setFilterLocation] = React.useState(scopedPropertyId);
  const [filterMedia, setFilterMedia] = React.useState<MediaFilter>("all");
  const [filterStatus, setFilterStatus] = React.useState<StatusFilter>("all");
  const [search, setSearch] = React.useState("");
  const [form, setForm] = React.useState<FeedPost>({
    ...EMPTY_FORM,
    locationId: scopedPropertyId || propertyOptions[0]?.id || "",
  });
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (scopedPropertyId) {
      setFilterLocation(scopedPropertyId);
      setForm((current) => ({ ...current, locationId: scopedPropertyId }));
    }
  }, [scopedPropertyId]);

  const load = React.useCallback(async () => {
    setError(null);
    try {
      const params: Record<string, string | number | undefined> = {};
      if (filterLocation) params.location = filterLocation;
      if (filterMedia !== "all") params.mediaType = filterMedia;
      if (filterStatus !== "all") params.status = filterStatus;
      if (search.trim()) params.q = search.trim();
      const result = await api.get<{ posts?: Record<string, unknown>[] }>(
        "/api/admin/instagram-posts",
        params,
      );
      setPosts((result?.posts ?? []).map(normalizePost));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [api, filterLocation, filterMedia, filterStatus, search]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const update = <K extends keyof FeedPost>(key: K, value: FeedPost[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const selectPost = (post: FeedPost) => {
    setForm({ ...post });
    setMessage(null);
    setError(null);
  };

  const clearSelection = () => {
    setForm({
      ...EMPTY_FORM,
      locationId: filterLocation || scopedPropertyId || propertyOptions[0]?.id || "",
    });
    setMessage(null);
    setError(null);
  };

  const onPermalinkChange = (value: string) => {
    const derived = classifyInstagramUrl(value);
    setForm((current) => ({
      ...current,
      instagramUrl: value,
      shortcode: current.shortcode || derived.shortcode || "",
      mediaType: current.mediaType !== "unknown" ? current.mediaType : derived.mediaType,
    }));
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const payload = {
        locationId: form.locationId,
        name: form.name,
        slug: form.slug,
        mediaType: form.mediaType,
        caption: form.caption || null,
        captionRichText: form.captionRichText || null,
        instagramUrl: form.instagramUrl,
        shortcode: form.shortcode,
        instagramUsername: form.instagramUsername,
        imageAssetId: form.imageAssetId || null,
        imageUrl: form.imageUrl || null,
        sortOrder: form.sortOrder,
      };
      const result = form.id
        ? await api.put<{ post?: Record<string, unknown> }>(`/api/admin/instagram-posts/${form.id}`, payload)
        : await api.post<{ post?: Record<string, unknown> }>("/api/admin/instagram-posts", payload);
      if (result?.post) selectPost(normalizePost(result.post));
      setMessage(form.id ? "Post updated." : "Post created.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const changeStatus = async (status: PostStatus) => {
    if (!form.id) return;
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const result = await api.post<{ post?: Record<string, unknown> }>(
        `/api/admin/instagram-posts/${form.id}/status`,
        { status },
      );
      if (result?.post) selectPost(normalizePost(result.post));
      setMessage(`Post ${status}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!form.id) return;
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      await api.del(`/api/admin/instagram-posts/${form.id}`);
      clearSelection();
      setMessage("Post deleted.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base font-semibold">Social Feed</CardTitle>
          <CardDescription className="text-xs">
            Curated Instagram posts scoped to a property. Slug and shortcode are
            unique per property; only published posts reach guests.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Property</span>
              <NativeSelect
                aria-label="Filter by property"
                className={INPUT_CLASS}
                value={filterLocation}
                onChange={(event) => setFilterLocation(event.target.value)}
                disabled={Boolean(scopedPropertyId)}
              >
                <option value="">All properties</option>
                {propertyOptions.map((property) => (
                  <option key={property.id} value={property.id}>{property.name}</option>
                ))}
              </NativeSelect>
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Media type</span>
              <NativeSelect
                aria-label="Filter by media type"
                className={INPUT_CLASS}
                value={filterMedia}
                onChange={(event) => setFilterMedia(event.target.value as MediaFilter)}
              >
                <option value="all">All types</option>
                <option value="post">Post</option>
                <option value="reel">Reel</option>
                <option value="unknown">Unknown</option>
              </NativeSelect>
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Status</span>
              <NativeSelect
                aria-label="Filter by status"
                className={INPUT_CLASS}
                value={filterStatus}
                onChange={(event) => setFilterStatus(event.target.value as StatusFilter)}
              >
                <option value="all">All statuses</option>
                <option value="draft">Draft</option>
                <option value="published">Published</option>
                <option value="archived">Archived</option>
              </NativeSelect>
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Search</span>
              <Input
                aria-label="Search posts"
                className={INPUT_CLASS}
                placeholder="Name, slug or shortcode"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
          </div>

          {posts.length === 0 ? (
            <p role="status" className="rounded-md bg-muted/40 p-3 text-xs text-muted-foreground">
              No posts match these filters.
            </p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {posts.map((post) => (
                <li key={post.id}>
                  <button
                    type="button"
                    onClick={() => selectPost(post)}
                    aria-pressed={form.id === post.id}
                    className={`flex w-full flex-col gap-1.5 rounded-lg border p-3 text-left transition-colors ${
                      form.id === post.id ? "border-primary bg-primary/5" : "border-border hover:bg-muted/40"
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold">{post.name}</span>
                      <StatusBadge status={post.status} />
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono">{post.shortcode}</span>
                      <span className="rounded bg-muted px-1.5 py-0.5 uppercase">{post.mediaType}</span>
                      <span className="font-mono">#{post.sortOrder}</span>
                    </span>
                    <span className="truncate text-[11px] text-muted-foreground">
                      {post.caption || post.captionRichText || post.instagramUrl}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base font-semibold">
            {form.id ? "Edit post" : "New post"}
          </CardTitle>
          <CardDescription className="text-xs">
            The shortcode and media classification are derived from the permalink
            unless you set them explicitly.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(event) => void handleSave(event)} className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Property</span>
              <NativeSelect
                aria-label="Post property"
                className={INPUT_CLASS}
                value={form.locationId}
                onChange={(event) => update("locationId", event.target.value)}
                required
                disabled={Boolean(form.id) || Boolean(scopedPropertyId)}
              >
                <option value="">Select a property</option>
                {propertyOptions.map((property) => (
                  <option key={property.id} value={property.id}>{property.name}</option>
                ))}
              </NativeSelect>
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Name</span>
              <Input
                aria-label="Post name"
                className={INPUT_CLASS}
                value={form.name}
                onChange={(event) => update("name", event.target.value)}
                required
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Slug</span>
              <Input
                aria-label="Post slug"
                className={INPUT_CLASS}
                value={form.slug}
                onChange={(event) => update("slug", event.target.value)}
                required
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Instagram permalink</span>
              <Input
                aria-label="Instagram permalink"
                className={INPUT_CLASS}
                value={form.instagramUrl}
                onChange={(event) => onPermalinkChange(event.target.value)}
                placeholder="https://www.instagram.com/urbancowboylodge/p/..."
                required
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Shortcode</span>
              <Input
                aria-label="Shortcode"
                className={INPUT_CLASS}
                value={form.shortcode}
                onChange={(event) => update("shortcode", event.target.value)}
                required
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Media type</span>
              <NativeSelect
                aria-label="Media type"
                className={INPUT_CLASS}
                value={form.mediaType}
                onChange={(event) => update("mediaType", event.target.value as InstagramMediaType)}
              >
                <option value="unknown">Unknown</option>
                <option value="post">Post</option>
                <option value="reel">Reel</option>
              </NativeSelect>
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Instagram username</span>
              <Input
                aria-label="Instagram username"
                className={INPUT_CLASS}
                value={form.instagramUsername}
                onChange={(event) => update("instagramUsername", event.target.value)}
                required
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Sort order</span>
              <Input
                aria-label="Sort order"
                type="number"
                min={0}
                className={INPUT_CLASS}
                value={form.sortOrder}
                onChange={(event) => update("sortOrder", Number(event.target.value))}
              />
            </label>
            <label className="grid gap-1 text-xs sm:col-span-2">
              <span className="font-medium">Caption (plain text)</span>
              <Textarea
                aria-label="Caption"
                className={INPUT_CLASS}
                rows={3}
                value={form.caption ?? ""}
                onChange={(event) => update("caption", event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-xs sm:col-span-2">
              <span className="font-medium">Caption (rich text)</span>
              <Textarea
                aria-label="Rich caption"
                className={INPUT_CLASS}
                rows={3}
                value={form.captionRichText ?? ""}
                onChange={(event) => update("captionRichText", event.target.value)}
                placeholder="<p>Sanitized on save and again on guest output.</p>"
              />
            </label>
            <div className="grid gap-1 text-xs sm:col-span-2">
              <span className="font-medium">Hosted image (same-tenant media asset)</span>
              <div className="flex flex-wrap items-center gap-2">
                <MediaAssetPicker
                  api={api}
                  value={form.imageAssetId}
                  locationId={form.locationId}
                  kind="image"
                  title="Select hosted image"
                  showPlacementOverrides={false}
                  trigger={<Button type="button" size="sm" variant="outline">Choose media</Button>}
                  onSelect={(asset) => update("imageAssetId", asset.id)}
                />
                <span className="truncate font-mono text-[11px] text-muted-foreground">
                  {form.imageAssetId || "No media asset selected"}
                </span>
                {form.imageAssetId && (
                  <Button type="button" size="sm" variant="ghost" onClick={() => update("imageAssetId", null)}>
                    Clear
                  </Button>
                )}
              </div>
            </div>
            <label className="grid gap-1 text-xs sm:col-span-2">
              <span className="font-medium">Original Instagram image URL (source reference)</span>
              <Input
                aria-label="Original Instagram image URL"
                className={INPUT_CLASS}
                value={form.imageUrl ?? ""}
                onChange={(event) => update("imageUrl", event.target.value || null)}
                placeholder="https://... (kept separate from the hosted asset)"
              />
            </label>
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
              <Button type="submit" size="sm" disabled={busy || !form.locationId}>
                {form.id ? "Save post" : "Create post"}
              </Button>
              {form.id && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy || form.status === "published"}
                    onClick={() => void changeStatus("published")}
                  >
                    Publish
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy || form.status === "draft"}
                    onClick={() => void changeStatus("draft")}
                  >
                    Unpublish
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy || form.status === "archived"}
                    onClick={() => void changeStatus("archived")}
                  >
                    Archive
                  </Button>
                  <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => void handleDelete()}>
                    Delete
                  </Button>
                </>
              )}
              <Button type="button" size="sm" variant="ghost" onClick={clearSelection}>
                Clear form
              </Button>
              {message && <span role="status" className="text-xs text-emerald-600">{message}</span>}
              {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
