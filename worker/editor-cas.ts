/**
 * COW-151: compare-and-swap helpers shared by the editor publish/rollback
 * batches.
 *
 * A publish/rollback commit is one atomic D1 batch gated entirely on the
 * state observed immediately before it: every statement — item and revision
 * updates, audit, and the canonical write-through — carries the same
 * observed-state predicate (the published and working revision pointers AND
 * the item status still equal the observed values), and the working-pointer
 * move is positioned so its change count is the commit-point verdict.
 *
 * The status is part of the predicate because archiveEditorItem deactivates
 * canonical data and sets status='archived' WITHOUT moving either pointer:
 * pointer-only guards would let a stale publish/rollback commit after a
 * concurrent archive and resurrect the archived item and its deactivated
 * canonical rows.
 *
 * A lost race (a concurrent draft save, publish, rollback or archive moved an
 * observed value between observation and the batch) turns every guard false,
 * so the batch commits nothing at all — no partial writes — and the caller
 * returns a deterministic 409.
 *
 * This mirrors the guarded-batch pattern used by saveEditorDraft and
 * discardEditorItem, extended so canonical write-through statements are gated
 * by the same comparison (review requirement: no partial writes on conflict).
 */

/** The observed-state parameter quintuple:
 * [tenantId, contentItemId, observed current revision, observed working revision,
 *  observed item status]. Revision values may be null (SQLite `IS` compares
 * NULL-safe); status is always present. */
export type ObservedGuardParams = readonly [string, string, string | null, string | null, string];

/**
 * The observed-state EXISTS predicate, with placeholders numbered for a host
 * statement whose existing positional parameters end at `after`: the guard
 * then occupies ?after+1 (tenant), ?after+2 (item), ?after+3 (current),
 * ?after+4 (working), ?after+5 (status).
 */
export function observedGuardClause(after: number): string {
  return (
    `EXISTS (SELECT 1 FROM content_items ci ` +
    `LEFT JOIN content_item_pointers p ` +
    `ON p.tenant_id = ci.tenant_id AND p.content_item_id = ci.id ` +
    `WHERE ci.id = ?${after + 2} AND ci.tenant_id = ?${after + 1} ` +
    `AND ci.current_revision_id IS ?${after + 3} ` +
    `AND p.working_revision_id IS ?${after + 4} ` +
    `AND ci.status = ?${after + 5})`
  );
}

/** Bind values appended after a statement's existing parameters when its SQL
 * carries an ${observedGuardClause(k)} fragment. */
export function observedGuardBinds(guard: ObservedGuardParams): readonly (string | null)[] {
  return [guard[0], guard[1], guard[2], guard[3], guard[4]];
}