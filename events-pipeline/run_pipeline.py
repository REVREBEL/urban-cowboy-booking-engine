import argparse
import json
import logging
import os
from pathlib import Path

from dotenv import load_dotenv

from connectors.ig_connector import fetch_ig_events
from connectors.tribe_connector import fetch_tribe_events
from pipeline.d1_sync import sync_to_d1
from pipeline.enrich import enrich_event_descriptions
from pipeline.moderation import moderate_events
from pipeline.normalize import deduplicate_events, normalize_and_filter
from pipeline.recurrence import consolidate_recurring_events

load_dotenv()

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO"),
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger("events_pipeline")

DEFAULT_OUTPUT = Path("events_output.json")
DEFAULT_RECONCILE = Path("canceled_events.json")


def fetch_and_prepare(output_path: Path = DEFAULT_OUTPUT, reconcile_path: Path = DEFAULT_RECONCILE) -> tuple[list[dict], list[str], list[str]]:
    raw_events: list[dict] = []

    # Source 1: Urban Cowboy Instagram (skip gracefully if token not provisioned)
    ig_token = os.getenv("IG_ACCESS_TOKEN")
    if ig_token and os.getenv("IG_USER_ID_LODGE"):
        raw_events.extend(
            fetch_ig_events(
                os.environ["IG_USER_ID_LODGE"],
                "Urban Cowboy Lodge",
                ig_token,
            )
        )
    if ig_token and os.getenv("IG_USER_ID_RALPHS"):
        raw_events.extend(
            fetch_ig_events(
                os.environ["IG_USER_ID_RALPHS"],
                "Ralph's Bar & Bowling",
                ig_token,
            )
        )
    if not ig_token:
        logger.info("[SKIP] IG_ACCESS_TOKEN not set. Running Tribe sources only.")

    # Source 2: The Upstate Vibe
    raw_events.extend(
        fetch_tribe_events("upstate_vibe", "https://theupstatevibe.com", priority=2)
    )

    # Source 3: Visit Ulster County
    raw_events.extend(
        fetch_tribe_events("visit_ulster", "https://visitulstercountyny.com", priority=3)
    )

    logger.info("Total raw events pulled: %d", len(raw_events))
    max_miles = float(os.getenv("MAX_RADIUS_MILES", "35.0"))
    enable_geocoding = os.getenv("ENABLE_GEOCODING", "1").strip().lower() in ("1", "true", "yes")
    enable_ai_enrichment = os.getenv("ENABLE_AI_ENRICHMENT", "1").strip().lower() in ("1", "true", "yes")
    enable_moderation = os.getenv("ENABLE_MODERATION", "1").strip().lower() in ("1", "true", "yes")
    check_mod_images = os.getenv("MODERATION_CHECK_IMAGES", "0").strip().lower() in ("1", "true", "yes")

    filtered, canceled_ids = normalize_and_filter(
        raw_events,
        max_miles=max_miles,
        return_canceled=True,
        enable_geocoding=enable_geocoding,
    )
    deduped, superseded_ids = deduplicate_events(filtered, return_superseded=True)
    consolidated, collapsed_ids = consolidate_recurring_events(deduped)
    enriched = enrich_event_descriptions(consolidated, enable_ai=enable_ai_enrichment)
    final_events, rejected_events = moderate_events(
        enriched,
        enable_openai=enable_moderation,
        check_images=check_mod_images,
    )
    rejected_ids = [r["id"] for r in rejected_events if r.get("id")]

    logger.info(
        "Final canonical events: %d (collapsed: %d, moderation rejected: %d, canceled: %d, superseded: %d)",
        len(final_events),
        len(collapsed_ids),
        len(rejected_events),
        len(canceled_ids),
        len(superseded_ids),
    )

    output_path.write_text(json.dumps(final_events, indent=2), encoding="utf-8")
    reconcile_path.write_text(
        json.dumps(
            {
                "canceled_ids": canceled_ids,
                "superseded_ids": superseded_ids + collapsed_ids + rejected_ids,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    return final_events, canceled_ids, superseded_ids


def run_sync(output_path: Path = DEFAULT_OUTPUT, reconcile_path: Path = DEFAULT_RECONCILE) -> None:
    if not (
        os.getenv("CLOUDFLARE_ACCOUNT_ID")
        and os.getenv("CLOUDFLARE_D1_DATABASE_ID")
        and os.getenv("CLOUDFLARE_API_TOKEN")
    ):
        logger.info("[SKIP] Cloudflare D1 env vars not set. Skipping D1 sync.")
        return

    events = json.loads(output_path.read_text(encoding="utf-8"))
    reconcile = (
        json.loads(reconcile_path.read_text(encoding="utf-8"))
        if reconcile_path.exists()
        else {}
    )
    sync_to_d1(
        events,
        canceled_ids=reconcile.get("canceled_ids", []),
        superseded_ids=reconcile.get("superseded_ids", []),
    )


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Urban Cowboy Catskills automated events pipeline."
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--fetch-only",
        action="store_true",
        help="Fetch, normalize, consolidate, enrich, and write events_output.json without syncing to D1.",
    )
    mode.add_argument(
        "--sync-only",
        action="store_true",
        help="Sync previously validated events_output.json to Cloudflare D1 and run 3-month purge.",
    )
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--reconcile", type=Path, default=DEFAULT_RECONCILE)
    args = parser.parse_args()

    if args.sync_only:
        run_sync(args.output, args.reconcile)
    elif args.fetch_only:
        fetch_and_prepare(args.output, args.reconcile)
    else:
        fetch_and_prepare(args.output, args.reconcile)
        run_sync(args.output, args.reconcile)


if __name__ == "__main__":
    main()
