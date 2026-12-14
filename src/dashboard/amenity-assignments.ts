// COW-151: pure reconciliation helpers for the shared Highlights / The Benefits
// catalog. A room's `room_amenities` document is ONE complete revision: when an
// editor works through a scoped collection (The Benefits = Rooms), assignments
// whose amenity belongs to another collection's categories (Property, Outlet,
// Location, Other, or unclassified) must be preserved unchanged through draft
// saves and publishes instead of blocking the edit or being silently dropped.
// Availability and explicit assignment rules stay with the server write-through;
// these helpers only keep the full document intact while editing a slice of it.

export interface AssignmentItem {
  amenityId: string;
  displayOrder: number;
  excluded: boolean;
}

/** Split one room's assignments into what the scoped catalog may edit and what
 * belongs to another collection and must be preserved as-is. */
export function splitScopedAssignments<T extends AssignmentItem>(
  items: readonly T[],
  allowedIds: ReadonlySet<string>,
): { editable: T[]; preserved: T[] } {
  const editable: T[] = [];
  const preserved: T[] = [];
  for (const item of items) {
    if (allowedIds.has(item.amenityId)) editable.push(item);
    else preserved.push(item);
  }
  return { editable, preserved };
}

/** Swap two in-scope assignments' entries and display order values so the
 * rendered list and the stored sequence change together. Preserved assignments
 * keep their entries and order values untouched. */
export function swapInScopeAssignments<T extends AssignmentItem>(
  items: readonly T[],
  firstId: string,
  secondId: string,
): T[] {
  const first = items.findIndex((item) => item.amenityId === firstId);
  const second = items.findIndex((item) => item.amenityId === secondId);
  if (first < 0 || second < 0 || first === second) return [...items];
  const next = [...items];
  // Swap the entries so the rendered list changes immediately, and swap their
  // stored order values so intentional gaps are preserved.
  next[first] = { ...items[second], displayOrder: items[first].displayOrder };
  next[second] = { ...items[first], displayOrder: items[second].displayOrder };
  return next;
}

/** Append a newly assigned amenity after the document's highest display order
 * (including preserved assignments) so intentional gaps survive. Returns
 * plain AssignmentItem rows: callers whose document type carries extra fields
 * must construct the added row themselves rather than rely on a cast. */
export function appendAssignment(
  items: readonly AssignmentItem[],
  amenityId: string,
): AssignmentItem[] {
  const nextOrder = items.reduce((max, item) => Math.max(max, item.displayOrder), -1) + 1;
  return [...items, { amenityId, displayOrder: nextOrder, excluded: false }];
}