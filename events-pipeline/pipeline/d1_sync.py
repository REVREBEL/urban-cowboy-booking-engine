import logging
import os
import re
from datetime import datetime, timezone

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

logger = logging.getLogger(__name__)
TABLE_NAME_RE = re.compile(r"^[a-zA-Z_][a-zA-Z0-9_]*$")


def _get_table_name() -> str:
    table = os.getenv("D1_EVENTS_TABLE", "ingested_events").strip()
    if not TABLE_NAME_RE.match(table):
        raise ValueError(f"Invalid D1_EVENTS_TABLE identifier: {table!r}")
    return table


def _build_session(api_token: str) -> requests.Session:
    session = requests.Session()
    retry = Retry(
        total=3,
        backoff_factor=1.0,
        status_forcelist=(429, 500, 502, 503, 504),
        allowed_methods=("POST",),
    )
    adapter = HTTPAdapter(max_retries=retry)
    session.mount("https://", adapter)
    session.headers.update(
        {
            "Authorization": f"Bearer {api_token}",
            "Content-Type": "application/json",
        }
    )
    return session


def _execute_d1(session: requests.Session, endpoint: str, sql: str, params: list) -> None:
    resp = session.post(endpoint, json={"sql": sql, "params": params}, timeout=15)
    resp.raise_for_status()
    body = resp.json()
    if not body.get("success"):
        raise RuntimeError(f"D1 query failed: {body.get('errors')}")


def sync_to_d1(
    events: list[dict],
    canceled_ids: list[str] | None = None,
    superseded_ids: list[str] | None = None,
) -> dict[str, int]:
    """Idempotently upsert active events and reconcile canceled/superseded unlocked rows in D1."""
    account_id = os.environ["CLOUDFLARE_ACCOUNT_ID"]
    database_id = os.environ["CLOUDFLARE_D1_DATABASE_ID"]
    api_token = os.environ["CLOUDFLARE_API_TOKEN"]
    table = _get_table_name()

    upsert_sql = f"""
    INSERT INTO {table} (
      event_id, source, source_priority, title, start_datetime, end_datetime,
      venue_name, address, latitude, longitude, distance_miles, proximity_tier,
      status, url, image_url, description, ingested_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(event_id) DO UPDATE SET
      source_priority = excluded.source_priority,
      title = excluded.title,
      start_datetime = excluded.start_datetime,
      end_datetime = excluded.end_datetime,
      venue_name = excluded.venue_name,
      address = excluded.address,
      latitude = excluded.latitude,
      longitude = excluded.longitude,
      distance_miles = excluded.distance_miles,
      proximity_tier = excluded.proximity_tier,
      status = excluded.status,
      url = excluded.url,
      image_url = excluded.image_url,
      description = excluded.description,
      updated_at = excluded.updated_at
    WHERE {table}.is_locked = 0;
    """

    cancel_sql = f"""
    UPDATE {table}
    SET status = 'canceled', is_hidden = 1, updated_at = ?
    WHERE event_id = ? AND is_locked = 0;
    """

    hide_superseded_sql = f"""
    UPDATE {table}
    SET is_hidden = 1, updated_at = ?
    WHERE event_id = ? AND is_locked = 0;
    """

    endpoint = (
        f"https://api.cloudflare.com/client/v4/accounts/{account_id}"
        f"/d1/database/{database_id}/query"
    )
    session = _build_session(api_token)
    now_iso = datetime.now(timezone.utc).isoformat()

    upserted = 0
    canceled_updated = 0
    superseded_hidden = 0
    failed = 0

    for ev in events:
        params = [
            ev["event_id"],
            ev["source"],
            ev["source_priority"],
            ev["title"],
            ev["start_datetime"],
            ev.get("end_datetime"),
            ev.get("venue_name"),
            ev.get("address"),
            ev.get("latitude"),
            ev.get("longitude"),
            ev.get("distance_miles"),
            ev.get("proximity_tier"),
            ev.get("status", "scheduled"),
            ev.get("url"),
            ev.get("image_url"),
            ev.get("description"),
            ev.get("ingested_at", now_iso),
            now_iso,
        ]
        try:
            _execute_d1(session, endpoint, upsert_sql, params)
            upserted += 1
        except Exception as exc:
            failed += 1
            logger.error("[D1] Upsert failed for %s: %s", ev.get("event_id"), exc)

    for event_id in canceled_ids or []:
        try:
            _execute_d1(session, endpoint, cancel_sql, [now_iso, event_id])
            canceled_updated += 1
        except Exception as exc:
            failed += 1
            logger.error("[D1] Cancel reconciliation failed for %s: %s", event_id, exc)

    for event_id in superseded_ids or []:
        try:
            _execute_d1(session, endpoint, hide_superseded_sql, [now_iso, event_id])
            superseded_hidden += 1
        except Exception as exc:
            failed += 1
            logger.error("[D1] Superseded duplicate reconciliation failed for %s: %s", event_id, exc)

    summary = {
        "upserted": upserted,
        "canceled_reconciled": canceled_updated,
        "superseded_hidden": superseded_hidden,
        "failed": failed,
    }
    print(f"[D1] Sync complete on table '{table}': {summary}")
    if failed > 0:
        raise RuntimeError(f"D1 sync completed with {failed} failed statement(s).")
    return summary
