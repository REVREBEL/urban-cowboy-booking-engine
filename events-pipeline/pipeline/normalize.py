import html
import math
import os
import re
from datetime import date, datetime
from difflib import SequenceMatcher
from zoneinfo import ZoneInfo

from pipeline.geocode import resolve_event_coordinates

try:
    from rapidfuzz import fuzz, utils as rf_utils
except ImportError:  # pragma: no cover - fallback when rapidfuzz is not installed locally
    fuzz = None
    rf_utils = None

EASTERN_TZ = ZoneInfo("America/New_York")
DEFAULT_RESORT_LAT = 42.1045
DEFAULT_RESORT_LON = -74.4426
GENERIC_VENUES = {"", "tbd", "tba", "unknown", "various", "online"}
SHORTCODE_RE = re.compile(r"\[/?[a-zA-Z0-9_]+(?:\s[^\]]*)?\]")
HTML_TAG_RE = re.compile(r"<[^>]+>")


def get_resort_coords() -> tuple[float, float]:
    lat = float(os.getenv("RESORT_LAT", str(DEFAULT_RESORT_LAT)))
    lon = float(os.getenv("RESORT_LON", str(DEFAULT_RESORT_LON)))
    return lat, lon


def clean_text(raw: str | None, max_len: int | None = None) -> str:
    """Decode HTML entities, strip tags and WordPress shortcodes, and normalize whitespace."""
    if not raw:
        return ""
    text = html.unescape(str(raw))
    text = HTML_TAG_RE.sub(" ", text)
    text = SHORTCODE_RE.sub(" ", text)
    text = re.sub(r"\s+", " ", html.unescape(text)).strip()
    if max_len is not None:
        return text[:max_len]
    return text


def haversine_miles(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    earth_radius_miles = 3958.8
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = (
        math.sin(dphi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    )
    return round(2 * earth_radius_miles * math.atan2(math.sqrt(a), math.sqrt(1 - a)), 1)


def detect_status(title: str | None, description: str | None) -> str:
    combined = f"{title or ''} {description or ''}".lower()
    if re.search(r"\b(canceled|cancelled)\b", combined):
        return "canceled"
    if re.search(r"\bpostponed\b", combined):
        return "postponed"
    if re.search(r"\bsold\s*out\b", combined):
        return "sold_out"
    return "scheduled"


def normalize_datetime(raw_value: str | None) -> str | None:
    """Normalize Tribe REST, ICS, and IG timestamps to ISO-8601 in America/New_York."""
    if not raw_value:
        return None
    text = str(raw_value).strip()
    if not text:
        return None

    # Handle trailing UTC 'Z' for Python <3.11 compatibility & consistency
    iso_candidate = text[:-1] + "+00:00" if text.endswith("Z") else text

    # Date-only all-day events (e.g. '2026-12-31')
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", iso_candidate):
        d = date.fromisoformat(iso_candidate)
        return datetime(d.year, d.month, d.day, 0, 0, 0, tzinfo=EASTERN_TZ).isoformat()

    try:
        dt = datetime.fromisoformat(iso_candidate)
    except ValueError:
        return None

    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=EASTERN_TZ)
    else:
        dt = dt.astimezone(EASTERN_TZ)
    return dt.isoformat()


def _token_set_similarity(a: str | None, b: str | None) -> float:
    left = (a or "").strip()
    right = (b or "").strip()
    if not left or not right:
        return 0.0
    if fuzz is not None and rf_utils is not None:
        return float(fuzz.token_set_ratio(left, right, processor=rf_utils.default_process))
    # Fallback token-set ratio for bare Python environments without rapidfuzz
    tokens_a = set(re.findall(r"[a-z0-9]+", left.lower()))
    tokens_b = set(re.findall(r"[a-z0-9]+", right.lower()))
    if not tokens_a or not tokens_b:
        return 0.0
    inter = " ".join(sorted(tokens_a & tokens_b))
    diff_a = " ".join(sorted(tokens_a - tokens_b))
    diff_b = " ".join(sorted(tokens_b - tokens_a))
    s1 = f"{inter} {diff_a}".strip()
    s2 = f"{inter} {diff_b}".strip()
    ratios = [
        SequenceMatcher(None, inter, s1).ratio(),
        SequenceMatcher(None, inter, s2).ratio(),
        SequenceMatcher(None, s1, s2).ratio(),
    ]
    return round(max(ratios) * 100.0, 1)


def normalize_and_filter(
    events: list[dict],
    max_miles: float = 35.0,
    reference_date: date | None = None,
    return_canceled: bool = False,
    enable_geocoding: bool = False,
    geocode_session=None,
) -> list[dict] | tuple[list[dict], list[str]]:
    """Normalize text/timestamps/status, resolve venue coordinates, enforce geo-radius, and separate canceled events."""
    resort_lat, resort_lon = get_resort_coords()
    today_et = reference_date or datetime.now(EASTERN_TZ).date()

    cleaned: list[dict] = []
    canceled_ids: list[str] = []

    for raw_ev in events:
        ev = dict(raw_ev)
        title = clean_text(ev.get("title"), max_len=200)
        start_iso = normalize_datetime(ev.get("start_datetime"))
        if not title or not start_iso:
            continue

        ev["title"] = title
        ev["start_datetime"] = start_iso
        ev["end_datetime"] = normalize_datetime(ev.get("end_datetime"))
        ev["venue_name"] = clean_text(ev.get("venue_name"), max_len=150) or "TBD"
        ev["address"] = clean_text(ev.get("address"), max_len=200)
        ev["description"] = clean_text(ev.get("description"), max_len=300)

        # Drop past events (before start of today in America/New_York)
        start_day = datetime.fromisoformat(start_iso).astimezone(EASTERN_TZ).date()
        if start_day < today_et:
            continue

        status = detect_status(title, ev.get("description", ""))
        if status == "canceled":
            if ev.get("event_id"):
                canceled_ids.append(ev["event_id"])
            continue

        ev["status"] = status

        lat, lon, geocode_source, inferred_venue = resolve_event_coordinates(
            ev,
            enable_remote=enable_geocoding,
            session=geocode_session,
        )
        if inferred_venue and ev["venue_name"].lower() in GENERIC_VENUES:
            ev["venue_name"] = inferred_venue

        if lat is not None and lon is not None:
            ev["latitude"] = round(float(lat), 5)
            ev["longitude"] = round(float(lon), 5)
            ev["geocode_source"] = geocode_source
            dist = haversine_miles(resort_lat, resort_lon, ev["latitude"], ev["longitude"])
            if dist > max_miles:
                continue
            ev["distance_miles"] = dist
            ev["proximity_tier"] = (
                "On-Property"
                if dist < 1.0
                else "Short Drive (<20 mi)"
                if dist <= 20.0
                else "Regional Day Trip (20-35 mi)"
            )
        else:
            ev["distance_miles"] = None
            ev["geocode_source"] = None
            ev["proximity_tier"] = "Unverified Distance (Needs Geocode)"

        cleaned.append(ev)

    if return_canceled:
        return cleaned, canceled_ids
    return cleaned


def deduplicate_events(
    events: list[dict],
    return_superseded: bool = False,
) -> list[dict] | tuple[list[dict], list[str]]:
    """Collapse cross-source duplicates on the same day, keeping lower source_priority number."""
    sorted_events = sorted(events, key=lambda x: x["source_priority"])
    unique: list[dict] = []
    superseded_ids: list[str] = []

    for candidate in sorted_events:
        cand_date = (candidate.get("start_datetime") or "")[:10]
        cand_venue = (candidate.get("venue_name") or "").strip().lower()
        is_dupe = False

        for existing in unique:
            exist_date = (existing.get("start_datetime") or "")[:10]
            if cand_date != exist_date:
                continue

            title_sim = _token_set_similarity(candidate.get("title"), existing.get("title"))
            if title_sim < 80:
                continue

            exist_venue = (existing.get("venue_name") or "").strip().lower()
            if cand_venue in GENERIC_VENUES or exist_venue in GENERIC_VENUES:
                # Require near-exact title match when venue is missing/TBD
                if title_sim >= 95:
                    is_dupe = True
                    break
            else:
                venue_sim = _token_set_similarity(
                    candidate.get("venue_name"), existing.get("venue_name")
                )
                if venue_sim >= 70:
                    is_dupe = True
                    break

        if is_dupe:
            if candidate.get("event_id"):
                superseded_ids.append(candidate["event_id"])
        else:
            unique.append(candidate)

    if return_superseded:
        return unique, superseded_ids
    return unique
