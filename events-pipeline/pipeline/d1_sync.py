import logging
import os
import re
import uuid
from datetime import datetime, timezone

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

logger = logging.getLogger(__name__)
TABLE_NAME_RE = re.compile(r"^[a-zA-Z_][a-zA-Z0-9_]*$")
VALID_STATUSES = {"draft", "published", "archived"}


def _get_table_name() -> str:
    table = os.getenv("D1_EVENTS_TABLE", "events").strip()
    if not TABLE_NAME_RE.match(table):
        raise ValueError(f"Invalid D1_EVENTS_TABLE identifier: {table!r}")
    return table


def _get_default_status() -> tuple[str, int]:
    status = os.getenv("DEFAULT_EVENT_STATUS", "draft").strip().lower()
    if status not in VALID_STATUSES:
        status = "draft"
    display_flag = 1 if status == "published" else 0
    return status, display_flag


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


def _execute_d1(session: requests.Session, endpoint: str, sql: str, params: list) -> dict:
    resp = session.post(endpoint, json={"sql": sql, "params": params}, timeout=15)
    resp.raise_for_status()
    body = resp.json()
    if not body.get("success"):
        raise RuntimeError(f"D1 query failed: {body.get('errors')}")
    return body


def build_upsert_sql(table: str = "events") -> str:
    return f"""
    INSERT INTO {table} (
      id, tenant_id, location_id, title, slug,
      short_description, long_description, description, read_more_url,
      adults_only_21, venue_type, venue_name, venue, venue_address,
      time_zone, starts_at, ends_at,
      recurrence_type, repeat_every, recurrence_end_at, recurrence_rule,
      display_flag, status,
      source, external_key, latitude, longitude, distance_miles, proximity_tier,
      source_image_url, is_locked, created_at, updated_at, mutation_version
    ) VALUES (
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, 0, ?, ?, ?
    )
    ON CONFLICT(tenant_id, source, external_key) DO UPDATE SET
      title = excluded.title,
      short_description = COALESCE(excluded.short_description, {table}.short_description),
      long_description = COALESCE(excluded.long_description, {table}.long_description),
      description = COALESCE(excluded.description, {table}.description),
      read_more_url = excluded.read_more_url,
      venue_type = excluded.venue_type,
      venue_name = excluded.venue_name,
      venue = excluded.venue,
      venue_address = excluded.venue_address,
      starts_at = excluded.starts_at,
      ends_at = excluded.ends_at,
      recurrence_type = excluded.recurrence_type,
      repeat_every = excluded.repeat_every,
      recurrence_end_at = excluded.recurrence_end_at,
      recurrence_rule = excluded.recurrence_rule,
      latitude = excluded.latitude,
      longitude = excluded.longitude,
      distance_miles = excluded.distance_miles,
      proximity_tier = excluded.proximity_tier,
      source_image_url = excluded.source_image_url,
      updated_at = excluded.updated_at,
      mutation_version = excluded.mutation_version
    WHERE {table}.is_locked = 0;
    """


def build_purge_sql(table: str = "events", retention_days: int = 90) -> str:
    """
    Purge only ingested, unlocked events (`source IS NOT NULL AND is_locked = 0`)
    whose final occurrence ended more than `retention_days` (default 90 / ~3 months) ago.
    Matching rows in `event_recurrence_weekdays` are removed automatically via ON DELETE CASCADE.
    """
    days = int(retention_days)
    return f"""
    DELETE FROM {table}
    WHERE tenant_id = ?
      AND source IS NOT NULL
      AND is_locked = 0
      AND (
        (recurrence_type = 'one_time' AND julianday(COALESCE(ends_at, starts_at)) < julianday('now', '-{days} days'))
        OR
        (recurrence_type <> 'one_time' AND recurrence_end_at IS NOT NULL AND julianday(recurrence_end_at) < julianday('now', '-{days} days'))
      );
    """


def sync_to_d1(
    events: list[dict],
    canceled_ids: list[str] | None = None,
    superseded_ids: list[str] | None = None,
    retention_days: int | None = None,
) -> dict[str, int]:
    """
    Idempotently upsert consolidated events into `events` + `event_recurrence_weekdays`,
    reconcile canceled/superseded unlocked rows, and purge ingested events >3 months past.
    """
    account_id = os.environ["CLOUDFLARE_ACCOUNT_ID"]
    database_id = os.environ["CLOUDFLARE_D1_DATABASE_ID"]
    api_token = os.environ["CLOUDFLARE_API_TOKEN"]
    tenant_id = os.getenv("D1_TENANT_ID", "urban-cowboy")
    location_id = os.getenv("D1_LOCATION_ID", "6abc9142d98b325b2821ca23")
    table = _get_table_name()
    default_status, default_display_flag = _get_default_status()
    purge_days = retention_days if retention_days is not None else int(os.getenv("PURGE_RETENTION_DAYS", "90"))

    upsert_sql = build_upsert_sql(table)
    delete_weekdays_sql = """
    DELETE FROM event_recurrence_weekdays
    WHERE tenant_id = ? AND event_id = ?
      AND EXISTS (
        SELECT 1 FROM events e
        WHERE e.tenant_id = event_recurrence_weekdays.tenant_id
          AND e.id = event_recurrence_weekdays.event_id
          AND e.is_locked = 0
      );
    """
    insert_weekday_sql = """
    INSERT OR IGNORE INTO event_recurrence_weekdays (tenant_id, event_id, weekday, updated_at)
    SELECT ?, ?, ?, ?
    WHERE EXISTS (
      SELECT 1 FROM events e
      WHERE e.tenant_id = ? AND e.id = ? AND e.is_locked = 0 AND e.recurrence_type <> 'one_time'
    );
    """
    archive_sql = f"""
    UPDATE {table}
    SET status = 'archived', display_flag = 0, updated_at = ?
    WHERE tenant_id = ? AND source IS NOT NULL AND is_locked = 0
      AND (id = ? OR external_key = ?);
    """
    purge_sql = build_purge_sql(table, retention_days=purge_days)

    endpoint = (
        f"https://api.cloudflare.com/client/v4/accounts/{account_id}"
        f"/d1/database/{database_id}/query"
    )
    session = _build_session(api_token)
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")

    upserted = 0
    weekdays_synced = 0
    archived = 0
    purged = 0
    failed = 0

    for ev in events:
        tid = ev.get("tenant_id", tenant_id)
        lid = ev.get("location_id", location_id)
        ev_id = ev.get("id") or ev["event_id"]
        ext_key = ev.get("external_key") or ev_id
        params = [
            ev_id,
            tid,
            lid,
            ev["title"],
            ev["slug"],
            ev.get("short_description"),
            ev.get("long_description"),
            ev.get("description"),
            ev.get("read_more_url") or ev.get("url"),
            1 if ev.get("adults_only_21") else 0,
            ev.get("venue_type", "offsite" if ev.get("venue_name") else "unknown"),
            ev.get("venue_name"),
            ev.get("venue") or ev.get("venue_name"),
            ev.get("venue_address") or ev.get("address"),
            ev.get("time_zone", "America/New_York"),
            ev["starts_at"],
            ev.get("ends_at"),
            ev.get("recurrence_type", "one_time"),
            int(ev.get("repeat_every", 1)),
            ev.get("recurrence_end_at"),
            ev.get("recurrence_rule"),
            default_display_flag,
            default_status,
            ev["source"],
            ext_key,
            ev.get("latitude"),
            ev.get("longitude"),
            ev.get("distance_miles"),
            ev.get("proximity_tier"),
            ev.get("source_image_url") or ev.get("image_url"),
            now_iso,
            now_iso,
            str(uuid.uuid4()),
        ]
        try:
            _execute_d1(session, endpoint, upsert_sql, params)
            upserted += 1

            # Sync weekday rows cleanly (0 rows for one_time so event_recurrence_violations stays empty)
            _execute_d1(session, endpoint, delete_weekdays_sql, [tid, ev_id])
            for wd in ev.get("weekdays") or []:
                _execute_d1(session, endpoint, insert_weekday_sql, [tid, ev_id, int(wd), now_iso, tid, ev_id])
                weekdays_synced += 1
        except Exception as exc:
            failed += 1
            logger.error("[D1] Upsert failed for %s: %s", ev_id, exc)

    for key in (canceled_ids or []) + (superseded_ids or []):
        try:
            _execute_d1(session, endpoint, archive_sql, [now_iso, tenant_id, key, key])
            archived += 1
        except Exception as exc:
            failed += 1
            logger.error("[D1] Archive reconciliation failed for %s: %s", key, exc)

    # 3-month past purge for ingested, unlocked events with no future occurrences
    try:
        purge_res = _execute_d1(session, endpoint, purge_sql, [tenant_id])
        results = purge_res.get("result") or []
        if results and isinstance(results[0], dict):
            purged = int((results[0].get("meta") or {}).get("changes", 0))
    except Exception as exc:
        failed += 1
        logger.error("[D1] 3-month purge failed: %s", exc)

    summary = {
        "upserted": upserted,
        "weekdays_synced": weekdays_synced,
        "archived_reconciled": archived,
        "purged_expired": purged,
        "failed": failed,
    }
    print(f"[D1] Sync complete on table '{table}': {summary}")
    if failed > 0:
        raise RuntimeError(f"D1 sync completed with {failed} failed statement(s).")
    return summary
