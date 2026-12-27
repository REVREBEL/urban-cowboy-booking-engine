import hashlib
import logging
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import requests
from bs4 import BeautifulSoup

try:
    from icalendar import Calendar
except ImportError:  # pragma: no cover - optional for minimal local unit-test environments
    Calendar = None

logger = logging.getLogger(__name__)
EASTERN_TZ = ZoneInfo("America/New_York")

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json, text/calendar, */*",
}


def clean_html(raw_html: str, max_len: int = 300) -> str:
    if not raw_html:
        return ""
    text = BeautifulSoup(raw_html, "html.parser").get_text(" ", strip=True)
    return text[:max_len]


def _safe_float(value) -> float | None:
    if value is None or value == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _eastern_window(days_ahead: int) -> tuple[date, date]:
    today_et = datetime.now(EASTERN_TZ).date()
    return today_et, today_et + timedelta(days=days_ahead)


def _ics_dt_to_date(dt_val) -> date | None:
    if dt_val is None:
        return None
    if isinstance(dt_val, datetime):
        if dt_val.tzinfo is not None:
            return dt_val.astimezone(EASTERN_TZ).date()
        return dt_val.date()
    if isinstance(dt_val, date):
        return dt_val
    return None


def fetch_tribe_events(
    source_name: str,
    base_url: str,
    priority: int,
    days_ahead: int = 60,
    session: requests.Session | None = None,
) -> list[dict]:
    start_day, end_day = _eastern_window(days_ahead)
    start_date = start_day.strftime("%Y-%m-%d")
    end_date = end_day.strftime("%Y-%m-%d")
    api_url = f"{base_url.rstrip('/')}/wp-json/tribe/events/v1/events"
    http = session or requests.Session()

    events: list[dict] = []
    page = 1

    try:
        while True:
            resp = http.get(
                api_url,
                headers=HEADERS,
                params={
                    "start_date": start_date,
                    "end_date": end_date,
                    "per_page": 50,
                    "page": page,
                },
                timeout=15,
            )
            if resp.status_code in (401, 403, 404):
                logger.warning(
                    "[%s] REST API returned %s; falling back to .ics feed.",
                    source_name,
                    resp.status_code,
                )
                return fetch_ics_fallback(
                    source_name, base_url, priority, days_ahead=days_ahead, session=http
                )
            resp.raise_for_status()
            data = resp.json()

            for item in data.get("events", []):
                venue = item.get("venue") or {}
                if isinstance(venue, list):
                    venue = venue[0] if venue else {}

                address_parts = [
                    venue.get("address"),
                    venue.get("city"),
                    venue.get("state"),
                    venue.get("zip"),
                ]
                full_address = ", ".join([str(p).strip() for p in address_parts if p])

                events.append(
                    {
                        "event_id": hashlib.sha256(
                            f"{source_name}:{item.get('id')}".encode()
                        ).hexdigest()[:16],
                        "source": source_name,
                        "source_priority": priority,
                        "title": clean_html(item.get("title", "")),
                        "start_datetime": item.get("start_date"),
                        "end_datetime": item.get("end_date"),
                        "venue_name": (venue.get("venue") or "TBD").strip(),
                        "address": full_address,
                        "latitude": _safe_float(venue.get("geo_lat")),
                        "longitude": _safe_float(venue.get("geo_lng")),
                        "url": item.get("url"),
                        "image_url": (
                            (item.get("image") or {}).get("url")
                            if isinstance(item.get("image"), dict)
                            else None
                        ),
                        "description": clean_html(item.get("description", "")),
                        "ingested_at": datetime.now(timezone.utc).isoformat(),
                    }
                )

            if page >= int(data.get("total_pages", 1) or 1):
                break
            page += 1

        return events
    except (requests.RequestException, ValueError) as exc:
        logger.warning(
            "[%s] REST request failed (%s); attempting .ics fallback.",
            source_name,
            exc,
        )
        return fetch_ics_fallback(
            source_name, base_url, priority, days_ahead=days_ahead, session=http
        )


def fetch_ics_fallback(
    source_name: str,
    base_url: str,
    priority: int,
    days_ahead: int = 60,
    session: requests.Session | None = None,
) -> list[dict]:
    if Calendar is None:
        logger.error("[%s] icalendar package not installed; cannot parse .ics fallback.", source_name)
        return []

    ics_url = f"{base_url.rstrip('/')}/events/?ical=1"
    http = session or requests.Session()
    start_day, end_day = _eastern_window(days_ahead)

    try:
        resp = http.get(ics_url, headers=HEADERS, timeout=20)
        resp.raise_for_status()
        cal = Calendar.from_ical(resp.content)
    except Exception as exc:
        logger.error("[%s] .ics fallback failed (%s); returning 0 events for this source.", source_name, exc)
        return []

    events: list[dict] = []
    for component in cal.walk("VEVENT"):
        dtstart = component.get("DTSTART")
        if not dtstart:
            continue
        event_day = _ics_dt_to_date(dtstart.dt)
        if event_day is None or event_day < start_day or event_day > end_day:
            continue

        dtend = component.get("DTEND")
        uid = str(component.get("UID", ""))
        location = str(component.get("LOCATION", "") or "").strip()
        venue_name = location.split(",")[0].strip() if location else "TBD"

        events.append(
            {
                "event_id": hashlib.sha256(f"{source_name}:{uid}".encode()).hexdigest()[:16],
                "source": source_name,
                "source_priority": priority,
                "title": clean_html(str(component.get("SUMMARY", ""))),
                "start_datetime": dtstart.dt.isoformat(),
                "end_datetime": dtend.dt.isoformat() if dtend else None,
                "venue_name": venue_name or "TBD",
                "address": location,
                "latitude": None,
                "longitude": None,
                "url": str(component.get("URL", "") or ""),
                "image_url": None,
                "description": clean_html(str(component.get("DESCRIPTION", ""))),
                "ingested_at": datetime.now(timezone.utc).isoformat(),
            }
        )
    return events
