import hashlib
import json
import os
import re
from collections import defaultdict
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

EASTERN_TZ = ZoneInfo("America/New_York")
DATE_SUFFIX_URL_RE = re.compile(r"/\d{4}-\d{2}-\d{2}/?$")
PROVISIONAL_RECURRING_ID_MIN = 10_000_000


def _slugify(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")
    return slug[:80] or "event"


def _js_weekday(dt_et: datetime) -> int:
    """Convert Python weekday (Mon=0..Sun=6) to D1/JS weekday (Sun=0..Sat=6)."""
    return (dt_et.weekday() + 1) % 7


def _to_utc_iso(iso_str: str | None) -> str | None:
    if not iso_str:
        return None
    dt = datetime.fromisoformat(iso_str)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=EASTERN_TZ)
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def _is_recurring_signature(ev: dict) -> bool:
    ext_id = ev.get("external_id")
    try:
        if ext_id is not None and int(ext_id) >= PROVISIONAL_RECURRING_ID_MIN:
            return True
    except (TypeError, ValueError):
        pass
    src_url = ev.get("source_url") or ev.get("url") or ""
    if DATE_SUFFIX_URL_RE.search(src_url):
        return True
    return False


def _infer_recurrence(
    instances: list[dict],
) -> tuple[str, int, list[int], str | None]:
    """
    Determine (recurrence_type, repeat_every, weekdays, recurrence_end_at_local_date)
    from a chronologically sorted list of instances belonging to one series.
    """
    dates_et = [
        datetime.fromisoformat(ev["start_datetime"]).astimezone(EASTERN_TZ)
        for ev in instances
    ]
    unique_days = sorted({d.date() for d in dates_et})
    weekdays = sorted({_js_weekday(d) for d in dates_et})
    last_local_date = unique_days[-1].isoformat()

    if len(unique_days) == 1:
        # Single instance in our window, but check if source marked it as recurring
        ev0 = instances[0]
        if not _is_recurring_signature(ev0):
            return "one_time", 1, [], None
        combined = f"{ev0.get('title', '')} {ev0.get('description', '')}".lower()
        if re.search(r"\bmonthly\b", combined):
            return "monthly", 1, [], last_local_date
        if re.search(r"\bdaily\b", combined):
            return "daily", 1, [], last_local_date
        # Default single-instance Tribe Pro recurring event -> weekly on its weekday
        return "weekly", 1, weekdays, last_local_date

    gaps = [
        (unique_days[i + 1] - unique_days[i]).days
        for i in range(len(unique_days) - 1)
    ]
    avg_gap = sum(gaps) / len(gaps)
    max_gap = max(gaps)
    min_gap = min(gaps)

    # Monthly pattern (e.g., 28-31 day spacing)
    if min_gap >= 26 and max_gap <= 35:
        return "monthly", 1, [], last_local_date

    # Biweekly pattern (14-day spacing on same weekday)
    if len(weekdays) == 1 and all(g == 14 for g in gaps):
        return "weekly", 2, weekdays, last_local_date

    # Daily pattern (7 days a week, consecutive days >= 5 with no missing weekdays, or explicit daily)
    if all(g == 1 for g in gaps) and len(unique_days) >= 7:
        return "daily", 1, [], last_local_date

    # Multi-day weekly pattern (e.g., Mon-Thu specials, or every Saturday)
    if avg_gap <= 7.5:
        return "weekly", 1, weekdays, last_local_date

    # Irregular multi-date series -> weekly on observed weekdays up to last date
    return "weekly", 1, weekdays, last_local_date


def consolidate_recurring_events(
    events: list[dict],
    tenant_id: str | None = None,
    location_id: str | None = None,
) -> tuple[list[dict], list[str]]:
    """
    Group recurring event occurrences into a single canonical record matching the
    `events` + `event_recurrence_weekdays` D1 schema.

    Returns (consolidated_events, collapsed_instance_keys).
    """
    tid = tenant_id or os.getenv("D1_TENANT_ID", "urban-cowboy")
    lid = location_id or os.getenv("D1_LOCATION_ID", "6abc9142d98b325b2821ca23")

    groups: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for ev in events:
        src = ev.get("source", "external")
        slug = (ev.get("source_slug") or "").strip().lower()
        if slug:
            group_key = (src, f"slug:{slug}")
        else:
            norm_title = _slugify(ev.get("title", ""))
            norm_venue = _slugify(ev.get("venue_name", ""))
            group_key = (src, f"tv:{norm_title}:{norm_venue}")
        groups[group_key].append(ev)

    consolidated: list[dict] = []
    collapsed_keys: list[str] = []
    used_slugs: set[str] = set()

    for (_, gkey), instances in groups.items():
        instances.sort(key=lambda x: x["start_datetime"])
        primary = dict(instances[0])

        rec_type, repeat_every, weekdays, rec_end_at = _infer_recurrence(instances)

        # Ensure CHECK(recurrence_type<>'one_time' OR (repeat_every=1 AND recurrence_end_at IS NULL))
        if rec_type == "one_time":
            repeat_every = 1
            rec_end_at = None
            weekdays = []

        # Stable external_key: series key for recurring, original external_id for one-time
        if rec_type != "one_time":
            base_slug = (primary.get("source_slug") or _slugify(primary["title"])).strip()
            external_key = f"series:{base_slug}"
            for extra in instances[1:]:
                if extra.get("event_id"):
                    collapsed_keys.append(extra["event_id"])
        else:
            external_key = str(primary.get("external_id") or primary.get("event_id"))

        # Deterministic 24-char hex ID matching existing `events.id` style
        canonical_id = hashlib.sha256(
            f"{tid}:{primary['source']}:{external_key}".encode()
        ).hexdigest()[:24]

        # Unique slug per tenant
        raw_slug = _slugify(primary.get("source_slug") or primary["title"])
        if rec_type == "one_time":
            day_tag = primary["start_datetime"][:10]
            candidate_slug = f"{raw_slug}-{day_tag}"
        else:
            candidate_slug = raw_slug
        if candidate_slug in used_slugs:
            candidate_slug = f"{candidate_slug}-{canonical_id[:6]}"
        used_slugs.add(candidate_slug)

        start_et = datetime.fromisoformat(primary["start_datetime"]).astimezone(EASTERN_TZ)
        starts_at_utc = _to_utc_iso(primary["start_datetime"])
        ends_at_utc = _to_utc_iso(primary.get("end_datetime"))
        if ends_at_utc and starts_at_utc and ends_at_utc < starts_at_utc:
            ends_at_utc = None

        # Ensure CHECK(julianday(recurrence_end_at) >= julianday(starts_at)) holds for YYYY-MM-DD
        # even when an evening ET event rolls into the next UTC calendar day or has 1 instance in window.
        if rec_type != "one_time" and rec_end_at and starts_at_utc:
            from datetime import timedelta
            start_utc_dt = datetime.fromisoformat(starts_at_utc.replace("Z", "+00:00"))
            min_end_date = (start_utc_dt.date() + timedelta(days=1)).isoformat()
            if rec_end_at < min_end_date:
                rec_end_at = min_end_date

        venue_name = primary.get("venue_name") or "TBD"
        venue_type = "offsite" if venue_name and venue_name != "TBD" else "unknown"
        if venue_type == "unknown":
            venue_name_db = None
        else:
            venue_name_db = venue_name

        # Build exact `recurrence_rule` JSON format from `events.csv`
        rule_obj = {
            "recurrenceRule": {
                "type": rec_type,
                "every": repeat_every,
                "weekdays": weekdays if rec_type == "weekly" else [],
                "timeZone": "America/New_York",
                "localStartDate": start_et.strftime("%Y-%m-%d"),
                "localTime": start_et.strftime("%H:%M"),
                "untilLocalDate": rec_end_at,
            },
            "venueType": venue_type,
            "adultsOnly": bool(primary.get("adults_only_21", False)),
        }

        primary.update(
            {
                "id": canonical_id,
                "event_id": canonical_id,
                "tenant_id": tid,
                "location_id": lid,
                "external_key": external_key,
                "slug": candidate_slug,
                "venue_type": venue_type,
                "venue_name": venue_name_db,
                "venue": venue_name_db,
                "venue_address": primary.get("address") or None,
                "read_more_url": primary.get("read_more_url") or primary.get("url") or None,
                "source_image_url": primary.get("image_url") or None,
                "time_zone": "America/New_York",
                "starts_at": starts_at_utc,
                "ends_at": ends_at_utc,
                "recurrence_type": rec_type,
                "repeat_every": repeat_every,
                "recurrence_end_at": rec_end_at,
                "recurrence_rule": json.dumps(rule_obj, separators=(",", ":")),
                "weekdays": weekdays if rec_type == "weekly" else [],
                "occurrence_count": len(instances),
            }
        )
        consolidated.append(primary)

    return consolidated, collapsed_keys
