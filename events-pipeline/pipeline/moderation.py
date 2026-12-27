import json
import logging
import os
import re
from pathlib import Path

import requests

logger = logging.getLogger(__name__)

OPENAI_MODERATION_URL = "https://api.openai.com/v1/moderations"
OPENAI_MODERATION_MODEL = os.getenv("OPENAI_MODERATION_MODEL", "omni-moderation-latest")
DEFAULT_MODERATION_CACHE = Path(os.getenv("MODERATION_CACHE_PATH", "moderation_cache.json"))

# Layer 1: Deterministic off-brand / adult meetup blocklist for a boutique hotel guest calendar.
OFF_BRAND_PATTERNS = [
    re.compile(r"\bswinger(?:s)?\b", re.IGNORECASE),
    re.compile(r"\blifestyle\s+(?:party|parties|meetup|meetups|night|club|mixer)\b", re.IGNORECASE),
    re.compile(r"\b(?:fetish|bdsm|kink|erotic|strip\s*club|adult\s+entertainment|nsfw)\b", re.IGNORECASE),
    re.compile(r"\b(?:nude|nudist|clothing[\s-]optional)\s+(?:party|night|meetup|event|mixer)\b", re.IGNORECASE),
]

ADULTS_21_RE = re.compile(
    r"(?:\b21\s*\+(?!\d)|\b(?:21\s+and\s+(?:over|up)|ages?\s+21\s*\+|must\s+be\s+21|21\s*&\s*over)\b)",
    re.IGNORECASE,
)


def detect_adults_only_21(title: str | None, description: str | None) -> bool:
    combined = f"{title or ''} {description or ''}"
    return bool(ADULTS_21_RE.search(combined))


def _local_block_reason(ev: dict) -> str | None:
    combined = " ".join(
        str(ev.get(k) or "") for k in ("title", "venue_name", "description", "long_description")
    )
    for pat in OFF_BRAND_PATTERNS:
        match = pat.search(combined)
        if match:
            return f"local_blocklist:{match.group(0).lower()}"
    return None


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
        logger.debug("Could not persist moderation cache %s: %s", cache_path, exc)


def check_openai_moderation(
    text: str,
    api_key: str,
    image_url: str | None = None,
    session: requests.Session | None = None,
    sexual_threshold: float = 0.25,
) -> tuple[bool, str | None]:
    """
    Call OpenAI's free `/v1/moderations` endpoint with `omni-moderation-latest`.
    Returns (is_allowed, reject_reason).
    """
    http = session or requests.Session()
    input_items: list[dict] = [{"type": "text", "text": text}]
    if image_url:
        input_items.append({"type": "image_url", "image_url": {"url": image_url}})

    try:
        resp = http.post(
            OPENAI_MODERATION_URL,
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": OPENAI_MODERATION_MODEL,
                "input": input_items,
            },
            timeout=15,
        )
        resp.raise_for_status()
        results = (resp.json() or {}).get("results") or []
        if not results:
            return True, None
        result = results[0]
        if result.get("flagged"):
            flagged_cats = [k for k, v in (result.get("categories") or {}).items() if v]
            return False, f"openai_flagged:{','.join(flagged_cats) or 'flagged'}"

        scores = result.get("category_scores") or {}
        if float(scores.get("sexual", 0.0) or 0.0) >= sexual_threshold:
            return False, f"openai_score:sexual={scores.get('sexual'):.2f}"
        if float(scores.get("sexual/minors", 0.0) or 0.0) >= 0.05:
            return False, "openai_score:sexual/minors"
        return True, None
    except Exception as exc:
        logger.warning("[MODERATION] OpenAI moderation call failed (%s); allowing after local check.", exc)
        return True, None


def moderate_events(
    events: list[dict],
    enable_openai: bool = False,
    check_images: bool = False,
    sexual_threshold: float | None = None,
    session: requests.Session | None = None,
    cache_path: Path | None = None,
) -> tuple[list[dict], list[dict]]:
    """
    Screen events through Layer 1 (local hospitality blocklist + 21+ detection) and
    Layer 2 (OpenAI `omni-moderation-latest` when `enable_openai=True` and `OPENAI_API_KEY` is set).

    Returns (allowed_events, rejected_records).
    """
    api_key = os.getenv("OPENAI_API_KEY", "").strip() if enable_openai else ""
    threshold = (
        sexual_threshold
        if sexual_threshold is not None
        else float(os.getenv("MODERATION_SEXUAL_THRESHOLD", "0.25"))
    )
    cpath = cache_path or DEFAULT_MODERATION_CACHE
    cache = _load_cache(cpath) if (enable_openai and api_key) else {}

    if enable_openai and not api_key:
        logger.info("[MODERATION] OPENAI_API_KEY not set; running Layer 1 local filter only.")

    allowed: list[dict] = []
    rejected: list[dict] = []

    for ev in events:
        ev["adults_only_21"] = detect_adults_only_21(
            ev.get("title"), ev.get("long_description") or ev.get("description")
        )

        # Layer 1: Deterministic brand-safety check
        local_reason = _local_block_reason(ev)
        if local_reason:
            logger.info("[MODERATION] Rejected %r (%s)", ev.get("title"), local_reason)
            rejected.append({"id": ev.get("id") or ev.get("event_id"), "title": ev.get("title"), "reason": local_reason})
            continue

        # Layer 2: OpenAI omni-moderation-latest (free endpoint, cached per unique event)
        if enable_openai and api_key:
            cache_key = f"{ev.get('source', '')}:{ev.get('external_key') or ev.get('event_id', '')}"
            if cache_key in cache:
                entry = cache[cache_key]
                is_ok, reason = bool(entry.get("allowed", True)), entry.get("reason")
            else:
                text_payload = (
                    f"Title: {ev.get('title') or ''}\n"
                    f"Venue: {ev.get('venue_name') or ''}\n"
                    f"Description: {ev.get('long_description') or ev.get('description') or ''}"
                ).strip()
                img_url = (ev.get("source_image_url") or ev.get("image_url")) if check_images else None
                is_ok, reason = check_openai_moderation(
                    text_payload,
                    api_key=api_key,
                    image_url=img_url,
                    session=session,
                    sexual_threshold=threshold,
                )
                cache[cache_key] = {"allowed": is_ok, "reason": reason}
                _save_cache(cpath, cache)

            if not is_ok:
                logger.info("[MODERATION] Rejected %r (%s)", ev.get("title"), reason)
                rejected.append({"id": ev.get("id") or ev.get("event_id"), "title": ev.get("title"), "reason": reason})
                continue

        allowed.append(ev)

    return allowed, rejected
