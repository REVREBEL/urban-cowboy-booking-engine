import json
import sqlite3
import unittest
from datetime import date

from connectors.tribe_connector import _safe_float, clean_html, normalize_address, parse_tribe_item
from pipeline.d1_sync import build_purge_sql, build_upsert_sql
from pipeline.enrich import derive_short_description, enrich_event_descriptions, is_light_description
from pipeline.geocode import resolve_event_coordinates
from pipeline.moderation import detect_adults_only_21, moderate_events
from pipeline.normalize import (
    deduplicate_events,
    detect_status,
    haversine_miles,
    normalize_and_filter,
    normalize_datetime,
)
from pipeline.recurrence import consolidate_recurring_events


class TestEventsPipelineUnit(unittest.TestCase):
    def test_clean_html_strips_tags_shortcodes_and_entities(self):
        raw = (
            '<p>[et_pb_section fb_built=&#8221;1&#8243;][et_pb_text]Hello '
            '<b>Catskills</b> &amp; Friends&#8217; Night![/et_pb_text][/et_pb_section]</p>'
        )
        self.assertEqual(clean_html(raw), "Hello Catskills & Friends\u2019 Night!")
        self.assertEqual(len(clean_html("x" * 500, max_len=300)), 300)

    def test_normalize_address_handles_province_typos_and_duplicate_zip(self):
        self.assertEqual(
            normalize_address(
                {"address": "46676 State Hwy 30 12438", "city": "Halcottsville", "state": "NY", "zip": "12438"}
            ),
            "46676 State Hwy 30, Halcottsville, NY, 12438",
        )
        self.assertEqual(
            normalize_address(
                {"address": "1070 Main St", "city": "Flieschmanns", "state": None, "zip": "12430"}
            ),
            "1070 Main St, Fleischmanns, NY, 12430",
        )
        self.assertEqual(
            normalize_address(
                {"address": "65 St. James Street", "city": "Kingston", "province": "NY", "zip": "12401"}
            ),
            "65 St. James Street, Kingston, NY, 12401",
        )
        self.assertEqual(
            normalize_address(
                {"address": "The Shanley Hotel 56 Main St, Napanoch, NY 12458", "city": "Napanoch", "state": "NY", "zip": "12458"}
            ),
            "The Shanley Hotel 56 Main St, Napanoch, NY 12458",
        )

    def test_parse_tribe_item_unescapes_venue_name_and_prefers_website_url(self):
        item = {
            "id": 249340,
            "slug": "nye-party",
            "title": "NYE with Chris Wells &#038; The Silver Spaceship",
            "start_date": "2026-12-31 21:00:00",
            "end_date": "2027-01-01 00:00:00",
            "venue": {
                "venue": "Oakley&#8217;s Wood-Fired Pizza &#038; Grill",
                "address": "44681 RT 28",
                "city": "Arkville",
                "state": "NY",
                "zip": "12406",
            },
            "description": "",
            "url": "https://visitulstercountyny.com/event/nye-party/",
            "website": "https://www.eventbrite.com/e/nye-party",
        }
        parsed = parse_tribe_item(item, "visit_ulster", priority=3)
        self.assertEqual(parsed["venue_name"], "Oakley\u2019s Wood-Fired Pizza & Grill")
        self.assertEqual(parsed["read_more_url"], "https://www.eventbrite.com/e/nye-party")
        self.assertEqual(parsed["source_slug"], "nye-party")
        self.assertEqual(parsed["external_id"], "249340")

    def test_safe_float_handles_malformed_coords(self):
        self.assertEqual(_safe_float("42.1045"), 42.1045)
        self.assertIsNone(_safe_float(""))
        self.assertIsNone(_safe_float(None))
        self.assertIsNone(_safe_float("not-a-number"))

    def test_haversine_known_distance(self):
        dist = haversine_miles(42.1045, -74.4426, 42.0812, -74.3102)
        self.assertGreater(dist, 5.0)
        self.assertLess(dist, 10.0)

    def test_detect_status_variants(self):
        self.assertEqual(detect_status("Cancelled: Trivia Night", ""), "canceled")
        self.assertEqual(detect_status("Trivia Night", "Event has been CANCELED"), "canceled")
        self.assertEqual(detect_status("Postponed Jazz", ""), "postponed")
        self.assertEqual(detect_status("NYE Dinner (SOLD OUT)", ""), "sold_out")
        self.assertEqual(detect_status("Live Folk Music", "Doors at 7pm"), "scheduled")

    def test_normalize_datetime_unifies_all_source_formats(self):
        self.assertEqual(normalize_datetime("2026-12-31 19:00:00"), "2026-12-31T19:00:00-05:00")
        self.assertEqual(normalize_datetime("2026-12-31"), "2026-12-31T00:00:00-05:00")
        self.assertEqual(normalize_datetime("2026-12-31T23:00:00Z"), "2026-12-31T18:00:00-05:00")
        self.assertEqual(normalize_datetime("2026-07-15T18:00:00-04:00"), "2026-07-15T18:00:00-04:00")
        self.assertIsNone(normalize_datetime("invalid-date"))

    def test_geocode_resolves_known_venue_title_prefix_and_town_fallback(self):
        lat, lon, src, inferred = resolve_event_coordinates(
            {"title": "Andes Hotel: Andes Farmers' Market", "venue_name": "TBD", "address": ""}
        )
        self.assertIsNotNone(lat)
        self.assertEqual(src, "known_venue")
        self.assertEqual(inferred, "Andes Hotel")

        lat2, lon2, src2, _ = resolve_event_coordinates(
            {"title": "Local Market", "venue_name": "Unknown Hall", "address": "1 Main St, Woodstock, NY, 12498"}
        )
        self.assertIsNotNone(lat2)
        self.assertEqual(src2, "town:woodstock")

    def test_google_places_text_search_resolves_and_caches_unknown_venue(self):
        import os
        import tempfile
        from pathlib import Path
        from unittest.mock import MagicMock, patch
        import pipeline.geocode as geo

        geo._RUNTIME_CACHE.clear()
        mock_resp = MagicMock()
        mock_resp.raise_for_status.return_value = None
        mock_resp.json.return_value = {
            "places": [
                {
                    "id": "ChIJTestPlace123",
                    "displayName": {"text": "Arrowood Farms"},
                    "formattedAddress": "236 Lower Whitfield Rd, Accord, NY 12404, USA",
                    "location": {"latitude": 41.8051, "longitude": -74.2412},
                }
            ]
        }
        mock_session = MagicMock()
        mock_session.post.return_value = mock_resp

        with tempfile.TemporaryDirectory() as tmpdir:
            cpath = Path(tmpdir) / "geo_cache.json"
            with patch.dict(os.environ, {"GOOGLE_MAPS_API_KEY": "test-gmaps-key"}):
                ev = {"title": "Arrowood Farms: Live Folk", "venue_name": "TBD", "address": ""}
                lat, lon, src, inferred = resolve_event_coordinates(
                    ev, enable_remote=True, session=mock_session, cache_path=cpath
                )
                self.assertEqual((lat, lon, src, inferred), (41.8051, -74.2412, "google_places", "Arrowood Farms"))
                self.assertEqual(ev["address"], "236 Lower Whitfield Rd, Accord, NY 12404, USA")
                self.assertEqual(mock_session.post.call_count, 1)
                call_kwargs = mock_session.post.call_args.kwargs
                self.assertEqual(call_kwargs["headers"]["X-Goog-Api-Key"], "test-gmaps-key")
                self.assertIn("locationBias", call_kwargs["json"])

                # Second call for same venue hits cache without another HTTP request
                ev2 = {"title": "Arrowood Farms: Live Folk", "venue_name": "TBD", "address": ""}
                lat2, lon2, src2, inferred2 = resolve_event_coordinates(
                    ev2, enable_remote=True, session=mock_session, cache_path=cpath
                )
                self.assertEqual((lat2, lon2, src2, inferred2), (41.8051, -74.2412, "google_places", "Arrowood Farms"))
                self.assertEqual(mock_session.post.call_count, 1)

    def test_consolidate_recurring_events_collapses_weekly_series(self):
        instances = [
            {
                "event_id": f"ev_{d}",
                "external_id": str(10002070 + i),
                "source_slug": "oakleys-weekly-specials",
                "source": "upstate_vibe",
                "source_priority": 2,
                "title": "Oakleys Weekly Specials",
                "start_datetime": f"2026-12-{d}T00:00:00-05:00",
                "end_datetime": f"2026-12-{d}T23:59:59-05:00",
                "venue_name": "Oakley's Wood-Fired Pizza & Grill",
                "address": "44681 RT 28, Arkville, NY, 12406",
                "url": f"https://theupstatevibe.com/event/oakleys-weekly-specials/2026-12-{d}/",
                "source_url": f"https://theupstatevibe.com/event/oakleys-weekly-specials/2026-12-{d}/",
            }
            for i, d in enumerate(["28", "29", "30", "31"])
        ]
        consolidated, collapsed = consolidate_recurring_events(instances)
        self.assertEqual(len(consolidated), 1)
        self.assertEqual(len(collapsed), 3)
        ev = consolidated[0]
        self.assertEqual(ev["recurrence_type"], "weekly")
        self.assertEqual(ev["weekdays"], [1, 2, 3, 4])  # Mon-Thu
        self.assertEqual(ev["recurrence_end_at"], "2026-12-31")
        rule = json.loads(ev["recurrence_rule"])
        self.assertEqual(rule["recurrenceRule"]["weekdays"], [1, 2, 3, 4])

    def test_enrich_derives_short_description_for_rich_copy_and_flags_light(self):
        self.assertTrue(is_light_description(""))
        self.assertTrue(is_light_description("Short blurb"))
        self.assertFalse(is_light_description("A" * 100))
        events = [
            {"event_id": "1", "source": "visit_ulster", "title": "Jazz", "description": "An all-star quartet plays jazz and funk. Doors open at 7pm with full bar service all evening long."},
            {"event_id": "2", "source": "upstate_vibe", "title": "Specials", "description": ""},
        ]
        enrich_event_descriptions(events, enable_ai=False)
        self.assertEqual(events[0]["short_description"], "An all-star quartet plays jazz and funk.")
        self.assertIsNone(events[1]["short_description"])

    def test_moderation_local_blocklist_and_21_plus_detection(self):
        self.assertTrue(detect_adults_only_21("Late Night DJ Set (21+)", ""))
        self.assertFalse(detect_adults_only_21("Family Farmers Market", "All ages welcome"))
        events = [
            {"id": "ok1", "source": "upstate_vibe", "external_key": "ok1", "title": "Vinyl Night (21+)", "description": "Cocktails and records"},
            {"id": "bad1", "source": "upstate_vibe", "external_key": "bad1", "title": "Tuesday Night Swingers Meetup", "description": "Adult mixer"},
        ]
        allowed, rejected = moderate_events(events, enable_openai=False)
        self.assertEqual([e["id"] for e in allowed], ["ok1"])
        self.assertTrue(allowed[0]["adults_only_21"])
        self.assertEqual([r["id"] for r in rejected], ["bad1"])

    def test_moderation_openai_omni_latest_and_cache(self):
        import os
        import tempfile
        from pathlib import Path
        from unittest.mock import MagicMock, patch

        resp_safe = MagicMock()
        resp_safe.raise_for_status.return_value = None
        resp_safe.json.return_value = {
            "results": [{"flagged": False, "categories": {"sexual": False}, "category_scores": {"sexual": 0.01}}]
        }
        resp_flagged = MagicMock()
        resp_flagged.raise_for_status.return_value = None
        resp_flagged.json.return_value = {
            "results": [{"flagged": True, "categories": {"sexual": True}, "category_scores": {"sexual": 0.92}}]
        }
        mock_session = MagicMock()
        mock_session.post.side_effect = [resp_safe, resp_flagged]

        events = [
            {"id": "e1", "source": "visit_ulster", "external_key": "e1", "title": "Jazz Quartet", "venue_name": "Bearsville", "description": "Live jazz"},
            {"id": "e2", "source": "visit_ulster", "external_key": "e2", "title": "Late Night Explicit Show", "venue_name": "Club X", "description": "Explicit content"},
        ]
        with tempfile.TemporaryDirectory() as tmpdir:
            cpath = Path(tmpdir) / "mod_cache.json"
            with patch.dict(os.environ, {"OPENAI_API_KEY": "test-openai-key"}):
                allowed, rejected = moderate_events(events, enable_openai=True, session=mock_session, cache_path=cpath)
                self.assertEqual([e["id"] for e in allowed], ["e1"])
                self.assertEqual([r["id"] for r in rejected], ["e2"])
                self.assertEqual(mock_session.post.call_count, 2)
                self.assertEqual(mock_session.post.call_args_list[0].kwargs["json"]["model"], "omni-moderation-latest")

                # Re-running hits cache without extra HTTP calls
                allowed2, rejected2 = moderate_events(events, enable_openai=True, session=mock_session, cache_path=cpath)
                self.assertEqual([e["id"] for e in allowed2], ["e1"])
                self.assertEqual([r["id"] for r in rejected2], ["e2"])
                self.assertEqual(mock_session.post.call_count, 2)

    def test_d1_upsert_and_3_month_purge_preserve_manual_and_locked_rows(self):
        conn = sqlite3.connect(":memory:")
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.executescript(
            """
            CREATE TABLE events (
              id TEXT PRIMARY KEY NOT NULL,
              tenant_id TEXT NOT NULL,
              location_id TEXT,
              title TEXT NOT NULL,
              slug TEXT,
              short_description TEXT,
              long_description TEXT,
              description TEXT,
              read_more_url TEXT,
              adults_only_21 INTEGER DEFAULT 0,
              venue_type TEXT NOT NULL DEFAULT 'unknown',
              venue_outlet_id TEXT,
              venue_building_id TEXT,
              venue_name TEXT,
              venue TEXT,
              venue_address TEXT,
              time_zone TEXT NOT NULL DEFAULT 'America/New_York',
              starts_at TEXT NOT NULL,
              ends_at TEXT,
              recurrence_type TEXT NOT NULL DEFAULT 'one_time',
              repeat_every INTEGER NOT NULL DEFAULT 1,
              recurrence_end_at TEXT,
              recurrence_rule TEXT,
              display_flag INTEGER NOT NULL DEFAULT 1,
              status TEXT NOT NULL DEFAULT 'draft',
              source TEXT,
              external_key TEXT,
              latitude REAL,
              longitude REAL,
              distance_miles REAL,
              proximity_tier TEXT,
              source_image_url TEXT,
              is_locked INTEGER NOT NULL DEFAULT 0,
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL,
              mutation_version TEXT NOT NULL,
              UNIQUE(tenant_id, id),
              UNIQUE(tenant_id, source, external_key)
            );
            CREATE TABLE event_recurrence_weekdays (
              tenant_id TEXT NOT NULL,
              event_id TEXT NOT NULL,
              weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
              updated_at TEXT NOT NULL,
              PRIMARY KEY(tenant_id, event_id, weekday),
              FOREIGN KEY(tenant_id, event_id) REFERENCES events(tenant_id, id) ON DELETE CASCADE
            );
            """
        )
        upsert = build_upsert_sql("events")
        # 1. Old ingested one-time (>3 months ago) -> MUST BE PURGED
        conn.execute(upsert, [
            "old_one", "urban-cowboy", "loc1", "Old Show", "old-show",
            None, None, None, None, 0, "offsite", "Venue", "Venue", "Addr",
            "America/New_York", "2020-01-01T20:00:00.000Z", "2020-01-01T22:00:00.000Z",
            "one_time", 1, None, "{}", 0, "draft",
            "visit_ulster", "old_one", 42.0, -74.0, 10.0, "Short Drive (<20 mi)",
            None, "2020-01-01T00:00:00Z", "2020-01-01T00:00:00Z", "v1"
        ])
        # 2. Old ingested recurring (>3 months past recurrence_end_at) -> MUST BE PURGED (+ cascade weekdays)
        conn.execute(upsert, [
            "old_rec", "urban-cowboy", "loc1", "Old Weekly", "old-weekly",
            None, None, None, None, 0, "offsite", "Venue", "Venue", "Addr",
            "America/New_York", "2020-01-01T20:00:00.000Z", None,
            "weekly", 1, "2020-02-01", "{}", 0, "draft",
            "upstate_vibe", "series:old-weekly", 42.0, -74.0, 10.0, "Short Drive (<20 mi)",
            None, "2020-01-01T00:00:00Z", "2020-01-01T00:00:00Z", "v1"
        ])
        conn.execute("INSERT INTO event_recurrence_weekdays VALUES ('urban-cowboy', 'old_rec', 2, '2020-01-01')")
        # 3. Old recurring that STILL has future dates -> MUST STAY
        conn.execute(upsert, [
            "active_rec", "urban-cowboy", "loc1", "Ongoing Weekly", "ongoing-weekly",
            None, None, None, None, 0, "offsite", "Venue", "Venue", "Addr",
            "America/New_York", "2020-01-01T20:00:00.000Z", None,
            "weekly", 1, "2030-12-31", "{}", 0, "draft",
            "upstate_vibe", "series:ongoing-weekly", 42.0, -74.0, 10.0, "Short Drive (<20 mi)",
            None, "2020-01-01T00:00:00Z", "2020-01-01T00:00:00Z", "v1"
        ])
        # 4. Old manual staff event (source IS NULL) -> MUST STAY
        conn.execute(upsert, [
            "manual_old", "urban-cowboy", "loc1", "Staff Event", "staff-event",
            None, None, None, None, 0, "offsite", "Venue", "Venue", "Addr",
            "America/New_York", "2020-01-01T20:00:00.000Z", None,
            "one_time", 1, None, "{}", 1, "published",
            None, None, None, None, None, None,
            None, "2020-01-01T00:00:00Z", "2020-01-01T00:00:00Z", "v1"
        ])

        conn.execute(build_purge_sql("events", retention_days=90), ["urban-cowboy"])
        remaining = sorted(r[0] for r in conn.execute("SELECT id FROM events").fetchall())
        self.assertEqual(remaining, ["active_rec", "manual_old"])
        self.assertEqual(conn.execute("SELECT COUNT(*) FROM event_recurrence_weekdays WHERE event_id='old_rec'").fetchone()[0], 0)

    def test_normalize_filters_canceled_past_and_out_of_radius(self):
        ref_day = date(2026, 12, 27)
        events = [
            {
                "event_id": "keep1",
                "source": "upstate_vibe",
                "source_priority": 2,
                "title": "Phoenicia Folk Night",
                "start_datetime": "2026-12-28 20:00:00",
                "venue_name": "Phoenicia Diner",
                "latitude": None,
                "longitude": None,
            },
            {
                "event_id": "cancel1",
                "source": "upstate_vibe",
                "source_priority": 2,
                "title": "CANCELED: Winter Market",
                "start_datetime": "2026-12-29 10:00:00",
                "venue_name": "Big Indian",
                "latitude": 42.1045,
                "longitude": -74.4426,
            },
            {
                "event_id": "far1",
                "source": "visit_ulster",
                "source_priority": 3,
                "title": "NYC Concert",
                "start_datetime": "2026-12-29 20:00:00",
                "venue_name": "MSG",
                "latitude": 40.7505,
                "longitude": -73.9934,
            },
            {
                "event_id": "past1",
                "source": "visit_ulster",
                "source_priority": 3,
                "title": "Yesterday Party",
                "start_datetime": "2026-12-26 20:00:00",
                "venue_name": "Lodge",
                "latitude": 42.1045,
                "longitude": -74.4426,
            },
        ]
        cleaned, canceled = normalize_and_filter(
            events, max_miles=35.0, reference_date=ref_day, return_canceled=True
        )
        self.assertEqual([e["event_id"] for e in cleaned], ["keep1"])
        self.assertEqual(canceled, ["cancel1"])
        self.assertEqual(cleaned[0]["proximity_tier"], "Short Drive (<20 mi)")
        self.assertIsNotNone(cleaned[0]["distance_miles"])

    def test_deduplicate_case_insensitive_and_higher_priority_wins(self):
        events = [
            {
                "event_id": "p3_id",
                "source": "visit_ulster",
                "source_priority": 3,
                "title": "live bluegrass night",
                "start_datetime": "2026-12-30T19:00:00-05:00",
                "venue_name": "urban cowboy lodge",
            },
            {
                "event_id": "p1_id",
                "source": "urban_cowboy_ig",
                "source_priority": 1,
                "title": "Live Bluegrass Night",
                "start_datetime": "2026-12-30T19:00:00-05:00",
                "venue_name": "Urban Cowboy Lodge",
            },
        ]
        unique, superseded = deduplicate_events(events, return_superseded=True)
        self.assertEqual([e["event_id"] for e in unique], ["p1_id"])
        self.assertEqual(superseded, ["p3_id"])

    def test_deduplicate_does_not_collapse_distinct_tbd_venue_events(self):
        events = [
            {
                "event_id": "a",
                "source": "upstate_vibe",
                "source_priority": 2,
                "title": "Catskills Winter Hike",
                "start_datetime": "2026-12-30T10:00:00-05:00",
                "venue_name": "TBD",
            },
            {
                "event_id": "b",
                "source": "visit_ulster",
                "source_priority": 3,
                "title": "Catskills Winter Market",
                "start_datetime": "2026-12-30T10:00:00-05:00",
                "venue_name": "TBD",
            },
        ]
        unique, superseded = deduplicate_events(events, return_superseded=True)
        self.assertEqual(len(unique), 2)
        self.assertEqual(superseded, [])


if __name__ == "__main__":
    unittest.main()
