# M3 — normalized database candidate

This directory contains the single current M3 **schema-only candidate** and its evidence, not a deployment migration or final M4 specification. The existing eight-migration chain is the reconstruction source. The populated M3 candidate is on the Mac at `~/Documents/Urban-Cowboy-Database-Review/schema-m3-candidate.sqlite`. All inputs were read-only; the original D1 export and populated M2 review database remain available.

## Implemented and validated

- All 37 previously flagged FK candidates have explicit dispositions: 24 tenant-safe replacements, 12 redundant single-column constraints removed, one retired with its redundant rate-merchandising table. Two derived room/amenity FKs were materialized, and 15 additional ownership relationships were established. The reconstruction compared 2,882 copied records.
- Legacy photo_hotspots (empty) and rate_merchandising (five fully reconciled records) are absent from the candidate. A missing rate sort order was recovered from the matching merchandising row. Source timestamps and legacy evidence remain in the original snapshot.
- Three source policies and one activity moved out of the amenity catalog; all 253 room/amenity links survive. The four original rate cancellation policies are preserved. 25 of 28 historical room-policy references agree with the existing matching registry; three dog-policy conflicts are retained in the evidence and not assigned.
- Policy definitions and a single typed assignment table replace the mixed policy rows and empty location/room policy junctions. One policy per target assignment is a candidate design decision, as is separating availability scope from assignment level. Schedule overrides remain assignment-level data. Source-specific policy IDs and removed category context remain in source evidence.
- Media asset metadata is unified with the asset; provider references are version-level. Optional delivery and fingerprint facts share a version-file record. Nine extras receive their first source-backed version (not uploaded or fingerprinted). Nine alternate source URLs are preserved as aliases. Nine conflicting alias keys (18 claims) are quarantined, reducing matched media-source references from 215 to 206; 177 of 238 hotspot identities still match. All 238 hotspot source records and 165 current placements survive. Placements now have typed FK targets with derived target identifiers. No active hotspot geometry was inferred.
- All eight event records match the original UTC start, recurrence option, local wall time, recurrence cutoff date and onsite outlet. Exact recurrence end instants are retained. Recurrence frequency, interval and weekdays are modeled explicitly; the runtime must derive local dates/times using the IANA timezone rather than a fixed UTC offset. Publication state and display visibility are separate.
- The latest source crosswalk contains all 322 Webflow fields, 235 value-verified and 35 staged. Every claimed physical destination exists. Nine text discrepancies are whitespace-only, and building sort fallback is verified. Live Webflow confirms Content Settings draft/no lastPublished while D1 has an independently published revision; no publication decision was inferred.
- The target has 94 domain tables, 869 columns (including generated columns), 184 foreign-key relationships, 268 indexes, 116 triggers and one view. All 43 constraint tests passed, as did fresh schema replay, integrity and foreign-key checks. No exact duplicate nonpartial ordinary indexes were found in the candidate.

## Remaining M3/M4 decisions

- Complete the field-by-field semantic dispositions across the 869-column target (inventory is refreshed, not certification); review remaining redundant scope constraints, trigger overlap, index prefixes, polymorphic live settings/hotspot associations, nullable text PKs and lifecycle/identity rules.
- Normalize saved match inputs/results, guest/session identity and consent, recovery and analytics fields, Mews resource/reference ownership and retention/security contracts. Confirm actual physical inventory/class assignments rather than infer them.
- Resolve three dog-policy conflicts, two configuration differences, two independent publication-state differences, metadata retention (34 source fields), empty menu collection scope (nine fields), and remaining media-source placement/identity review. Source-only metadata may remain archival, but final policy is not yet approved.
- Review the proposed policy assignment cardinality, event recurrence representation, typed placement vocabulary and merged media facts. M4 must approve one final DDL plus seed/reference data and data dictionary. M5 must rebuild publication snapshots and active pointers, reconcile all data and retire obsolete seeding assumptions; the retained historical snapshots are not an active target contract. Application integration is out of scope for this candidate.

## Reproduce

Run the three reconstruction scripts in order using separate output database filenames and the same evidence directory so the last stage replaces the draft DDL. Each script refuses to overwrite an existing SQLite destination.

1. `python3 scripts/schema-review/build_normalized_candidate.py ../schema-coverage-candidate.sqlite /tmp/cowboy-m3-relations.sqlite docs/generated/schema-coverage-20261202/m3`
2. `python3 scripts/schema-review/normalize_policy_activity.py /tmp/cowboy-m3-relations.sqlite /tmp/cowboy-m3-policy.sqlite docs/generated/schema-coverage-20261202/m3`
3. `python3 scripts/schema-review/normalize_media_events.py /tmp/cowboy-m3-policy.sqlite /tmp/cowboy-m3-candidate.sqlite docs/generated/schema-coverage-20261202/m3`
4. `python3 scripts/schema-review/test_m3_candidate.py /tmp/cowboy-m3-candidate.sqlite docs/generated/schema-coverage-20261202/m3/target-schema-draft.sql docs/generated/schema-coverage-20261202/m3/constraint-validation.json`
5. `python3 scripts/schema-review/m3_source_crosswalk.py /tmp/cowboy-m3-candidate.sqlite docs/generated/schema-coverage-20261202/m3`
6. `python3 scripts/schema-review/inventory_schema.py /tmp/cowboy-m3-candidate.sqlite docs/generated/schema-coverage-20261202/m3`

No D1 deployment is authorized by this draft.
