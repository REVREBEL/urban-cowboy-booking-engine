/**
 * COW-151: compare-and-swap helpers shared by the editor publish/rollback
 * batches.
 *
 * A publish/rollback commit is one atomic D1 batch gated entirely on the
 * pointer state observed immediately before it: every statement — item and
 * revision updates, audit, and the canonical write-through — carries the same
 * observed-state predicate (the published and working revision pointers still
 * equal the observed values), and the working-pointer move is the LAST
 * statement (the commit point).
 *
 * A lost race (a concurrent draft save, publish or rollback moved a pointer
 * between observation and the batch) turns every guard false, so the batch
 * commits nothing at all — no partial writes — and the caller returns a
 * deterministic 409. Gating on the observed state (instead of a resulting
 * "success" state) matters because a success state can hold independently of
 * this batch: e.g. another editor publishing the same revision leaves
 * working = revisionId true without this commit ever landing.
 *
 * This mirrors the guarded-batch pattern used by saveEditorDraft and
 * discardEditorItem, extended so canonical write-through statements are gated
 * by the same comparison (review requirement: no partial writes on conflict).
 */

/** The observed-state parameter quadruple:
 * [tenantId, contentItemId, observed current revision, observed working revision].
 * Revision values may be null (SQLite `IS` compares NULL-safe). */
export type ObservedGuardParams = readonly [string, string, string | null, string | null];

/**
 * The observed-state EXISTS predicate, with placeholders numbered for a host
 * statement whose existing positional parameters end at `after`: the guard
 * then occupies ?after+1 (tenant), ?after+2 (item), ?after+3 (current),
 * ?after+4 (working).
 */
export function observedGuardClause(after: number): string {
  return (
    `EXISTS (SELECT 1 FROM content_items ci ` +
    `LEFT JOIN content_item_pointers p ` +
    `ON p.tenant_id = ci.tenant_id AND p.content_item_id = ci.id ` +
    `WHERE ci.id = ?${after + 2} AND ci.tenant_id = ?${after + 1} ` +
    `AND ci.current_revision_id IS ?${after + 3} ` +
    `AND p.working_revision_id IS ?${after + 4})`
  );
}

/** Bind values appended after a statement's existing parameters when its SQL
 * carries an ${observedGuardClause(k)} fragment. */
export function observedGuardBinds(guard: ObservedGuardParams): readonly (string | null)[] {
  return [guard[0], guard[1], guard[2], guard[3]];
}