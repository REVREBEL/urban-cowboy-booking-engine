import json
import os
from datetime import datetime


def test_pipeline_output():
    max_miles = float(os.getenv("MAX_RADIUS_MILES", "35.0"))
    with open("events_output.json", encoding="utf-8") as f:
        events = json.load(f)

    assert len(events) > 0, "Pipeline returned zero events."
    required_keys = {
        "event_id",
        "source",
        "source_priority",
        "title",
        "start_datetime",
        "venue_name",
        "status",
        "url",
    }

    seen_ids = set()
    for ev in events:
        assert required_keys.issubset(ev.keys()), f"Missing keys in {ev}"
        assert ev["event_id"] and ev["event_id"] not in seen_ids, f"Invalid or duplicate event_id: {ev}"
        seen_ids.add(ev["event_id"])
        assert isinstance(ev["title"], str) and ev["title"].strip(), f"Empty title in {ev}"
        assert isinstance(ev["start_datetime"], str) and "T" in ev["start_datetime"], (
            f"Non-ISO start_datetime in {ev}"
        )
        datetime.fromisoformat(ev["start_datetime"])
        assert ev["status"] != "canceled", f"Canceled event leaked through: {ev['title']}"
        if ev.get("distance_miles") is not None:
            assert ev["distance_miles"] <= max_miles, (
                f"Out-of-radius event leaked: {ev['title']} ({ev['distance_miles']} mi > {max_miles} mi)"
            )
