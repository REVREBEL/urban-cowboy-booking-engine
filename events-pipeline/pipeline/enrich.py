import json
import logging
import os
import re
from pathlib import Path

from pydantic import BaseModel, Field

try:
    from google import genai
    from google.genai import types
except ImportError:  # pragma: no cover - optional for minimal local unit-test environments
    genai = None
    types = None

logger = logging.getLogger(__name__)

DEFAULT_LIGHT_THRESHOLD = int(os.getenv("LIGHT_DESCRIPTION_CHARS", "80"))
DEFAULT_ENRICH_CACHE = Path(os.getenv("ENRICH_CACHE_PATH", "description_enrichment_cache.json"))


class EnrichedEventCopy(BaseModel):
    found_verifiable_info: bool = Field(
        description="True only if verifiable facts about the event or venue were found."
    )
    short_description: str | None = Field(
        default=None,
        description="One punchy, hospitality-grade sentence (max 140 chars) for the event card.",
    )
    long_description: str | None = Field(
        default=None,
        description="Two to three factual sentences (max 400 chars) describing what guests can expect.",
    )


def derive_short_description(text: str | None, max_len: int = 160) -> str:
    """Extract a clean one-sentence short_description from an existing full description."""
    clean = re.sub(r"\s+", " ", (text or "")).strip()
    if not clean:
        return ""
    # Split on first sentence boundary if it produces a meaningful sentence
    match = re.match(r"^(.+?[.!?])(?:\s|$)", clean)
    if match and 25 <= len(match.group(1)) <= max_len:
        return match.group(1)
    if len(clean) <= max_len:
        return clean
    return clean[: max_len - 1].rsplit(" ", 1)[0].rstrip(" ,;:-") + "…"


def is_light_description(description: str | None, threshold: int = DEFAULT_LIGHT_THRESHOLD) -> bool:
    clean = re.sub(r"\s+", " ", (description or "")).strip()
    return len(clean) < threshold


def _load_cache(cache_path: Path) -> dict[str, dict]:
    if not cache_path.exists():
        return {}
    try:
        data = json.loads(cache_path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _save_cache(cache_path: Path, data: dict[str, dict]) -> None:
    try:
        cache_path.write_text(json.dumps(data, indent=2, sort_keys=True), encoding="utf-8")
    except Exception as exc:
        logger.debug("Could not persist enrichment cache %s: %s", cache_path, exc)


def enrich_event_descriptions(
    events: list[dict],
    enable_ai: bool = False,
    light_threshold: int = DEFAULT_LIGHT_THRESHOLD,
    cache_path: Path | None = None,
) -> list[dict]:
    """
    Populate `short_description`, `long_description`, and `description` for every event.
    - Events with sufficient descriptions (>= threshold chars) derive `short_description` locally.
    - Events with missing or light descriptions (< threshold chars) are enriched via
      Gemini (`gemini-2.5-flash` with Google Search grounding) when `enable_ai=True` and
      `GEMINI_API_KEY` is configured, cached by `(source, external_key)`.
    """
    cpath = cache_path or DEFAULT_ENRICH_CACHE
    cache = _load_cache(cpath) if enable_ai else {}

    api_key = os.getenv("GEMINI_API_KEY") if enable_ai else None
    client = genai.Client(api_key=api_key) if (enable_ai and api_key and genai and types) else None
    if enable_ai and client is None:
        logger.info("[ENRICH] GEMINI_API_KEY or google-genai unavailable; skipping AI description lookup.")

    enriched_count = 0
    for ev in events:
        existing_desc = (ev.get("description") or "").strip()
        if not is_light_description(existing_desc, threshold=light_threshold):
            ev["short_description"] = derive_short_description(existing_desc)
            ev["long_description"] = existing_desc
            ev["description"] = existing_desc
            ev["description_enriched"] = False
            continue

        # Light or missing description
        cache_key = f"{ev.get('source', '')}:{ev.get('external_key') or ev.get('event_id', '')}"
        if cache_key in cache:
            cached = cache[cache_key]
            if cached.get("long_description"):
                ev["short_description"] = cached["short_description"]
                ev["long_description"] = cached["long_description"]
                ev["description"] = cached["long_description"]
                ev["description_enriched"] = True
                continue

        if client is None:
            ev["short_description"] = derive_short_description(existing_desc) or None
            ev["long_description"] = existing_desc or None
            ev["description"] = existing_desc or None
            ev["description_enriched"] = False
            continue

        prompt = (
            "You are writing concise, warm, boutique-hotel guest calendar copy for Urban Cowboy Lodge "
            "in the Catskills (Big Indian, NY).\n"
            "Look up verifiable details about this local event using Google Search and write:\n"
            "1. short_description: 1 punchy sentence (<=140 chars) for an event card.\n"
            "2. long_description: 2-3 factual sentences (<=400 chars) on what guests can expect.\n"
            "Rules:\n"
            "- NEVER invent ticket prices, times, performers, or menu items not verified by search.\n"
            "- If you cannot find verifiable info about the event or venue, set found_verifiable_info=false.\n\n"
            f"Event Title: {ev.get('title')}\n"
            f"Venue: {ev.get('venue_name') or 'Unknown'}\n"
            f"Address: {ev.get('venue_address') or ev.get('address') or 'Catskills, NY'}\n"
            f"Start (ET): {ev.get('start_datetime')}\n"
            f"URL: {ev.get('read_more_url') or ev.get('url') or ''}\n"
            f"Existing Light Description: {existing_desc or '(none)'}"
        )

        try:
            resp = client.models.generate_content(
                model="gemini-2.5-flash",
                contents=prompt,
                config=types.GenerateContentConfig(
                    tools=[types.Tool(google_search=types.GoogleSearch())],
                    response_mime_type="application/json",
                    response_schema=EnrichedEventCopy,
                    temperature=0.2,
                ),
            )
            parsed = json.loads(resp.text) if resp.text else {}
            if parsed.get("found_verifiable_info") and parsed.get("long_description"):
                short_d = (parsed.get("short_description") or derive_short_description(parsed["long_description"]))[:160]
                long_d = parsed["long_description"][:400]
                ev["short_description"] = short_d
                ev["long_description"] = long_d
                ev["description"] = long_d
                ev["description_enriched"] = True
                cache[cache_key] = {"short_description": short_d, "long_description": long_d}
                _save_cache(cpath, cache)
                enriched_count += 1
                continue
        except Exception as exc:
            logger.warning("[ENRICH] Gemini lookup failed for %r: %s", ev.get("title"), exc)

        ev["short_description"] = derive_short_description(existing_desc) or None
        ev["long_description"] = existing_desc or None
        ev["description"] = existing_desc or None
        ev["description_enriched"] = False

    if enriched_count:
        logger.info("[ENRICH] Enriched %d event(s) with Gemini Search grounding.", enriched_count)
    return events
