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
export type ObservedGuardState = readonly [string, string, string | null, string | null, string];
export type ObservedGuardParams = ObservedGuardState | { all: readonly ObservedGuardState[] };

function guardStates(guard: ObservedGuardParams): readonly ObservedGuardState[] {
  return Array.isArray(guard) ? [guard as ObservedGuardState] : (guard as { all: readonly ObservedGuardState[] }).all;
}

/**
 * The observed-state EXISTS predicate, with placeholders numbered for a host
 * statement whose existing positional parameters end at `after`: the guard
 * then occupies ?after+1 (tenant), ?after+2 (item), ?after+3 (current),
 * ?after+4 (working), ?after+5 (status).
 */
export function observedGuardClause(after: number, guard?: ObservedGuardParams): string {
  const count = guard ? guardStates(guard).length : 1;
  const checks = Array.from({ length: count }, (_, index) => {
    const offset = after + index * 5;
    return (
      `EXISTS (SELECT 1 FROM content_items ci ` +
      `LEFT JOIN content_item_pointers p ` +
      `ON p.tenant_id = ci.tenant_id AND p.content_item_id = ci.id ` +
      `WHERE ci.id = ?${offset + 2} AND ci.tenant_id = ?${offset + 1} ` +
      `AND ci.current_revision_id IS ?${offset + 3} ` +
      `AND p.working_revision_id IS ?${offset + 4} ` +
      `AND ci.status = ?${offset + 5})`
    );
  });
  return `EXISTS (SELECT 1 WHERE ${checks.join(' AND ')})`;
}

/** Bind values appended after a statement's existing parameters when its SQL
 * carries an ${observedGuardClause(k)} fragment. */
export function observedGuardBinds(guard: ObservedGuardParams): readonly (string | null)[] {
  return guardStates(guard).flatMap((state) => [state[0], state[1], state[2], state[3], state[4]]);
}