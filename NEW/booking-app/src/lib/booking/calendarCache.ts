import { arrivalApi } from "@lib/api/transport";
import { propertyToday } from "@lib/booking/dateWheel";
import type { CalendarRequest, DailyRate } from "@/types/calendar-restrictions";

export const CALENDAR_STORAGE_VERSION = "v5";
const CALENDAR_CACHE_FRESH_MS = 2 * 60 * 1000;
const CALENDAR_CACHE_STALE_MS = 24 * 60 * 60 * 1000;

type CachedCalendar = { fetchedAt: number; dates: Record<string, DailyRate> };

const calendarCache = new Map<string, CachedCalendar>();
const calendarRequests = new Map<string, Promise<Record<string, DailyRate>>>();

export function resetCalendarCache(): void {
  calendarCache.clear();
  calendarRequests.clear();
}

function readStoredCalendar(cacheKey: string): CachedCalendar | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const storageKey = `uc-calendar:${CALENDAR_STORAGE_VERSION}:${cacheKey}`;
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return undefined;
    const cached = JSON.parse(raw) as CachedCalendar;
    if (cached.fetchedAt + CALENDAR_CACHE_STALE_MS > Date.now()) return cached;
    window.localStorage.removeItem(storageKey);
  } catch {
    // Storage can be unavailable in privacy modes; the in-memory cache still works.
  }
  return undefined;
}

function writeStoredCalendar(cacheKey: string, cached: CachedCalendar): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `uc-calendar:${CALENDAR_STORAGE_VERSION}:${cacheKey}`,
      JSON.stringify(cached),
    );
  } catch {
    // Treat storage quota/privacy failures as a cache miss.
  }
}

export function visibleMonthRange(value: string): { startDate: string; endDate: string } {
  const base =
    value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : propertyToday();
  const [year, month] = base.split("-").map(Number);
  const end = new Date(Date.UTC(year, month + 1, 1));
  return {
    startDate: `${year}-${String(month).padStart(2, "0")}-01`,
    endDate: end.toISOString().slice(0, 10),
  };
}

/**
 * Loads advisory nightly rates with 2m fresh / 24h stale localStorage + in-memory cache
 * and in-flight request deduplication. Calls `onData` immediately when a cached snapshot
 * is available and again when a background refresh finishes.
 */
export async function loadCalendarRange(
  startDate: string,
  endDate: string,
  onData: (dates: Record<string, DailyRate>) => void,
  options: { property?: string; currencyCode?: string } = {},
): Promise<void> {
  const request: CalendarRequest = {
    startDate,
    endDate,
    property: options.property ?? "hotel",
    currencyCode: options.currencyCode ?? "USD",
  };
  const cacheKey = JSON.stringify(request);
  const cached = calendarCache.get(cacheKey) ?? readStoredCalendar(cacheKey);
  if (cached) {
    calendarCache.set(cacheKey, cached);
    onData(cached.dates);
    if (cached.fetchedAt + CALENDAR_CACHE_FRESH_MS > Date.now()) return;
  }

  let pending = calendarRequests.get(cacheKey);
  if (!pending) {
    pending = arrivalApi
      .calendar(request)
      .then((response) => {
        const generatedAt = response.generatedAt ? Date.parse(response.generatedAt) : Date.now();
        const cachedResponse: CachedCalendar = {
          fetchedAt: Number.isFinite(generatedAt) ? generatedAt : Date.now(),
          dates: response.dates ?? {},
        };
        calendarCache.set(cacheKey, cachedResponse);
        writeStoredCalendar(cacheKey, cachedResponse);
        return cachedResponse.dates;
      })
      .finally(() => {
        calendarRequests.delete(cacheKey);
      });
    calendarRequests.set(cacheKey, pending);
  }

  try {
    const dates = await pending;
    onData(dates);
  } catch {
    // Preserve any previously loaded months if a later navigation request fails.
  }
}
