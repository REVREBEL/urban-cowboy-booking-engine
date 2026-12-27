/** Events module endpoints (COW-40, COW-161): editor preview, admin CRUD, and scoped occurrences. */

import type { Env } from "./mews/_lib.ts";
import {
  authorizePortfolioRequest,
  authorizePortfolioFilteredRequest,
  authorizeScopedRequest,
  isPropertyAuthorized,
  requestedProperty,
  type Principal,
} from "./auth.ts";
import {
  EVENT_TIME_ZONE,
  type EventSchedule,
  type EventOccurrence,
  type WebflowEventFields,
} from "../src/types/event-contracts.ts";
import {
  eventContentPayloadSchema,
} from "../src/types/editor-contracts.ts";
import {
  eventsForStay,
  expandEventOccurrences,
  parseRecurrenceRule,
  parseVenue,
  toEventSchedule,
} from "../src/lib/event-recurrence.ts";

export type EventCtx = { request: Request; env: Env; waitUntil: (promise: Promise<unknown>) => void };
export type EventAuthorize = (request: Request, env: Env, role: "admin" | "viewer") => Promise<Principal | Response>;

const NO_STORE: Record<string, string> = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store, private",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: NO_STORE });
const isTrue = (value: string | boolean | undefined): boolean =>
  value === true || String(value ?? "").toLowerCase() === "true";
const isDate = (value: string | null | undefined): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** Admin preview of a draft event: expands the schedule without publishing. */
export async function eventPreview(
  ctx: EventCtx,
  authorize: EventAuthorize = authorizePortfolioRequest,
): Promise<Response> {
  const principal = await authorize(ctx.request, ctx.env, "admin");
  if (principal instanceof Response) return principal;
  let body: { fields?: WebflowEventFields; from?: string; to?: string };
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_input" }, 400);
  }
  const fields = body.fields;
  const from = body.from;
  const to = body.to;
  if (!fields || typeof fields !== "object" || !isDate(from) || !isDate(to)) {
    return json({ error: "invalid_input" }, 400);
  }
  const anchor = fields["recurring-start"] || fields.datetime;
  if (!anchor || Number.isNaN(Date.parse(anchor))) {
    return json({ error: "missing_start" }, 400);
  }
  const venue = parseVenue(fields);
  const schedule: EventSchedule = {
    id: fields.id ?? "preview",
    title: fields.name ?? "Untitled event",
    timeZone: EVENT_TIME_ZONE,
    startsAt: anchor,
    endsAt: fields["datetime-end"] || null,
    recurrenceRule: parseRecurrenceRule(fields),
    displayFlag: true,
    venue: venue.venue,
    venueType: venue.venueType,
    adultsOnly: isTrue(fields["adults-only-21"]),
  };
  return json({
    schedule,
    occurrences: expandEventOccurrences(schedule, from, to),
    note: "Schedule preview only; availability and pricing come from Mews at booking time.",
  });
}

/** Venue references for the calendar editor: onsite buildings and outlet records. */
export async function eventVenues(
  ctx: EventCtx,
  authorize: EventAuthorize = authorizePortfolioRequest,
): Promise<Response> {
  const principal = await authorize(ctx.request, ctx.env, "admin");
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const buildings = await db.prepare(
    "SELECT id, name FROM buildings WHERE tenant_id = ?1 ORDER BY name, id",
  ).bind(principal.tenantId).all();

  // Prefer canonical outlets table, fallback to legacy content_items
  let outlets: { results?: any[] } = await db.prepare(
    "SELECT id, COALESCE(name, slug) AS slug FROM outlets WHERE tenant_id = ?1 AND status = 'published' ORDER BY slug, id",
  ).bind(principal.tenantId).all().catch(() => ({ results: [] }));

  if (!outlets.results?.length) {
    outlets = await db.prepare(
      "SELECT id, slug FROM content_items WHERE tenant_id = ?1 AND kind = 'outlet' AND status = 'published' ORDER BY slug, id",
    ).bind(principal.tenantId).all().catch(() => ({ results: [] }));
  }

  return json({
    onsite: (buildings.results ?? []).map((row: any) => ({ id: row.id, name: row.name, type: "onsite" as const })),
    outlets: (outlets.results ?? []).map((row: any) => ({ id: row.id, name: row.slug, type: "offsite" as const })),
  });
}

/** Published event occurrences in a local date range, scoped by tenant/location. */
export async function eventOccurrences(
  ctx: EventCtx,
  authorize: EventAuthorize = authorizePortfolioFilteredRequest,
): Promise<Response> {
  const principal = await authorize(ctx.request, ctx.env, "viewer");
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const url = new URL(ctx.request.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  if (!isDate(from) || !isDate(to) || from > to) {
    return json({ error: "invalid_range" }, 400);
  }
  const locationId = requestedProperty(ctx.request);
  if (locationId instanceof Response) return locationId;
  if (locationId && !/^[a-zA-Z0-9_-]+$/.test(locationId)) {
    return json({ error: "invalid_location" }, 400);
  }

  const eventColsRes = await db.prepare("PRAGMA table_info(events)").all();
  const eventCols = new Set((eventColsRes.results ?? []).map((c: any) => String(c.name)));
  const hasStatusColumn = eventCols.has("status");
  const hasVenueColumns =
    eventCols.has("venue_name") &&
    eventCols.has("venue_building_id") &&
    eventCols.has("venue_outlet_id");

  const tablesRes = await db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('outlets', 'event_recurrence_weekdays')",
  ).all();
  const existingTables = new Set((tablesRes.results ?? []).map((t: any) => String(t.name)));
  const hasOutletsTable = existingTables.has("outlets");
  const hasWeekdaysTable = existingTables.has("event_recurrence_weekdays");

  const statusFilter = hasStatusColumn
    ? "\n         AND (e.status IS NULL OR e.status = 'published')"
    : "";

  let eventsQuery: string;
  if (hasVenueColumns && hasOutletsTable) {
    eventsQuery = `SELECT
         e.*,
         COALESCE(e.venue_name, b.name, o.name, e.venue) AS resolved_venue_name
       FROM events e
       LEFT JOIN buildings b ON b.tenant_id = e.tenant_id AND b.id = e.venue_building_id
       LEFT JOIN outlets o ON o.tenant_id = e.tenant_id AND o.id = e.venue_outlet_id
       WHERE e.tenant_id = ?1
         AND e.display_flag = 1${statusFilter}
         AND (?2 IS NULL OR e.location_id = ?2)
       ORDER BY e.starts_at, e.id`;
  } else if (hasVenueColumns) {
    eventsQuery = `SELECT
         e.*,
         COALESCE(e.venue_name, b.name, e.venue) AS resolved_venue_name
       FROM events e
       LEFT JOIN buildings b ON b.tenant_id = e.tenant_id AND b.id = e.venue_building_id
       WHERE e.tenant_id = ?1
         AND e.display_flag = 1${statusFilter}
         AND (?2 IS NULL OR e.location_id = ?2)
       ORDER BY e.starts_at, e.id`;
  } else {
    eventsQuery = `SELECT e.*, e.venue AS resolved_venue_name
       FROM events e
       WHERE e.tenant_id = ?1
         AND e.display_flag = 1${statusFilter}
         AND (?2 IS NULL OR e.location_id = ?2)
       ORDER BY e.starts_at, e.id`;
  }

  const result = await db.prepare(eventsQuery).bind(principal.tenantId, locationId ?? null).all();
  const events = (result.results ?? []) as any[];
  const occurrences: EventOccurrence[] = [];

  if (events.length > 0) {
    const weekdaysByEvent = new Map<string, number[]>();
    if (hasWeekdaysTable) {
      const weekdaysResult = await db.prepare(
        `SELECT w.event_id, w.weekday
         FROM event_recurrence_weekdays w
         JOIN events e ON e.tenant_id = w.tenant_id AND e.id = w.event_id
         WHERE w.tenant_id = ?1
           AND e.display_flag = 1${statusFilter}
           AND (?2 IS NULL OR e.location_id = ?2)
         ORDER BY w.event_id, w.weekday`,
      ).bind(principal.tenantId, locationId ?? null).all();

      for (const row of (weekdaysResult.results ?? []) as any[]) {
        const list = weekdaysByEvent.get(row.event_id) || [];
        list.push(Number(row.weekday));
        weekdaysByEvent.set(row.event_id, list);
      }
    }

    for (const row of events) {
      const weekdays = weekdaysByEvent.get(row.id);
      const scheduleRow = {
        ...row,
        venue_name: row.resolved_venue_name ?? row.venue_name ?? row.venue ?? null,
      };
      occurrences.push(...expandEventOccurrences(toEventSchedule(scheduleRow, EVENT_TIME_ZONE, weekdays), from, to));
    }
  }
  const checkIn = url.searchParams.get("checkIn");
  const checkOut = url.searchParams.get("checkOut");
  const duringStay = isDate(checkIn) && isDate(checkOut) && checkIn < checkOut
    ? eventsForStay(occurrences, checkIn, checkOut)
    : [];

  return json({
    source: "d1_schedule",
    occurrences: occurrences.sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.eventId.localeCompare(b.eventId)),
    duringStay,
    note: "Schedule only; no availability or price is asserted. Mews remains authoritative for booking.",
  });
}

// ---------------------------------------------------------------------------
// COW-161: Admin Events CRUD & Scope Enforcement
// ---------------------------------------------------------------------------

function normalizeEventInput(raw: any) {
  if (!raw || typeof raw !== "object") return raw;
  return {
    title: raw.title,
    slug: raw.slug ?? null,
    shortDescription: raw.shortDescription ?? raw.short_description ?? null,
    longDescription: raw.longDescription ?? raw.long_description ?? null,
    readMoreUrl: raw.readMoreUrl ?? raw.read_more_url ?? null,
    adultsOnly21: raw.adultsOnly21 ?? (raw.adults_only_21 !== undefined ? Boolean(raw.adults_only_21) : false),
    venueType: raw.venueType ?? raw.venue_type ?? "unknown",
    venueOutletId: raw.venueOutletId ?? raw.venue_outlet_id ?? null,
    venueBuildingId: raw.venueBuildingId ?? raw.venue_building_id ?? null,
    venueName: raw.venueName ?? raw.venue_name ?? raw.venue ?? null,
    venueAddress: raw.venueAddress ?? raw.venue_address ?? null,
    timeZone: raw.timeZone ?? raw.time_zone ?? "America/New_York",
    startsAt: raw.startsAt ?? raw.starts_at,
    endsAt: raw.endsAt ?? raw.ends_at ?? null,
    recurrenceType: raw.recurrenceType ?? raw.recurrence_type ?? "one_time",
    repeatEvery: raw.repeatEvery ?? raw.repeat_every ?? 1,
    recurrenceEndAt: raw.recurrenceEndAt ?? raw.recurrence_end_at ?? null,
    weekdays: raw.weekdays ?? [],
    capacity: raw.capacity ?? null,
    displayFlag: raw.displayFlag ?? (raw.display_flag !== undefined ? Boolean(raw.display_flag) : true),
    status: raw.status ?? "draft",
    mediaAssetId: raw.mediaAssetId ?? raw.media_asset_id ?? null,
  };
}

export async function listAdminEvents(
  request: Request,
  env: Env,
  authorize: EventAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const url = new URL(request.url);
  const locationId = url.searchParams.get("locationId") || url.searchParams.get("location_id");

  if (locationId && !isPropertyAuthorized(principal, locationId)) {
    return json({ error: "forbidden" }, 403);
  }

  let scopeClause = "";
  const params: unknown[] = [principal.tenantId];

  if (locationId) {
    scopeClause = " AND e.location_id = ?2";
    params.push(locationId);
  } else if (principal.authorizedProperties !== "all") {
    if (principal.authorizedProperties.length === 0) {
      return json({ events: [] });
    }
    const placeholders = principal.authorizedProperties.map((_, i) => `?${i + 2}`).join(", ");
    scopeClause = ` AND e.location_id IS NOT NULL AND e.location_id IN (${placeholders})`;
    params.push(...principal.authorizedProperties);
  }

  const result = await db.prepare(
    `SELECT e.* FROM events e WHERE e.tenant_id = ?1${scopeClause} ORDER BY e.starts_at, e.id`,
  ).bind(...params).all();
  const events = (result.results ?? []) as any[];

  if (events.length === 0) {
    return json({ events: [] });
  }

  // Load weekdays via scoped join to avoid unbounded IN parameter lists
  const weekdaysResult = await db.prepare(
    `SELECT w.event_id, w.weekday
     FROM event_recurrence_weekdays w
     JOIN events e ON e.tenant_id = w.tenant_id AND e.id = w.event_id
     WHERE w.tenant_id = ?1${scopeClause}
     ORDER BY w.event_id, w.weekday`,
  ).bind(...params).all();

  const weekdaysByEvent = new Map<string, number[]>();
  for (const row of (weekdaysResult.results ?? []) as any[]) {
    const list = weekdaysByEvent.get(row.event_id) || [];
    list.push(Number(row.weekday));
    weekdaysByEvent.set(row.event_id, list);
  }

  const enrichedEvents = events.map((evt) => ({
    ...evt,
    weekdays: weekdaysByEvent.get(evt.id) || [],
  }));

  return json({ events: enrichedEvents });
}

export async function getAdminEvent(
  request: Request,
  env: Env,
  eventId: string,
  authorize: EventAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const event = (await db.prepare(
    "SELECT * FROM events WHERE tenant_id = ?1 AND id = ?2",
  ).bind(principal.tenantId, eventId).first()) as any;

  if (!event) return json({ error: "event_not_found" }, 404);

  if (event.location_id) {
    if (!isPropertyAuthorized(principal, event.location_id)) {
      return json({ error: "forbidden" }, 403);
    }
  } else if (principal.authorizedProperties !== "all") {
    return json({ error: "forbidden" }, 403);
  }

  const weekdaysResult = await db.prepare(
    "SELECT weekday FROM event_recurrence_weekdays WHERE tenant_id = ?1 AND event_id = ?2 ORDER BY weekday",
  ).bind(principal.tenantId, eventId).all();

  const weekdays = (weekdaysResult.results ?? []).map((r: any) => Number(r.weekday));

  return json({ event: { ...event, weekdays } });
}

const EVENT_IMAGE_PATH = /^\/api\/event-images\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_EVENT_IMAGE_BYTES = 10 * 1024 * 1024;

function imageMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((byte, i) => bytes[i] === byte)) return "image/png";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

export async function getEventImage(request: Request, env: Env, imageId: string,
  authorize: EventAuthorize = authorizeScopedRequest): Promise<Response> {
  const path = `/api/event-images/${imageId}`;
  if (!EVENT_IMAGE_PATH.test(path) || !env.DB || !env.EVENT_IMAGES) return json({ error: "image_not_found" }, 404);
  const rows = await env.DB.prepare(
    "SELECT tenant_id, location_id, status, display_flag FROM events WHERE source_image_url = ?1",
  ).bind(path).all<{ tenant_id: string; location_id: string | null; status: string; display_flag: number }>();
  if (!rows.results.some((row) => row.status === "published" && row.display_flag === 1)) {
    const principal = await authorize(request, env, "admin");
    if (principal instanceof Response || !rows.results.some((row) => row.tenant_id === principal.tenantId &&
      (row.location_id ? isPropertyAuthorized(principal, row.location_id) : principal.authorizedProperties === "all"))) {
      return json({ error: "image_not_found" }, 404);
    }
  }
  const object = await env.EVENT_IMAGES.get(imageId);
  if (!object) return json({ error: "image_not_found" }, 404);
  return new Response(request.method === "HEAD" ? null : object.body, {
    headers: { "Content-Type": object.httpMetadata?.contentType ?? "application/octet-stream",
      "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

export async function saveAdminEvent(
  request: Request,
  env: Env,
  eventId?: string,
  authorize: EventAuthorize = authorizeScopedRequest,
  uploadedImageUrl?: string,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  if (request.headers.get("content-type")?.includes("multipart/form-data")) {
    if (!env.EVENT_IMAGES) return json({ error: "event_image_storage_unavailable" }, 503);
    let form: FormData;
    let payload: Record<string, unknown>;
    try {
      form = await request.formData();
      payload = JSON.parse(String(form.get("event")));
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("invalid payload");
    } catch { return json({ error: "invalid_event_upload" }, 400); }
    const file = form.get("image");
    if (!file || typeof file === "string" || file.size === 0 || file.size > MAX_EVENT_IMAGE_BYTES) {
      return json({ error: "invalid_event_image_size" }, 400);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = imageMime(bytes);
    if (!mime || mime !== file.type) return json({ error: "invalid_event_image_type" }, 400);
    const imageId = crypto.randomUUID();
    const path = `/api/event-images/${imageId}`;
    await env.EVENT_IMAGES.put(imageId, bytes, { httpMetadata: { contentType: mime } });
    try {
      const response = await saveAdminEvent(new Request(request.url, {
        method: request.method, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, sourceImageUrl: path }),
      }), env, eventId, async () => principal, path);
      if (!response.ok) await env.EVENT_IMAGES.delete(imageId);
      return response;
    } catch (error) {
      const linked = await db.prepare("SELECT 1 FROM events WHERE source_image_url = ?1").bind(path).first();
      if (!linked) await env.EVENT_IMAGES.delete(imageId);
      throw error;
    }
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const input = rawBody && typeof rawBody === "object" ? rawBody as Record<string, unknown> : null;
  const imageProvided = input !== null && (Object.hasOwn(input, "sourceImageUrl") || Object.hasOwn(input, "source_image_url"));
  const imageUrl = input?.sourceImageUrl ?? input?.source_image_url ?? null;
  const storedImage = typeof imageUrl === "string" && EVENT_IMAGE_PATH.test(imageUrl);
  if (imageUrl !== null && (typeof imageUrl !== "string" || imageUrl.length > 4096 ||
      (!storedImage && !/^https?:\/\/[^\s]+$/i.test(imageUrl)))) {
    return json({ error: "invalid_source_image_url" }, 400);
  }
  const lock = input?.isLocked ?? input?.is_locked;
  if (lock !== undefined && lock !== true && lock !== false && lock !== 0 && lock !== 1) {
    return json({ error: "invalid_event_lock" }, 400);
  }
  if (storedImage && uploadedImageUrl !== imageUrl) {
    const linked = eventId && await db.prepare(
      "SELECT 1 FROM events WHERE tenant_id = ?1 AND id = ?2 AND source_image_url = ?3",
    ).bind(principal.tenantId, eventId, imageUrl).first();
    if (!linked) return json({ error: "invalid_source_image_url" }, 400);
  }

  const normalized = normalizeEventInput(rawBody);
  const parsed = eventContentPayloadSchema.safeParse(normalized);
  if (!parsed.success) {
    return json({ error: "invalid_input", details: parsed.error.issues }, 400);
  }

  const value = parsed.data;
  const url = new URL(request.url);
  const rawLocationId = (rawBody as any)?.locationId ?? (rawBody as any)?.location_id ?? url.searchParams.get("locationId");

  const resolvedVenue = value.venueName ?? null;
  const legacyRecurrence = value.recurrenceType;
  const legacyDescription = value.shortDescription ?? value.longDescription ?? null;

  if (!eventId) {
    // POST (creation): insert-only
    const targetId = (rawBody as any)?.id || `evt_${crypto.randomUUID()}`;
    const locationId = rawLocationId;
    if (!locationId) {
      return json({ error: "location_required", message: "locationId is required for new events" }, 400);
    }

    if (!isPropertyAuthorized(principal, locationId)) {
      return json({ error: "forbidden" }, 403);
    }

    // Onsite scope validation
    if (value.venueType === "onsite") {
      if (value.venueOutletId) {
        const outlet = (await db.prepare(
          "SELECT location_id FROM outlets WHERE tenant_id = ?1 AND id = ?2",
        ).bind(principal.tenantId, value.venueOutletId).first()) as { location_id: string } | null;
        if (!outlet || outlet.location_id !== locationId) {
          return json({
            error: "venue_scope_mismatch",
            message: "Onsite venue outlet must belong to the event location",
          }, 400);
        }
      } else if (value.venueBuildingId) {
        const bldg = (await db.prepare(
          "SELECT location_id FROM buildings WHERE tenant_id = ?1 AND id = ?2",
        ).bind(principal.tenantId, value.venueBuildingId).first()) as { location_id: string } | null;
        if (!bldg || bldg.location_id !== locationId) {
          return json({
            error: "venue_scope_mismatch",
            message: "Onsite venue building must belong to the event location",
          }, 400);
        }
      }
    } else if (value.venueType === "offsite" && value.venueOutletId) {
      const outlet = (await db.prepare(
        "SELECT id FROM outlets WHERE tenant_id = ?1 AND id = ?2",
      ).bind(principal.tenantId, value.venueOutletId).first()) as { id: string } | null;
      if (!outlet) {
        return json({ error: "venue_outlet_not_found" }, 400);
      }
    }

    const existing = await db.prepare(
      "SELECT location_id FROM events WHERE tenant_id = ?1 AND id = ?2",
    ).bind(principal.tenantId, targetId).first() as { location_id: string | null } | null;
    if (existing) {
      if (existing.location_id) {
        if (!isPropertyAuthorized(principal, existing.location_id)) {
          return json({ error: "forbidden" }, 403);
        }
      } else if (principal.authorizedProperties !== "all") {
        return json({ error: "forbidden" }, 403);
      }
      return json({ error: "conflict", message: "An event with this ID already exists" }, 409);
    }

    const eventInsertStmt = db.prepare(
      `INSERT INTO events (
         id, tenant_id, location_id, title, slug, short_description, long_description,
         description, venue, recurrence_rule,
         read_more_url, adults_only_21, venue_type, venue_outlet_id, venue_building_id,
         venue_name, venue_address, time_zone, starts_at, ends_at, recurrence_type, repeat_every,
         recurrence_end_at, capacity, display_flag, status, media_asset_id, source_image_url, created_at, updated_at
       ) VALUES (
         ?1, ?2, ?3, ?4, ?5, ?6, ?7,
         ?8, ?9, ?10,
         ?11, ?12, ?13, ?14, ?15,
         ?16, ?17, ?18, ?19, ?20, ?21, ?22,
         ?23, ?24, ?25, ?26, ?27, ?28, datetime('now'), datetime('now')
       )`,
    ).bind(
      targetId,
      principal.tenantId,
      locationId,
      value.title,
      value.slug ?? null,
      value.shortDescription ?? null,
      value.longDescription ?? null,
      legacyDescription,
      resolvedVenue,
      legacyRecurrence,
      value.readMoreUrl ?? null,
      value.adultsOnly21 ? 1 : 0,
      value.venueType,
      value.venueType === "onsite" || value.venueType === "offsite" ? (value.venueOutletId ?? null) : null,
      value.venueType === "onsite" ? (value.venueBuildingId ?? null) : null,
      value.venueType === "custom" || (value.venueType === "offsite" && !value.venueOutletId) ? (value.venueName ?? null) : null,
      value.venueAddress ?? null,
      value.timeZone,
      value.startsAt,
      value.endsAt ?? null,
      value.recurrenceType,
      value.recurrenceType !== "one_time" ? value.repeatEvery : 1,
      value.recurrenceType !== "one_time" ? (value.recurrenceEndAt ?? null) : null,
      value.capacity ?? null,
      value.displayFlag ? 1 : 0,
      value.status,
      value.mediaAssetId ?? null,
      imageUrl,
    );

    const insertWeekdayStmts: any[] = [];
    if (value.recurrenceType === "weekly" && value.weekdays && value.weekdays.length > 0) {
      for (const day of value.weekdays) {
        insertWeekdayStmts.push(
          db.prepare(
            "INSERT OR IGNORE INTO event_recurrence_weekdays (tenant_id, event_id, weekday) VALUES (?1, ?2, ?3)",
          ).bind(principal.tenantId, targetId, day),
        );
      }
    }

    await db.batch([eventInsertStmt, ...insertWeekdayStmts]);

    const saved = (await db.prepare(
      "SELECT * FROM events WHERE tenant_id = ?1 AND id = ?2",
    ).bind(principal.tenantId, targetId).first()) as any;

    return json({ event: { ...saved, weekdays: value.weekdays ?? [] } }, 201);
  }

  // PUT / PATCH (update): scoped update enforcing old scope atomically
  const existing = (await db.prepare(
    "SELECT location_id, mutation_version FROM events WHERE tenant_id = ?1 AND id = ?2",
  ).bind(principal.tenantId, eventId).first()) as { location_id: string | null; mutation_version: string } | null;

  if (!existing) {
    return json({ error: "event_not_found" }, 404);
  }

  if (existing.location_id) {
    if (!isPropertyAuthorized(principal, existing.location_id)) {
      return json({ error: "forbidden" }, 403);
    }
  } else if (principal.authorizedProperties !== "all") {
    return json({ error: "forbidden" }, 403);
  }

  const finalLocationId = rawLocationId !== undefined ? rawLocationId : existing.location_id;
  if (!finalLocationId) {
    return json({ error: "location_required", message: "locationId is required" }, 400);
  }

  if (!isPropertyAuthorized(principal, finalLocationId)) {
    return json({ error: "forbidden" }, 403);
  }

  // Onsite scope validation
  if (value.venueType === "onsite") {
    if (value.venueOutletId) {
      const outlet = (await db.prepare(
        "SELECT location_id FROM outlets WHERE tenant_id = ?1 AND id = ?2",
      ).bind(principal.tenantId, value.venueOutletId).first()) as { location_id: string } | null;
      if (!outlet || outlet.location_id !== finalLocationId) {
        return json({
          error: "venue_scope_mismatch",
          message: "Onsite venue outlet must belong to the event location",
        }, 400);
      }
    } else if (value.venueBuildingId) {
      const bldg = (await db.prepare(
        "SELECT location_id FROM buildings WHERE tenant_id = ?1 AND id = ?2",
      ).bind(principal.tenantId, value.venueBuildingId).first()) as { location_id: string } | null;
      if (!bldg || bldg.location_id !== finalLocationId) {
        return json({
          error: "venue_scope_mismatch",
          message: "Onsite venue building must belong to the event location",
        }, 400);
      }
    }
  } else if (value.venueType === "offsite" && value.venueOutletId) {
    const outlet = (await db.prepare(
      "SELECT id FROM outlets WHERE tenant_id = ?1 AND id = ?2",
    ).bind(principal.tenantId, value.venueOutletId).first()) as { id: string } | null;
    if (!outlet) {
      return json({ error: "venue_outlet_not_found" }, 400);
    }
  }

  const nextUpdatedAt = new Date().toISOString();
  const mutationVersion = crypto.randomUUID();

  const eventUpdateStmt = db.prepare(
    `UPDATE events SET
       location_id = ?3,
       title = ?4,
       slug = ?5,
       short_description = ?6,
       long_description = ?7,
       description = ?8,
       venue = ?9,
       recurrence_rule = ?10,
       read_more_url = ?11,
       adults_only_21 = ?12,
       venue_type = ?13,
       venue_outlet_id = ?14,
       venue_building_id = ?15,
       venue_name = ?16,
       venue_address = ?17,
       time_zone = ?18,
       starts_at = ?19,
       ends_at = ?20,
       recurrence_type = ?21,
       repeat_every = ?22,
       recurrence_end_at = ?23,
       capacity = ?24,
       display_flag = ?25,
       status = ?26,
       media_asset_id = ?27,
       updated_at = ?28,
       mutation_version = ?29,
       source_image_url = CASE WHEN ?32 = 1 THEN ?33 ELSE source_image_url END,
       is_locked = CASE WHEN source IS NOT NULL THEN COALESCE(?34, 1) ELSE is_locked END
     WHERE tenant_id = ?1 AND id = ?2 AND location_id IS ?30 AND mutation_version = ?31`,
  ).bind(
    principal.tenantId,
    eventId,
    finalLocationId,
    value.title,
    value.slug ?? null,
    value.shortDescription ?? null,
    value.longDescription ?? null,
    legacyDescription,
    resolvedVenue,
    legacyRecurrence,
    value.readMoreUrl ?? null,
    value.adultsOnly21 ? 1 : 0,
    value.venueType,
    value.venueType === "onsite" || value.venueType === "offsite" ? (value.venueOutletId ?? null) : null,
    value.venueType === "onsite" ? (value.venueBuildingId ?? null) : null,
    value.venueType === "custom" || (value.venueType === "offsite" && !value.venueOutletId) ? (value.venueName ?? null) : null,
    value.venueAddress ?? null,
    value.timeZone,
    value.startsAt,
    value.endsAt ?? null,
    value.recurrenceType,
    value.recurrenceType !== "one_time" ? value.repeatEvery : 1,
    value.recurrenceType !== "one_time" ? (value.recurrenceEndAt ?? null) : null,
    value.capacity ?? null,
    value.displayFlag ? 1 : 0,
    value.status,
    value.mediaAssetId ?? null,
    nextUpdatedAt,
    mutationVersion,
    existing.location_id ?? null,
    existing.mutation_version,
    imageProvided ? 1 : 0,
    imageUrl,
    lock === undefined ? null : Number(lock),
  );

  const deleteWeekdaysStmt = db.prepare(
    `DELETE FROM event_recurrence_weekdays
     WHERE tenant_id = ?1 AND event_id = ?2
       AND EXISTS (
         SELECT 1 FROM events e
         WHERE e.tenant_id = ?1 AND e.id = ?2
           AND e.location_id IS ?3
           AND e.mutation_version = ?4
       )`,
  ).bind(principal.tenantId, eventId, finalLocationId, mutationVersion);

  const insertWeekdayStmts: any[] = [];
  if (value.recurrenceType === "weekly" && value.weekdays && value.weekdays.length > 0) {
    for (const day of value.weekdays) {
      insertWeekdayStmts.push(
        db.prepare(
          `INSERT OR IGNORE INTO event_recurrence_weekdays (tenant_id, event_id, weekday)
           SELECT ?1, ?2, ?3
           WHERE EXISTS (
             SELECT 1 FROM events e
             WHERE e.tenant_id = ?1 AND e.id = ?2
               AND e.location_id IS ?4
               AND e.mutation_version = ?5
           )`,
        ).bind(principal.tenantId, eventId, day, finalLocationId, mutationVersion),
      );
    }
  }

  // Atomic batch execution for event and weekday updates, gated on parent CAS commit
  const batchResults = (await db.batch([
    eventUpdateStmt,
    deleteWeekdaysStmt,
    ...insertWeekdayStmts,
  ])) as Array<{ meta?: { changes?: number } }>;

  if ((batchResults[0]?.meta?.changes ?? 0) === 0) {
    const current = (await db.prepare(
      "SELECT location_id FROM events WHERE tenant_id = ?1 AND id = ?2",
    ).bind(principal.tenantId, eventId).first()) as { location_id: string | null } | null;
    if (!current) {
      return json({ error: "event_not_found" }, 404);
    }
    if (current.location_id) {
      if (!isPropertyAuthorized(principal, current.location_id)) {
        return json({ error: "forbidden" }, 403);
      }
    } else if (principal.authorizedProperties !== "all") {
      return json({ error: "forbidden" }, 403);
    }
    return json({ error: "conflict", message: "Event scope changed concurrently" }, 409);
  }

  const saved = (await db.prepare(
    "SELECT * FROM events WHERE tenant_id = ?1 AND id = ?2",
  ).bind(principal.tenantId, eventId).first()) as any;

  return json({ event: { ...saved, weekdays: value.weekdays ?? [] } }, 200);
}

export async function deleteAdminEvent(
  request: Request,
  env: Env,
  eventId: string,
  authorize: EventAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const existing = (await db.prepare(
    "SELECT location_id FROM events WHERE tenant_id = ?1 AND id = ?2",
  ).bind(principal.tenantId, eventId).first()) as { location_id: string | null } | null;

  if (!existing) return json({ error: "event_not_found" }, 404);
  if (existing.location_id) {
    if (!isPropertyAuthorized(principal, existing.location_id)) {
      return json({ error: "forbidden" }, 403);
    }
  } else if (principal.authorizedProperties !== "all") {
    return json({ error: "forbidden" }, 403);
  }

  const url = new URL(request.url);
  if (url.searchParams.get("archive") === "true") {
    const archiveRes = await db.prepare(
      "UPDATE events SET status = 'archived', display_flag = 0, is_locked = CASE WHEN source IS NOT NULL THEN 1 ELSE is_locked END, updated_at = datetime('now') WHERE tenant_id = ?1 AND id = ?2 AND location_id IS ?3",
    ).bind(principal.tenantId, eventId, existing.location_id ?? null).run();
    if ((archiveRes.meta?.changes ?? 0) === 0) {
      const current = (await db.prepare(
        "SELECT location_id FROM events WHERE tenant_id = ?1 AND id = ?2",
      ).bind(principal.tenantId, eventId).first()) as { location_id: string | null } | null;
      if (!current) return json({ error: "event_not_found" }, 404);
      if (current.location_id ? !isPropertyAuthorized(principal, current.location_id) : principal.authorizedProperties !== "all") {
        return json({ error: "forbidden" }, 403);
      }
      return json({ error: "conflict", message: "Event scope changed concurrently" }, 409);
    }
    return json({ success: true, id: eventId, status: "archived" });
  }

  const deleteWeekdaysStmt = db.prepare(
    `DELETE FROM event_recurrence_weekdays
     WHERE tenant_id = ?1 AND event_id = ?2
       AND EXISTS (
         SELECT 1 FROM events e
         WHERE e.tenant_id = ?1 AND e.id = ?2 AND e.location_id IS ?3
       )`,
  ).bind(principal.tenantId, eventId, existing.location_id ?? null);

  const deleteEventStmt = db.prepare(
    "DELETE FROM events WHERE tenant_id = ?1 AND id = ?2 AND location_id IS ?3",
  ).bind(principal.tenantId, eventId, existing.location_id ?? null);

  const batchResults = (await db.batch([deleteWeekdaysStmt, deleteEventStmt])) as Array<{ meta?: { changes?: number } }>;
  if ((batchResults[1]?.meta?.changes ?? 0) === 0) {
    const current = (await db.prepare(
      "SELECT location_id FROM events WHERE tenant_id = ?1 AND id = ?2",
    ).bind(principal.tenantId, eventId).first()) as { location_id: string | null } | null;
    if (!current) return json({ error: "event_not_found" }, 404);
    if (current.location_id ? !isPropertyAuthorized(principal, current.location_id) : principal.authorizedProperties !== "all") {
      return json({ error: "forbidden" }, 403);
    }
    return json({ error: "conflict", message: "Event scope changed concurrently" }, 409);
  }

  return json({ success: true, id: eventId });
}
