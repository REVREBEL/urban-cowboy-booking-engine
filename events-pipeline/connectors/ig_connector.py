import hashlib
import json
import logging
import os
from datetime import datetime, timezone

import requests
from pydantic import BaseModel, Field

try:
    from google import genai
    from google.genai import types
except ImportError:  # pragma: no cover - optional for minimal local unit-test environments
    genai = None
    types = None

logger = logging.getLogger(__name__)


class ExtractedIGEvent(BaseModel):
    is_event: bool = Field(
        description="True only if the post announces a specific dated public event."
    )
    title: str | None = None
    start_datetime: str | None = Field(
        description="ISO-8601 format with EST/EDT offset, e.g., 2026-12-31T18:00:00-05:00"
    )
    end_datetime: str | None = None
    venue_name: str | None = Field(
        description="Urban Cowboy Lodge or Ralph's Bar & Bowling"
    )
    description: str | None = None


def _venue_metadata(is_ralphs: bool) -> dict:
    if is_ralphs:
        return {
            "venue_name": "Ralph's Bar & Bowling",
            "address": "822 Oliverea Rd, Big Indian, NY 12410",
            "latitude": float(os.getenv("RALPHS_LAT", "42.0942")),
            "longitude": float(os.getenv("RALPHS_LON", "-74.4435")),
        }
    return {
        "venue_name": "Urban Cowboy Lodge",
        "address": "37 Alpine Rd, Big Indian, NY 12410",
        "latitude": float(os.getenv("RESORT_LAT", "42.1045")),
        "longitude": float(os.getenv("RESORT_LON", "-74.4426")),
    }


def _build_llm_contents(prompt: str, post: dict, enable_vision: bool, session: requests.Session):
    if not enable_vision:
        return prompt
    media_url = post.get("media_url")
    media_type = (post.get("media_type") or "").upper()
    if not media_url or media_type == "VIDEO":
        return prompt
    try:
        img_resp = session.get(media_url, timeout=10)
        img_resp.raise_for_status()
        mime_type = img_resp.headers.get("Content-Type", "image/jpeg").split(";")[0].strip()
        if not mime_type.startswith("image/"):
            return prompt
        return [
            prompt,
            types.Part.from_bytes(data=img_resp.content, mime_type=mime_type),
        ]
    except Exception as exc:
        logger.warning("[urban_cowboy_ig] Could not fetch flyer image for post %s: %s", post.get("id"), exc)
        return prompt


def fetch_ig_events(
    ig_user_id: str,
    account_label: str,
    access_token: str,
    limit: int = 15,
    session: requests.Session | None = None,
) -> list[dict]:
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        logger.warning("[urban_cowboy_ig] GEMINI_API_KEY not set; skipping %s.", account_label)
        return []
    if genai is None or types is None:
        logger.error("[urban_cowboy_ig] google-genai package not installed; skipping %s.", account_label)
        return []

    http = session or requests.Session()
    url = f"https://graph.instagram.com/v21.0/{ig_user_id}/media"
    try:
        resp = http.get(
            url,
            params={
                "fields": "id,caption,timestamp,permalink,media_url,media_type",
                "limit": limit,
                "access_token": access_token,
            },
            timeout=15,
        )
        resp.raise_for_status()
        posts = resp.json().get("data", [])
    except Exception as exc:
        logger.error("[urban_cowboy_ig] Graph API request failed for %s: %s", account_label, exc)
        return []

    enable_vision = os.getenv("IG_ENABLE_VISION", "0").strip() in ("1", "true", "TRUE", "yes")
    client = genai.Client(api_key=api_key)
    events: list[dict] = []

    for post in posts:
        caption = (post.get("caption") or "").strip()
        if not caption and not (enable_vision and post.get("media_url")):
            continue

        prompt = (
            f"Analyze this Instagram post from {account_label} "
            f"(posted on {post.get('timestamp')}).\n"
            "Determine if it announces a specific dated public event "
            "(dinner, DJ night, live music, pop-up, festival).\n"
            "Ignore general room photos, aesthetic posts, or standing daily hours.\n"
            "Resolve relative dates (e.g. 'this Friday') using the post timestamp "
            "in America/New_York timezone.\n"
            f"Caption: {caption or '(No caption — inspect attached flyer image if provided)'}"
        )

        try:
            contents = _build_llm_contents(prompt, post, enable_vision, http)
            llm_resp = client.models.generate_content(
                model="gemini-2.5-flash",
                contents=contents,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=ExtractedIGEvent,
                    temperature=0.0,
                ),
            )
            if not llm_resp.text:
                continue
            parsed = json.loads(llm_resp.text)
        except Exception as exc:
            logger.warning(
                "[urban_cowboy_ig] Gemini extraction failed for post %s (%s); skipping post.",
                post.get("id"),
                exc,
            )
            continue

        title = (parsed.get("title") or "").strip()
        start_dt = (parsed.get("start_datetime") or "").strip()
        if not parsed.get("is_event") or not title or not start_dt:
            continue

        is_ralphs = "ralph" in (parsed.get("venue_name") or account_label).lower()
        venue_meta = _venue_metadata(is_ralphs)

        events.append(
            {
                "event_id": hashlib.sha256(f"ig:{post['id']}".encode()).hexdigest()[:16],
                "source": "urban_cowboy_ig",
                "source_priority": 1,
                "title": title,
                "start_datetime": start_dt,
                "end_datetime": parsed.get("end_datetime"),
                **venue_meta,
                "url": post.get("permalink"),
                "image_url": post.get("media_url"),
                "description": (parsed.get("description") or "")[:300],
                "ingested_at": datetime.now(timezone.utc).isoformat(),
            }
        )

    return events
