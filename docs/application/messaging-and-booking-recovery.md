# COW-164 — Messaging and Booking Recovery

**Status:** administrative foundation implemented and verified in D1 (`0024_cow164_messaging_and_booking_recovery.sql`); outbound email dispatch is **simulation-only** (`status = 'simulated'`), production Mews live validation is **unconfigured by default** (`authority = 'unverified'`), and **guest-facing recovery remains disabled**.

---

## 1. Scope & Operational State Matrix

| Capability | Status | Runtime Behavior |
| --- | --- | --- |
| Encrypted guest contacts (`guest_contacts`) | **Implemented** | AES-GCM ciphertext (`> 16` bytes) + 12-byte nonce and 32-byte HMAC-SHA256 lookup using independent `RECOVERY_ENCRYPTION_SECRET` and `RECOVERY_HMAC_SECRET` (`>= 16` chars). Missing or identical secrets fail closed with `500 configuration_error`. |
| Purpose-specific consent (`guest_consent_events`) | **Implemented** | Append-only consent ledger per `(tenant_id, contact_id, purpose)`. Unscoped/no-session consent writes require portfolio authority; property-scoped writes require a current authorized session linked to the contact. |
| Recovery campaigns (`recovery_campaigns`) | **Implemented** | Portfolio-admin-governed campaign templates (`draft`, `active`, `paused`, `archived`) bound to a consent purpose. Pausing or archiving cancels unsent deliveries. |
| Booking cart lifecycle (`booking_carts`, rooms, extras) | **Implemented** | Property-scoped cart persistence with `mutation_version` CAS guards across parent and child rows. |
| Hashed recovery tokens & encrypted reservation links | **Implemented** | 32-byte SHA-256 token hashes (`booking_recovery_tokens`) and AES-GCM encrypted Mews reservation group links (`booking_reservation_links`). Raw secrets/blobs are stripped from all responses. |
| Delivery queue & dispatch (`guest_email_deliveries`) | **Simulated Only** | Atomic claim lease (`claim_token`, `lease_expires_at`, bounded `attempts <= 3`) reasserts live consent, active campaign, server-clock schedule/expiry, and current cart/match recipient linkage. Default provider records `status = 'simulated'`, `sent_at = NULL`, and `simulated: true` across dispatch, replay, list, and Admin UI. |
| Mews revalidation & token redemption | **Gated / Unverified by Default** | Production routes do not wire a live Mews Connector validator yet. Without a live validator (or on empty carts or upstream validator errors), revalidation returns `authority: "unverified"`, `valid: false` and token redemption is blocked with `409 mews_revalidation_failed`. When an authorized live validator succeeds, redemption executes an all-or-nothing 3-statement D1 batch gated on `redemption_id`, `mutation_version`, and server commit time. |
| Guest-facing recovery UI & public endpoints | **Disabled / Deferred** | Guest-facing recovery screens and public token/consent mutation endpoints are intentionally disabled until guest ownership authorization and production Mews Connector revalidation are introduced. |

---

## 2. Legacy Plaintext & Unmapped Relationship Fencing

Migration `0024_cow164_messaging_and_booking_recovery.sql` removes plaintext `known_email` from `guest_sessions` and plaintext `email` from `email_captures`, and upgrades `guest_sessions` and `saved_room_matches` to composite tenant/property foreign keys (`FOREIGN KEY(tenant_id, location_id) REFERENCES locations(tenant_id, id)`).

To preserve predecessor data without inventing booking intent or violating composite foreign keys:

1. **Plaintext Email Fencing (`reconciliation_status = 'fenced_pending_encryption'`):**
   - Legacy `guest_sessions.known_email` and `email_captures.email` values are copied into `cow164_legacy_guest_reconciliation_queue` before the plaintext columns are dropped.
   - Fenced rows cannot enter active recovery or email delivery workflows until reconciled and encrypted through the Worker's configured secrets.
2. **Unmapped / Invalid Legacy Relationship Fencing (`reconciliation_status = 'unmapped_fenced'`):**
   - Predecessor `guest_sessions` rows whose `location_id` does not belong to `(tenant_id, location_id)` in `locations` have their original `location_id` preserved in `cow164_legacy_guest_reconciliation_queue.legacy_payload_json` (`$.original_location_id`), while `guest_sessions.location_id` is set to `NULL` so existing `cart_abandonments` references remain intact without violating composite foreign keys.
   - Predecessor `saved_room_matches` rows whose parent session lacks a valid tenant-owned `location_id` or whose `check_in`/`check_out` dates or guest counts are missing or invalid are fenced into `cow164_legacy_guest_reconciliation_queue` (`unmapped_fenced`) and excluded from active `saved_room_matches`.

### Inspecting Fenced Rows

```sql
SELECT id, legacy_table, legacy_id, tenant_id, location_id, session_id, reconciliation_status, created_at
FROM cow164_legacy_guest_reconciliation_queue
WHERE reconciliation_status IN ('fenced_pending_encryption', 'unmapped_fenced')
ORDER BY created_at DESC;
```

---

## 3. Rollback Gate & Encrypted Backup Operating Procedure

Migration `0024` initializes `cow164_rollback_control` with `allow_rollback = 0` (**closed by default**). Executing `scripts/d1-rollback/0024_cow164_messaging_and_booking_recovery_down.sql` while `allow_rollback = 0` (or if the control row is absent) aborts immediately via `RAISE(ABORT, 'cow164_rollback_blocked_by_gate')` before any table is modified or dropped.

### Step-by-Step Controlled Rollback Procedure

1. **Export and verify an encrypted D1 backup:**
   Run a full D1 backup/export of the target database and verify that `guest_contacts`, `booking_carts`, `booking_recovery_tokens`, `booking_reservation_links`, `guest_email_deliveries`, and `cow164_legacy_guest_reconciliation_queue` are captured intact.
2. **Explicitly open the rollback gate:**
   ```sql
   UPDATE cow164_rollback_control
   SET allow_rollback = 1,
       updated_at = datetime('now')
   WHERE id = 1;
   ```
3. **Execute `0024_cow164_messaging_and_booking_recovery_down.sql`:**
   - The rollback script verifies `id = 1 AND allow_rollback = 1`, archives all COW-164 tables into `cow164_rollback_backup_*` tables, and restores predecessor table schemas (`guest_sessions`, `email_captures`, `saved_room_matches`, `recovery_campaigns`) including original fenced session locations and saved matches.
4. **Re-applying `0024` after rollback:**
   - Re-applying `0024_cow164_messaging_and_booking_recovery.sql` losslessly restores all archived records from `cow164_rollback_backup_*`, drops the temporary archive tables, and resets `cow164_rollback_control.allow_rollback = 0`.
