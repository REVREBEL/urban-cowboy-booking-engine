import json
import os


def test_pipeline_output():
    assert os.path.exists("events_output.json"), "events_output.json not found! Run run_pipeline.py --fetch-only first."
    with open("events_output.json", encoding="utf-8") as f:
        events = json.load(f)

    assert len(events) > 0, "Pipeline returned 0 events!"

    seen_ids = set()
    seen_slugs = set()
    for ev in events:
        ev_id = ev.get("id") or ev.get("event_id")
        assert ev_id, "Missing event id"
        assert ev_id not in seen_ids, f"Duplicate event_id found: {ev_id}"
        seen_ids.add(ev_id)

        if ev.get("slug"):
            assert ev["slug"] not in seen_slugs, f"Duplicate slug found: {ev['slug']}"
            seen_slugs.add(ev["slug"])

        assert ev.get("title") and len(ev["title"].strip()) > 0, f"Empty title on {ev_id}"
        assert ev.get("starts_at") or ev.get("start_datetime"), f"Missing start timestamp on {ev_id}"
        assert ev.get("status") != "canceled", f"Canceled event leaked into output: {ev['title']}"

        if ev.get("distance_miles") is not None:
            assert ev["distance_miles"] <= 35.0, (
                f"Event exceeds 35-mile radius ({ev['distance_miles']} mi): {ev['title']}"
            )

        rec_type = ev.get("recurrence_type", "one_time")
        assert rec_type in ("one_time", "daily", "weekly", "monthly"), f"Invalid recurrence_type: {rec_type}"
        if rec_type == "one_time":
            assert int(ev.get("repeat_every", 1)) == 1, f"one_time must have repeat_every=1 on {ev_id}"
            assert ev.get("recurrence_end_at") is None, f"one_time must have recurrence_end_at=NULL on {ev_id}"
            assert not ev.get("weekdays"), f"one_time must have no weekdays on {ev_id}"
        else:
            for wd in ev.get("weekdays") or []:
                assert 0 <= int(wd) <= 6, f"Invalid weekday {wd} on {ev_id}"
