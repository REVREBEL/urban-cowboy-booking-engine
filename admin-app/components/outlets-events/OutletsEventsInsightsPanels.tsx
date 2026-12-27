"use client";

import * as React from "react";
import type { DashboardApi } from "../../../src/dashboard/api.ts";
import { createAdminDashboardApi } from "../../lib/dashboard-api.ts";
import { useAdminProperty } from "../../lib/property-context.tsx";
import { EVENT_TIME_ZONE } from "../../../src/types/event-contracts.ts";
import { AdminResourcePanel } from "../AdminResourcePanel.tsx";
import { Button } from "../ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../ui/card.tsx";
import { Input } from "../ui/input.tsx";
import { NativeSelect } from "../ui/native-select.tsx";
import { Textarea } from "../ui/textarea.tsx";


const INPUT_CLASS =
  "w-full";

function toDateTimeLocal(value: string, timeZone: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

function fromDateTimeLocal(value: string, timeZone: string): string {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!match) throw new Error("Choose a valid event date and time.");
  const [, year, month, day, hour, minute] = match;
  const desired = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
  let timestamp = desired;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const rendered = toDateTimeLocal(new Date(timestamp).toISOString(), timeZone);
    const renderedMatch = rendered.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
    if (!renderedMatch) break;
    const [, ry, rm, rd, rh, rmin] = renderedMatch;
    const represented = Date.UTC(Number(ry), Number(rm) - 1, Number(rd), Number(rh), Number(rmin));
    const difference = desired - represented;
    if (difference === 0) return new Date(timestamp).toISOString();
    timestamp += difference;
  }
  throw new Error("That local time does not exist because of a daylight-saving clock change.");
}

const WEEKDAY_LABELS = [
  { value: 0, label: "Sun" },
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
] as const;

export function OutletsAdminPanel({ api: externalApi }: { api?: DashboardApi }) {
  const { currentProperty } = useAdminProperty();
  const defaultApi = React.useMemo(
    () =>
      createAdminDashboardApi({
        locationId: currentProperty.isPortfolio ? undefined : currentProperty.id,
      }),
    [currentProperty.id, currentProperty.isPortfolio],
  );
  const api = externalApi ?? defaultApi;

  const [outlets, setOutlets] = React.useState<any[]>([]);
  const [types, setTypes] = React.useState<any[]>([]);
  const [selectedId, setSelectedId] = React.useState<string>("");
  const [name, setName] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [outletTypeId, setOutletTypeId] = React.useState("");
  const [shortDescription, setShortDescription] = React.useState("");
  const [hoursOfOperation, setHoursOfOperation] = React.useState("");
  const [addressLine1, setAddressLine1] = React.useState("");
  const [city, setCity] = React.useState("");
  const [state, setState] = React.useState("");
  const [postalCode, setPostalCode] = React.useState("");
  const [latitude, setLatitude] = React.useState("");
  const [longitude, setLongitude] = React.useState("");
  const [status, setStatus] = React.useState<"draft" | "published" | "archived">("published");
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    try {
      const [outletsRes, typesRes] = await Promise.all([
        api.get<{ outlets?: any[] }>("/api/admin/outlets"),
        api.get<{ types?: any[] }>("/api/admin/outlet-types"),
      ]);
      setOutlets(outletsRes?.outlets ?? []);
      setTypes(typesRes?.types ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [api]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectOutlet = (record: any) => {
    setSelectedId(String(record.id ?? ""));
    setName(String(record.name ?? ""));
    setSlug(String(record.slug ?? ""));
    setOutletTypeId(String(record.outlet_type_id ?? record.outletTypeId ?? ""));
    setShortDescription(String(record.short_description ?? record.shortDescription ?? ""));
    setHoursOfOperation(String(record.hours_of_operation ?? record.hoursOfOperation ?? ""));
    setAddressLine1(String(record.address_line_1 ?? record.addressLine1 ?? ""));
    setCity(String(record.city ?? ""));
    setState(String(record.state ?? ""));
    setPostalCode(String(record.postal_code ?? record.postalCode ?? ""));
    setLatitude(record.latitude != null ? String(record.latitude) : "");
    setLongitude(record.longitude != null ? String(record.longitude) : "");
    setStatus((record.status as "draft" | "published" | "archived") ?? "published");
    setMessage(null);
    setError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    try {
      const payload = {
        locationId: currentProperty.isPortfolio ? "loc-catskills" : currentProperty.id,
        name,
        slug,
        outletTypeId: outletTypeId || null,
        shortDescription: shortDescription || null,
        hoursOfOperation: hoursOfOperation || null,
        addressLine1: addressLine1 || null,
        city: city || null,
        state: state || null,
        postalCode: postalCode || null,
        latitude: latitude !== "" ? Number(latitude) : null,
        longitude: longitude !== "" ? Number(longitude) : null,
        status,
      };
      const res = selectedId
        ? await api.put<{ outlet?: any }>(`/api/admin/outlets/${selectedId}`, payload)
        : await api.post<{ outlet?: any }>("/api/admin/outlets", payload);
      if (res?.outlet) {
        selectOutlet(res.outlet);
      }
      setMessage(selectedId ? "Outlet updated." : "Outlet created.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base font-semibold">Outlets Editor</CardTitle>
          <CardDescription className="text-xs">
            Create or edit property outlets, operating hours, addresses, and geographic coordinates.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {outlets.length > 0 && (
            <div className="mb-4 flex flex-wrap gap-2">
              {outlets.map((o) => (
                <Button
                  key={o.id}
                  type="button"
                  size="sm"
                  variant={selectedId === o.id ? "default" : "outline"}
                  onClick={() => selectOutlet(o)}
                >
                  {o.name}
                </Button>
              ))}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  selectOutlet({
                    id: "",
                    name: "",
                    slug: "",
                    outlet_type_id: "",
                    short_description: "",
                    hours_of_operation: "",
                    address_line_1: "",
                    city: "",
                    state: "",
                    postal_code: "",
                    latitude: null,
                    longitude: null,
                    status: "published",
                  })
                }
              >
                + New Outlet
              </Button>
            </div>
          )}
          <form onSubmit={(e) => void handleSave(e)} className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Outlet Name</span>
              <Input
                aria-label="Outlet Name"
                className={INPUT_CLASS}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Slug</span>
              <Input
                aria-label="Outlet Slug"
                className={INPUT_CLASS}
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                required
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Outlet Type</span>
              <NativeSelect
                aria-label="Outlet Type"
                className={INPUT_CLASS}
                value={outletTypeId}
                onChange={(e) => setOutletTypeId(e.target.value)}
              >
                <option value="">None</option>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Hours of Operation</span>
              <Input
                aria-label="Hours of Operation"
                className={INPUT_CLASS}
                value={hoursOfOperation}
                onChange={(e) => setHoursOfOperation(e.target.value)}
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Address Line 1</span>
              <Input
                aria-label="Address Line 1"
                className={INPUT_CLASS}
                value={addressLine1}
                onChange={(e) => setAddressLine1(e.target.value)}
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">City</span>
              <Input
                aria-label="City"
                className={INPUT_CLASS}
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">State</span>
              <Input
                aria-label="State"
                className={INPUT_CLASS}
                value={state}
                onChange={(e) => setState(e.target.value)}
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Postal Code</span>
              <Input
                aria-label="Postal Code"
                className={INPUT_CLASS}
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Latitude</span>
              <Input
                aria-label="Latitude"
                type="number"
                step="any"
                className={INPUT_CLASS}
                value={latitude}
                onChange={(e) => setLatitude(e.target.value)}
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Longitude</span>
              <Input
                aria-label="Longitude"
                type="number"
                step="any"
                className={INPUT_CLASS}
                value={longitude}
                onChange={(e) => setLongitude(e.target.value)}
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Status</span>
              <NativeSelect
                aria-label="Outlet Status"
                className={INPUT_CLASS}
                value={status}
                onChange={(e) => setStatus(e.target.value as "draft" | "published" | "archived")}
              >
                <option value="draft">Draft</option>
                <option value="published">Published</option>
                <option value="archived">Archived</option>
              </NativeSelect>
            </label>
            <label className="grid gap-1 text-xs sm:col-span-2">
              <span className="font-medium">Short Description</span>
              <Textarea
                aria-label="Short Description"
                className={INPUT_CLASS}
                value={shortDescription}
                onChange={(e) => setShortDescription(e.target.value)}
              />
            </label>
            <div className="sm:col-span-2 flex items-center gap-3">
              <Button type="submit" size="sm">
                {selectedId ? "Save Outlet" : "Create Outlet"}
              </Button>
              {message && <span role="status" className="text-xs text-emerald-600">{message}</span>}
              {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
            </div>
          </form>
        </CardContent>
      </Card>
      <AdminResourcePanel api={api} section="outlets" />
    </div>
  );
}

export function EventsAdminPanel({ api: externalApi, referenceApi: externalReferenceApi }: { api?: DashboardApi; referenceApi?: DashboardApi }) {
  const { currentProperty } = useAdminProperty();
  const defaultApi = React.useMemo(
    () =>
      createAdminDashboardApi({
        locationId: currentProperty.isPortfolio ? undefined : currentProperty.id,
      }),
    [currentProperty.id, currentProperty.isPortfolio],
  );
  const api = externalApi ?? defaultApi;
  const unscopedReferenceApi = React.useMemo(() => createAdminDashboardApi(), []);
  const referenceApi = externalReferenceApi ?? unscopedReferenceApi;

  const [events, setEvents] = React.useState<any[]>([]);
  const [selectedId, setSelectedId] = React.useState<string>("");
  const [selectedLocationId, setSelectedLocationId] = React.useState<string>("");
  const [title, setTitle] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [venueType, setVenueType] = React.useState<"onsite" | "offsite" | "custom" | "unknown">("custom");
  const [venueName, setVenueName] = React.useState("");
  const [venueAddress, setVenueAddress] = React.useState("");
  const [startsAt, setStartsAt] = React.useState("");
  const [timeZone, setTimeZone] = React.useState(currentProperty.timeZone ?? EVENT_TIME_ZONE);
  const [recurrenceType, setRecurrenceType] = React.useState<"one_time" | "daily" | "weekly" | "monthly">("one_time");
  const [weekdays, setWeekdays] = React.useState<number[]>([]);
  const [sourceImageUrl, setSourceImageUrl] = React.useState("");
  const [imageFile, setImageFile] = React.useState<File | null>(null);
  const [imageInputKey, setImageInputKey] = React.useState(0);
  const [selectedEvent, setSelectedEvent] = React.useState<any>(null);
  const [isLocked, setIsLocked] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [status, setStatus] = React.useState<"draft" | "published" | "archived">("published");
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const loadEvents = React.useCallback(async () => {
    try {
      const res = await api.get<{ events?: any[] }>("/api/admin/events");
      setEvents(res?.events ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [api]);

  React.useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const selectEvent = (evt: any) => {
    setSelectedEvent(evt.id ? evt : null);
    setSourceImageUrl(String(evt.source_image_url ?? evt.sourceImageUrl ?? ""));
    setImageFile(null);
    setImageInputKey((key) => key + 1);
    setIsLocked(true);
    setSelectedId(String(evt.id ?? ""));
    setSelectedLocationId(String(evt.location_id ?? evt.locationId ?? ""));
    setTitle(String(evt.title ?? ""));
    setSlug(String(evt.slug ?? ""));
    setVenueType((evt.venue_type ?? evt.venueType ?? "custom") as "onsite" | "offsite" | "custom" | "unknown");
    setVenueName(String(evt.venue_name ?? evt.venueName ?? ""));
    setVenueAddress(String(evt.venue_address ?? evt.venueAddress ?? ""));
    const eventTimeZone = String(evt.time_zone ?? evt.timeZone ?? currentProperty.timeZone ?? EVENT_TIME_ZONE);
    setTimeZone(eventTimeZone);
    setStartsAt(toDateTimeLocal(String(evt.starts_at ?? evt.startsAt ?? ""), eventTimeZone));
    setRecurrenceType((evt.recurrence_type ?? evt.recurrenceType ?? "one_time") as "one_time" | "daily" | "weekly" | "monthly");
    setWeekdays(Array.isArray(evt.weekdays) ? evt.weekdays.map(Number) : []);
    setStatus((evt.status ?? "published") as "draft" | "published" | "archived");
    setMessage(null);
    setError(null);
  };

  const toggleWeekday = (day: number) => {
    setWeekdays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b),
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    setSaving(true);
    try {
      let locationId = selectedLocationId;
      if (!locationId) {
        const references = await referenceApi.get<{ tenantId: string; domains?: Record<string, any[]> }>("/api/admin/references");
        const locations = (references.domains?.locations ?? []).filter((item: any) => item.tenant_id === references.tenantId);
        const desiredSlug = currentProperty.locationSlug ?? (currentProperty.isPortfolio ? "catskills" : currentProperty.id);
        const match = locations.find((item: any) => item.slug === desiredSlug);
        if (!match?.id) throw new Error(`No database location is configured for ${currentProperty.shortName}.`);
        locationId = String(match.id);
        setSelectedLocationId(locationId);
      }
      const nextStart = fromDateTimeLocal(startsAt, timeZone);
      const previousStart = selectedEvent?.startsAt ?? selectedEvent?.starts_at;
      const shiftBoundary = (boundary: string | null | undefined) => {
        if (!boundary || !previousStart) return boundary ?? null;
        const delta = Date.parse(nextStart) - Date.parse(previousStart);
        return delta === 0 ? boundary : new Date(Date.parse(boundary) + delta).toISOString();
      };
      // Send a canonical payload instead of retained DB aliases. Explicit nulls
      // must clear fields, and rescheduling must preserve schedule duration.
      const sameVenueType = venueType === (selectedEvent?.venueType ?? selectedEvent?.venue_type);
      const namedVenue = venueType === "custom" || venueType === "offsite" ? venueName.trim() || null : null;
      const payload = {
        sourceImageUrl: sourceImageUrl.trim() || null,
        ...(selectedEvent?.source ? { isLocked } : {}),
        locationId,
        title,
        slug: slug || null,
        shortDescription: selectedEvent?.shortDescription ?? selectedEvent?.short_description ?? null,
        longDescription: selectedEvent?.longDescription ?? selectedEvent?.long_description ?? null,
        readMoreUrl: selectedEvent?.readMoreUrl ?? selectedEvent?.read_more_url ?? null,
        adultsOnly21: Boolean(selectedEvent?.adultsOnly21 ?? selectedEvent?.adults_only_21),
        capacity: selectedEvent?.capacity ?? null,
        displayFlag: Boolean(selectedEvent?.displayFlag ?? selectedEvent?.display_flag ?? true),
        mediaAssetId: selectedEvent?.mediaAssetId ?? selectedEvent?.media_asset_id ?? null,
        venueType,
        venueName: namedVenue,
        venueAddress: venueAddress.trim() || null,
        venueOutletId: sameVenueType && (venueType === "onsite" || (venueType === "offsite" && !namedVenue))
          ? selectedEvent?.venueOutletId ?? selectedEvent?.venue_outlet_id ?? null : null,
        venueBuildingId: sameVenueType && venueType === "onsite"
          ? selectedEvent?.venueBuildingId ?? selectedEvent?.venue_building_id ?? null : null,
        timeZone,
        startsAt: nextStart,
        endsAt: shiftBoundary(selectedEvent?.endsAt ?? selectedEvent?.ends_at),
        recurrenceType,
        repeatEvery: recurrenceType === "one_time" ? 1 : selectedEvent?.repeatEvery ?? selectedEvent?.repeat_every ?? 1,
        recurrenceEndAt: recurrenceType === "one_time" ? null : shiftBoundary(selectedEvent?.recurrenceEndAt ?? selectedEvent?.recurrence_end_at),
        weekdays: recurrenceType === "weekly" ? weekdays : [],
        status,
      };
      let res: { event?: any };
      if (imageFile) {
        if (!api.saveEventWithImage) throw new Error("Event image upload is unavailable.");
        const form = new FormData();
        form.append("event", JSON.stringify(payload));
        form.append("image", imageFile);
        res = await api.saveEventWithImage(selectedId || null, form);
      } else {
        res = selectedId
          ? await api.put<{ event?: any }>(`/api/admin/events/${selectedId}`, payload)
          : await api.post<{ event?: any }>("/api/admin/events", payload);
      }
      if (res?.event) {
        selectEvent(res.event);
      }
      setMessage(selectedId ? "Event updated." : "Event created.");
      await loadEvents();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base font-semibold">Events Editor</CardTitle>
        <CardDescription className="text-xs">
          Create or update property events, typed venues, venue addresses, and weekday recurrence schedules.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {events.length > 0 && (
          <div className="mb-4 flex flex-wrap gap-2">
            {events.map((evt) => (
              <Button
                key={evt.id}
                type="button"
                size="sm"
                variant={selectedId === evt.id ? "default" : "outline"}
                onClick={() => selectEvent(evt)}
              >
                {evt.title}
              </Button>
            ))}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() =>
                selectEvent({
                  id: "",
                  title: "",
                  slug: "",
                  venue_type: "custom",
                  venue_name: "",
                  venue_address: "",
                  time_zone: currentProperty.timeZone ?? EVENT_TIME_ZONE,
                  starts_at: "",
                  recurrence_type: "one_time",
                  weekdays: [],
                  status: "published",
                })
              }
            >
              + New Event
            </Button>
          </div>
        )}
        <form onSubmit={(e) => void handleSave(e)} className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-xs">
            <span className="font-medium">Event Title</span>
            <Input
              aria-label="Event Title"
              className={INPUT_CLASS}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </label>
          <label className="grid gap-1 text-xs">
            <span className="font-medium">Event Slug</span>
            <Input
              aria-label="Event Slug"
              className={INPUT_CLASS}
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
            />
          </label>
          <label className="grid gap-1 text-xs">
            <span className="font-medium">Venue Type</span>
            <NativeSelect
              aria-label="Venue Type"
              className={INPUT_CLASS}
              value={venueType}
              onChange={(e) => setVenueType(e.target.value as "onsite" | "offsite" | "custom" | "unknown")}
            >
              <option value="onsite">Onsite</option>
              <option value="offsite">Offsite</option>
              <option value="custom">Custom</option>
              <option value="unknown">Unknown</option>
            </NativeSelect>
          </label>
          <label className="grid gap-1 text-xs">
            <span className="font-medium">Venue Name</span>
            <Input
              aria-label="Venue Name"
              className={INPUT_CLASS}
              value={venueName}
              onChange={(e) => setVenueName(e.target.value)}
            />
          </label>
          <label className="grid gap-1 text-xs sm:col-span-2">
            <span className="font-medium">Venue Address</span>
            <Input
              aria-label="Venue Address"
              className={INPUT_CLASS}
              value={venueAddress}
              onChange={(e) => setVenueAddress(e.target.value)}
            />
          </label>
          <label className="grid gap-1 text-xs">
            <span className="font-medium">Event Date &amp; Time</span>
            <Input
              aria-label="Event Date and Time"
              type="datetime-local"
              className={INPUT_CLASS}
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              required
            />
            <span className="text-[11px] text-muted-foreground">Event local time · {timeZone}</span>
          </label>
          <label className="grid gap-1 text-xs">
            <span className="font-medium">Recurrence Type</span>
            <NativeSelect
              aria-label="Recurrence Type"
              className={INPUT_CLASS}
              value={recurrenceType}
              onChange={(e) => setRecurrenceType(e.target.value as "one_time" | "daily" | "weekly" | "monthly")}
            >
              <option value="one_time">One time</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </NativeSelect>
          </label>
          {recurrenceType === "weekly" && (
            <div className="sm:col-span-2 flex flex-wrap items-center gap-3 text-xs">
              <span className="font-medium">Recurrence Weekdays:</span>
              {WEEKDAY_LABELS.map((day) => (
                <label key={day.value} className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    aria-label={`Weekday ${day.label}`}
                    checked={weekdays.includes(day.value)}
                    onChange={() => toggleWeekday(day.value)}
                  />
                  <span>{day.label}</span>
                </label>
              ))}
            </div>
          )}
          <label className="grid gap-1 text-xs">
            <span className="font-medium">Publication Status</span>
            <NativeSelect value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
              <option value="draft">Draft</option>
              <option value="published">Published</option>
              <option value="archived">Archived</option>
            </NativeSelect>
          </label>
          {selectedEvent?.source && (
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={isLocked} onChange={(event) => setIsLocked(event.target.checked)} />
              Protect staff edits from automated sync
            </label>
          )}
          <label className="grid gap-1 text-xs">
            <span className="font-medium">Event Image URL</span>
            <Input value={sourceImageUrl} onChange={(event) => {
              setSourceImageUrl(event.target.value);
              setImageFile(null);
              setImageInputKey((key) => key + 1);
            }} placeholder="https://…" />
          </label>
          <label className="grid gap-1 text-xs">
            <span className="font-medium">Upload Event Image</span>
            <Input key={imageInputKey} type="file" accept="image/jpeg,image/png,image/webp"
              onChange={(event) => setImageFile(event.target.files?.[0] ?? null)} />
          </label>
          <div className="sm:col-span-2 flex items-center gap-3">
            <Button type="submit" size="sm" disabled={saving}>
              {selectedId ? "Save Event" : "Create Event"}
            </Button>
            {message && <span role="status" className="text-xs text-emerald-600">{message}</span>}
            {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export function LocalInsightsAdminPanel({ api: externalApi }: { api?: DashboardApi }) {
  const { currentProperty } = useAdminProperty();
  const defaultApi = React.useMemo(
    () =>
      createAdminDashboardApi({
        locationId: currentProperty.isPortfolio ? undefined : currentProperty.id,
      }),
    [currentProperty.id, currentProperty.isPortfolio],
  );
  const api = externalApi ?? defaultApi;

  const [activities, setActivities] = React.useState<any[]>([]);
  const [locations, setLocations] = React.useState<any[]>([]);
  const [name, setName] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [shortDescription, setShortDescription] = React.useState("");
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    try {
      const [actRes, locRes] = await Promise.all([
        api.get<{ activities?: any[] }>("/api/admin/activities"),
        api.get<any>("/api/d1/locations").catch(() => ({ items: [] })),
      ]);
      setActivities(actRes?.activities ?? []);
      const locItems = Array.isArray(locRes?.items)
        ? locRes.items
        : Array.isArray(locRes?.locations)
          ? locRes.locations
          : Array.isArray(locRes)
            ? locRes
            : [];
      setLocations(locItems);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [api]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    try {
      await api.post("/api/admin/activities", {
        name,
        slug,
        shortDescription: shortDescription || null,
      });
      setName("");
      setSlug("");
      setShortDescription("");
      setMessage("Activity created.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleLocationAssignment = async (activityId: string, locationId: string, enabled: boolean) => {
    setMessage(null);
    setError(null);
    try {
      await api.put(`/api/admin/activities/${activityId}/locations/${locationId}`, {
        enabled,
        overrides: {},
      });
      setMessage(`Updated assignment for ${locationId}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base font-semibold">Local Insights & Property Assignments</CardTitle>
          <CardDescription className="text-xs">
            Manage shared local insight activities and configure per-property availability assignments.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {currentProperty.isPortfolio && (
            <form onSubmit={(e) => void handleCreateActivity(e)} className="grid gap-3 sm:grid-cols-3">
              <label className="grid gap-1 text-xs">
                <span className="font-medium">Activity Name</span>
                <Input
                  aria-label="Activity Name"
                  className={INPUT_CLASS}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </label>
              <label className="grid gap-1 text-xs">
                <span className="font-medium">Activity Slug</span>
                <Input
                  aria-label="Activity Slug"
                  className={INPUT_CLASS}
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  required
                />
              </label>
              <label className="grid gap-1 text-xs">
                <span className="font-medium">Short Description</span>
                <Input
                  aria-label="Activity Description"
                  className={INPUT_CLASS}
                  value={shortDescription}
                  onChange={(e) => setShortDescription(e.target.value)}
                />
              </label>
              <div className="sm:col-span-3 flex items-center gap-3">
                <Button type="submit" size="sm">
                  Create Activity
                </Button>
                {message && <span role="status" className="text-xs text-emerald-600">{message}</span>}
                {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
              </div>
            </form>
          )}

          {activities.length > 0 && (
            <div className="space-y-2">
              {activities.map((act) => {
                const enabledSet = new Set<string>(
                  Array.isArray(act.locationIds)
                    ? act.locationIds
                    : (act.locations ?? [])
                        .filter((l: any) => l.enabled === 1 || l.enabled === true)
                        .map((l: any) => String(l.location_id)),
                );
                const candidateLocations =
                  locations.length > 0
                    ? locations
                    : [
                        { id: "loc-catskills", name: "Catskills" },
                        { id: "loc-nashville", name: "Nashville" },
                      ];
                return (
                  <div
                    key={act.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-foreground">{act.name}</p>
                      <p className="text-muted-foreground">{act.short_description ?? act.shortDescription ?? act.slug}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {candidateLocations.map((loc: any) => {
                        const isEnabled = enabledSet.has(loc.id);
                        return (
                          <Button
                            key={loc.id}
                            type="button"
                            size="sm"
                            variant={isEnabled ? "default" : "outline"}
                            aria-label={`Assign ${act.name} to ${loc.id}`}
                            onClick={() => void handleToggleLocationAssignment(act.id, loc.id, !isEnabled)}
                          >
                            {loc.name || loc.id}: {isEnabled ? "Assigned" : "Unassigned"}
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
      <AdminResourcePanel api={api} section="local-insights" />
    </div>
  );
}
