import json
import logging
import os
import re
import time
from pathlib import Path

import requests

logger = logging.getLogger(__name__)

NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
NOMINATIM_HEADERS = {
    "User-Agent": "UrbanCowboyEventsPipeline/1.0 (+https://revrebel.io)",
    "Accept": "application/json",
}
DEFAULT_CACHE_PATH = Path(os.getenv("GEOCODE_CACHE_PATH", "venue_geocode_cache.json"))

# Tier 1: Exact verified coordinates for Urban Cowboy & recurring Catskills / Ulster venues.
# Keys are lowercase alphanumeric-normalized venue names (or substrings for unambiguous venues).
KNOWN_VENUES: dict[str, tuple[float, float, str]] = {
    "urban cowboy lodge": (42.1045, -74.4426, "Urban Cowboy Lodge"),
    "urban cowboy": (42.1045, -74.4426, "Urban Cowboy Lodge"),
    "ralph s bar bowling": (42.0942, -74.4435, "Ralph's Bar & Bowling"),
    "ralphs bar bowling": (42.0942, -74.4435, "Ralph's Bar & Bowling"),
    "oakley s wood fired pizza grill": (42.1476, -74.6196, "Oakley's Wood-Fired Pizza & Grill"),
    "oakleys wood fired pizza grill": (42.1476, -74.6196, "Oakley's Wood-Fired Pizza & Grill"),
    "round barn": (42.2016, -74.6249, "Round Barn"),
    "pakatakan": (42.2016, -74.6249, "Round Barn"),
    "andes hotel": (42.1893, -74.7832, "Andes Hotel"),
    "catskill art space": (41.8989, -74.8288, "Catskill Art Space"),
    "main street community center": (42.3065, -74.2529, "Main Street Community Center"),
    "the print house": (42.1567, -74.5349, "The Print House"),
    "print house": (42.1567, -74.5349, "The Print House"),
    "bearsville theater": (42.0372, -74.1489, "Bearsville Theater"),
    "colony woodstock": (42.0419, -74.1186, "Colony Woodstock"),
    "the colony woodstock": (42.0419, -74.1186, "Colony Woodstock"),
    "assembly kingston": (41.9333, -74.0195, "Assembly Kingston"),
    "good work institute": (41.9285, -74.0063, "Good Work Institute"),
    "skate time": (41.7975, -74.2345, "Skate Time"),
    "shanley hotel": (41.7478, -74.3712, "Shanley Hotel"),
    "the shanley hotel": (41.7478, -74.3712, "Shanley Hotel"),
    "jane st art center": (42.0764, -73.9498, "Jane St. Art Center"),
    "jane street art center": (42.0764, -73.9498, "Jane St. Art Center"),
    "phoenicia diner": (42.0837, -74.2896, "Phoenicia Diner"),
    "levon helm studios": (42.0462, -74.1292, "Levon Helm Studios"),
    "woodstock playhouse": (42.0398, -74.1095, "Woodstock Playhouse"),
    "foxfire mountain house": (42.0672, -74.2588, "Foxfire Mountain House"),
    "scribner s catskill lodge": (42.2094, -74.2190, "Scribner's Catskill Lodge"),
    "eastwind hotel": (42.2977, -74.2368, "Eastwind Hotel"),
    "the pines": (42.0706, -74.2512, "The Pines"),
    "west kill brewing": (42.2121, -74.3821, "West Kill Brewing"),
    "upac": (41.9255, -73.9974, "Ulster Performing Arts Center"),
    "ulster performing arts center": (41.9255, -73.9974, "Ulster Performing Arts Center"),
    "the october house": (41.7376, -73.9630, "The October House"),
}

# Tier 3: Catskills / Ulster / Delaware / Sullivan / Greene ZIP & town centroids (offline fallback)
ZIP_CENTROIDS: dict[str, tuple[float, float]] = {
    "12410": (42.1045, -74.4426),  # Big Indian
    "12464": (42.0812, -74.3102),  # Phoenicia
    "12465": (42.1329, -74.4824),  # Pine Hill
    "12480": (42.1187, -74.3979),  # Shandaken
    "12406": (42.1476, -74.6196),  # Arkville
    "12455": (42.1454, -74.6499),  # Margaretville
    "12430": (42.1565, -74.5349),  # Fleischmanns
    "12438": (42.2016, -74.6249),  # Halcottsville
    "12474": (42.2831, -74.5654),  # Roxbury
    "13731": (42.1893, -74.7832),  # Andes
    "13740": (42.2634, -74.7779),  # Bovina Center
    "13753": (42.2781, -74.9160),  # Delhi
    "12758": (41.8995, -74.8288),  # Livingston Manor
    "12776": (41.9334, -74.9143),  # Roscoe
    "12723": (41.7662, -75.0566),  # Callicoon
    "12764": (41.6087, -75.0632),  # Narrowsburg
    "12498": (42.0409, -74.1182),  # Woodstock
    "12401": (41.9270, -73.9974),  # Kingston
    "12477": (42.0776, -73.9529),  # Saugerties
    "12442": (42.2137, -74.2193),  # Hunter
    "12485": (42.1959, -74.1349),  # Tannersville
    "12496": (42.3065, -74.2529),  # Windham
    "12414": (42.2173, -73.8646),  # Catskill
    "12404": (41.7975, -74.2345),  # Accord
    "12440": (41.8293, -74.1243),  # High Falls
    "12472": (41.8434, -74.0713),  # Rosendale
    "12484": (41.8459, -74.1518),  # Stone Ridge
    "12561": (41.7476, -74.0868),  # New Paltz
    "12428": (41.7165, -74.3946),  # Ellenville
    "12458": (41.7478, -74.3712),  # Napanoch
    "12446": (41.7737, -74.2993),  # Kerhonkson
    "12528": (41.7204, -73.9601),  # Highland
    "12582": (41.5848, -73.7604),  # Stormville (sometimes mistyped for Highland)
    "12572": (41.9270, -73.9126),  # Rhinebeck
    "12534": (42.2529, -73.7910),  # Hudson
}

TOWN_CENTROIDS: dict[str, tuple[float, float]] = {
    "big indian": (42.1045, -74.4426),
    "phoenicia": (42.0812, -74.3102),
    "pine hill": (42.1329, -74.4824),
    "shandaken": (42.1187, -74.3979),
    "mt tremper": (42.0498, -74.2749),
    "mount tremper": (42.0498, -74.2749),
    "arkville": (42.1476, -74.6196),
    "margaretville": (42.1454, -74.6499),
    "fleischmanns": (42.1565, -74.5349),
    "flieschmanns": (42.1565, -74.5349),  # Common misspelling seen on theupstatevibe.com
    "halcottsville": (42.2016, -74.6249),
    "roxbury": (42.2831, -74.5654),
    "andes": (42.1893, -74.7832),
    "bovina": (42.2634, -74.7779),
    "delhi": (42.2781, -74.9160),
    "livingston manor": (41.8995, -74.8288),
    "roscoe": (41.9334, -74.9143),
    "callicoon": (41.7662, -75.0566),
    "narrowsburg": (41.6087, -75.0632),
    "woodstock": (42.0409, -74.1182),
    "bearsville": (42.0372, -74.1489),
    "kingston": (41.9270, -73.9974),
    "saugerties": (42.0776, -73.9529),
    "hunter": (42.2137, -74.2193),
    "tannersville": (42.1959, -74.1349),
    "windham": (42.3065, -74.2529),
    "catskill": (42.2173, -73.8646),
    "accord": (41.7975, -74.2345),
    "high falls": (41.8293, -74.1243),
    "rosendale": (41.8434, -74.0713),
    "stone ridge": (41.8459, -74.1518),
    "new paltz": (41.7476, -74.0868),
    "ellenville": (41.7165, -74.3946),
    "napanoch": (41.7478, -74.3712),
    "kerhonkson": (41.7737, -74.2993),
    "highland": (41.7204, -73.9601),
    "rhinebeck": (41.9270, -73.9126),
    "hudson": (42.2529, -73.7910),
    "west kill": (42.2121, -74.3821),
}

_RUNTIME_CACHE: dict[str, dict | None] = {}
_LAST_NOMINATIM_CALL = 0.0


def _norm_key(text: str | None) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (text or "").lower()).strip()


def _load_disk_cache(cache_path: Path) -> dict[str, dict]:
    if not cache_path.exists():
        return {}
    try:
        data = json.loads(cache_path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _save_disk_cache(cache_path: Path, cache: dict[str, dict]) -> None:
    try:
        cache_path.write_text(json.dumps(cache, indent=2, sort_keys=True), encoding="utf-8")
    except Exception as exc:
        logger.debug("Could not persist geocode cache to %s: %s", cache_path, exc)


def _match_known_venue(venue_name: str | None, title: str | None, address: str | None) -> tuple[float, float, str] | None:
    candidates = [_norm_key(venue_name)]
    # Also check "Venue Name: Event Title" prefix in title
    if title and ":" in title:
        candidates.append(_norm_key(title.split(":", 1)[0]))
    if title and "@" in title:
        candidates.append(_norm_key(title.split("@", 1)[1]))
    if address:
        candidates.append(_norm_key(address))

    for cand in candidates:
        if not cand:
            continue
        if cand in KNOWN_VENUES:
            return KNOWN_VENUES[cand]
        for key, coords in KNOWN_VENUES.items():
            if len(key) >= 8 and key in cand:
                return coords
    return None


def _match_town_or_zip(address: str | None, venue_name: str | None, title: str | None) -> tuple[float, float, str] | None:
    combined = " ".join(p for p in (address, venue_name, title) if p)
    norm_combined = _norm_key(combined)

    # Check town names first (more accurate when source has a typo in ZIP, e.g., Highland 12582 vs 12528)
    for town in sorted(TOWN_CENTROIDS.keys(), key=len, reverse=True):
        if re.search(rf"\b{re.escape(town)}\b", norm_combined):
            lat, lon = TOWN_CENTROIDS[town]
            return lat, lon, f"town:{town}"

    # Then check 5-digit ZIP codes
    for z in re.findall(r"\b(\d{5})\b", combined):
        if z in ZIP_CENTROIDS:
            lat, lon = ZIP_CENTROIDS[z]
            return lat, lon, f"zip:{z}"

    return None


def _query_nominatim(
    query: str,
    session: requests.Session | None = None,
    min_interval_s: float = 1.05,
) -> tuple[float, float] | None:
    global _LAST_NOMINATIM_CALL
    now = time.monotonic()
    elapsed = now - _LAST_NOMINATIM_CALL
    if elapsed < min_interval_s:
        time.sleep(min_interval_s - elapsed)

    http = session or requests.Session()
    try:
        _LAST_NOMINATIM_CALL = time.monotonic()
        resp = http.get(
            NOMINATIM_URL,
            headers=NOMINATIM_HEADERS,
            params={"q": query, "format": "json", "limit": 1, "countrycodes": "us"},
            timeout=10,
        )
        resp.raise_for_status()
        results = resp.json()
        if results and isinstance(results, list):
            return float(results[0]["lat"]), float(results[0]["lon"])
    except Exception as exc:
        logger.debug("Nominatim geocode failed for %r: %s", query, exc)
    return None


def resolve_event_coordinates(
    ev: dict,
    enable_remote: bool = False,
    session: requests.Session | None = None,
    cache_path: Path | None = None,
) -> tuple[float | None, float | None, str | None, str | None]:
    """
    Resolve (latitude, longitude, geocode_source, inferred_venue_name) for an event.
    Order:
      1. Existing event coordinates
      2. Known venue dictionary (exact street-level coordinates)
      3. Persistent / in-memory cache
      4. OpenStreetMap Nominatim (when enable_remote=True)
      5. Catskills / Hudson Valley town & ZIP centroid fallback
    """
    lat, lon = ev.get("latitude"), ev.get("longitude")
    if lat is not None and lon is not None:
        return float(lat), float(lon), "source", None

    venue_name = ev.get("venue_name") or ""
    address = ev.get("address") or ""
    title = ev.get("title") or ""

    # Tier 1: Exact known venue match
    known = _match_known_venue(venue_name, title, address)
    if known is not None:
        inferred = known[2] if _norm_key(venue_name) in ("", "tbd", "tba", "unknown") else None
        return known[0], known[1], "known_venue", inferred

    # Cache lookup
    cache_key = _norm_key(f"{venue_name} {address}") or _norm_key(title)
    if cache_key and cache_key in _RUNTIME_CACHE:
        cached = _RUNTIME_CACHE[cache_key]
        if cached:
            return cached["lat"], cached["lon"], cached.get("source", "cache"), None

    cpath = cache_path or DEFAULT_CACHE_PATH
    disk_cache = _load_disk_cache(cpath) if enable_remote else {}
    if cache_key and cache_key in disk_cache:
        entry = disk_cache[cache_key]
        _RUNTIME_CACHE[cache_key] = entry
        return entry["lat"], entry["lon"], "cache", None

    # Tier 2: Live OpenStreetMap Nominatim lookup
    if enable_remote:
        queries: list[str] = []
        if address:
            queries.append(address)
        if venue_name and _norm_key(venue_name) not in ("tbd", "tba", "unknown", "online"):
            queries.append(f"{venue_name}, {address}" if address else f"{venue_name}, NY")

        for q in queries:
            coords = _query_nominatim(q, session=session)
            if coords is not None:
                entry = {"lat": coords[0], "lon": coords[1], "source": "nominatim"}
                if cache_key:
                    _RUNTIME_CACHE[cache_key] = entry
                    disk_cache[cache_key] = entry
                    _save_disk_cache(cpath, disk_cache)
                return coords[0], coords[1], "nominatim", None

    # Tier 3: Town / ZIP centroid fallback
    fallback = _match_town_or_zip(address, venue_name, title)
    if fallback is not None:
        if cache_key:
            _RUNTIME_CACHE[cache_key] = {"lat": fallback[0], "lon": fallback[1], "source": fallback[2]}
        return fallback[0], fallback[1], fallback[2], None

    return None, None, None, None
