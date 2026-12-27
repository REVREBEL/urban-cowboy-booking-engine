import unittest
from datetime import date

from connectors.tribe_connector import _safe_float, clean_html
from pipeline.normalize import (
    deduplicate_events,
    detect_status,
    haversine_miles,
    normalize_and_filter,
    normalize_datetime,
)


class TestEventsPipelineUnit(unittest.TestCase):
    def test_clean_html_strips_tags_and_truncates(self):
        raw = "<p>Live <strong>Bluegrass</strong> &amp; Bonfire</p>"
        self.assertEqual(clean_html(raw), "Live Bluegrass & Bonfire")
        self.assertEqual(len(clean_html("x" * 500)), 300)

    def test_safe_float_handles_malformed_coords(self):
        self.assertEqual(_safe_float("42.1045"), 42.1045)
        self.assertIsNone(_safe_float("N/A"))
        self.assertIsNone(_safe_float(""))
        self.assertIsNone(_safe_float(None))

    def test_normalize_datetime_unifies_all_source_formats(self):
        # Tribe REST API (naive Eastern with space)
        self.assertEqual(
            normalize_datetime("2026-12-31 18:00:00"),
            "2026-12-31T18:00:00-05:00",
        )
        # ICS all-day date
        self.assertEqual(
            normalize_datetime("2026-07-04"),
            "2026-07-04T00:00:00-04:00",
        )
        # ICS UTC timestamp -> converted to Eastern
        self.assertEqual(
            normalize_datetime("2026-12-31T23:00:00Z"),
            "2026-12-31T18:00:00-05:00",
        )
        # IG ISO-8601 with offset
        self.assertEqual(
            normalize_datetime("2026-12-31T18:00:00-05:00"),
            "2026-12-31T18:00:00-05:00",
        )
        self.assertIsNone(normalize_datetime("not-a-date"))

    def test_detect_status_variants(self):
        self.assertEqual(detect_status("CANCELLED: Jazz Night", ""), "canceled")
        self.assertEqual(detect_status("Jazz Night", "Event was canceled due to snow"), "canceled")
        self.assertEqual(detect_status("Postponed: Dinner", ""), "postponed")
        self.assertEqual(detect_status("NYE Party (Sold Out)", ""), "sold_out")
        self.assertEqual(detect_status("Vinyl Night", "Free entry"), "scheduled")

    def test_normalize_filters_canceled_past_and_out_of_radius(self):
        ref_day = date(2026, 12, 26)
        raw = [
            {
                "event_id": "ok_on_prop",
                "source": "urban_cowboy_ig",
                "source_priority": 1,
                "title": "NYE Dinner",
                "start_datetime": "2026-12-31T19:00:00-05:00",
                "venue_name": "Urban Cowboy Lodge",
                "latitude": 42.1045,
                "longitude": -74.4426,
                "url": "https://instagram.com/p/1",
            },
            {
                "event_id": "canceled_1",
                "source": "upstate_vibe",
                "source_priority": 2,
                "title": "Canceled: Winter Hike",
                "start_datetime": "2026-12-29 10:00:00",
                "venue_name": "Slide Mountain",
                "latitude": 42.0,
                "longitude": -74.4,
                "url": "https://theupstatevibe.com/1",
            },
            {
                "event_id": "too_far",
                "source": "visit_ulster",
                "source_priority": 3,
                "title": "NYC Pop-up",
                "start_datetime": "2026-12-30 18:00:00",
                "venue_name": "Manhattan",
                "latitude": 40.7128,
                "longitude": -74.0060,
                "url": "https://visitulstercountyny.com/2",
            },
            {
                "event_id": "past_ev",
                "source": "upstate_vibe",
                "source_priority": 2,
                "title": "Yesterday Show",
                "start_datetime": "2026-12-20 18:00:00",
                "venue_name": "Phoenicia Diner",
                "latitude": 42.083,
                "longitude": -74.31,
                "url": "https://theupstatevibe.com/old",
            },
            {
                "event_id": "missing_title",
                "source": "urban_cowboy_ig",
                "source_priority": 1,
                "title": None,
                "start_datetime": "2026-12-31T18:00:00-05:00",
                "venue_name": "Urban Cowboy Lodge",
            },
        ]

        cleaned, canceled_ids = normalize_and_filter(
            raw, max_miles=35.0, reference_date=ref_day, return_canceled=True
        )
        self.assertEqual([e["event_id"] for e in cleaned], ["ok_on_prop"])
        self.assertEqual(cleaned[0]["proximity_tier"], "On-Property")
        self.assertEqual(cleaned[0]["distance_miles"], 0.0)
        self.assertEqual(canceled_ids, ["canceled_1"])

    def test_deduplicate_case_insensitive_and_higher_priority_wins(self):
        # AC #3: Overlapping events across Visit Ulster (3) and Upstate Vibe (2) collapse; Priority 2 wins.
        events = [
            {
                "event_id": "ulster_1",
                "source": "visit_ulster",
                "source_priority": 3,
                "title": "LIVE BLUEGRASS AT PHOENICIA DINER",
                "start_datetime": "2026-12-28T19:00:00-05:00",
                "venue_name": "Phoenicia Diner",
            },
            {
                "event_id": "vibe_1",
                "source": "upstate_vibe",
                "source_priority": 2,
                "title": "Live Bluegrass at Phoenicia Diner",
                "start_datetime": "2026-12-28T19:00:00-05:00",
                "venue_name": "Phoenicia Diner, NY",
            },
        ]
        unique, superseded = deduplicate_events(events, return_superseded=True)
        self.assertEqual(len(unique), 1)
        self.assertEqual(unique[0]["event_id"], "vibe_1")
        self.assertEqual(superseded, ["ulster_1"])

    def test_deduplicate_does_not_collapse_distinct_tbd_venue_events(self):
        events = [
            {
                "event_id": "a",
                "source": "upstate_vibe",
                "source_priority": 2,
                "title": "Catskills Craft Fair",
                "start_datetime": "2026-12-29T12:00:00-05:00",
                "venue_name": "TBD",
            },
            {
                "event_id": "b",
                "source": "visit_ulster",
                "source_priority": 3,
                "title": "Catskills Craft Market",
                "start_datetime": "2026-12-29T14:00:00-05:00",
                "venue_name": "TBD",
            },
        ]
        unique = deduplicate_events(events)
        self.assertEqual(len(unique), 2)

    def test_haversine_known_distance(self):
        # Big Indian to Phoenicia (~7 miles)
        dist = haversine_miles(42.1045, -74.4426, 42.0837, -74.3104)
        self.assertTrue(5.0 <= dist <= 10.0, f"Unexpected distance: {dist}")


if __name__ == "__main__":
    unittest.main()
