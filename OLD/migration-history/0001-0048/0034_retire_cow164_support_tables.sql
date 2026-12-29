-- d1-migration: apply-once
-- d1-migration: transaction-required
-- Retire COW-164 migration support after reconciliation and rollback closure.
-- Abort if any legacy records remain or the rollback gate is open.
CREATE TABLE cow164_retirement_guard (safe INTEGER NOT NULL CHECK (safe = 1));
INSERT INTO cow164_retirement_guard (safe)
SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM cow164_legacy_guest_reconciliation_queue)
 AND EXISTS (SELECT 1 FROM cow164_rollback_control WHERE id = 1 AND allow_rollback = 0)
 THEN 1 ELSE 0 END;
DROP TABLE cow164_legacy_guest_reconciliation_queue;
DROP TABLE cow164_rollback_control;
DROP TABLE cow164_retirement_guard;
