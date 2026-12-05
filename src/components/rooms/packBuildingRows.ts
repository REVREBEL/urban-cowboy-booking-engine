/**
 * Fitted Multi Room View packing rules (agreed with Gary):
 * 1. A building (heading tile + its room types) never splits apart.
 * 2. A building larger than a row starts a fresh row and spans as many rows as needed.
 * 3. Top rows fill first: leftover spaces take the largest remaining building
 *    that fits; if none fits, the row stays short.
 * 4. Same input gives the same output; ties keep the original building order.
 * The returned order is the render order, so visual, screen-reader and Tab order match.
 */
export interface PackableBlock {
  id: string;
  /** Cells the block occupies: 1 heading tile + its room-type cards. */
  size: number;
}

export interface PackedBlock<T extends PackableBlock> {
  block: T;
  /** True when the block must begin in column 1 of a new row. */
  startsRow: boolean;
}

export function packBuildingRows<T extends PackableBlock>(blocks: readonly T[], columns: number): PackedBlock<T>[] {
  const cols = Math.max(1, Math.floor(columns));
  const remaining = [...blocks];
  const out: PackedBlock<T>[] = [];
  let free = cols; // spaces left in the current row; cols means a fresh row

  while (remaining.length) {
    let index = -1;
    if (free === cols) {
      index = 0;
    } else {
      for (let i = 0; i < remaining.length; i++) {
        if (remaining[i].size <= free && (index === -1 || remaining[i].size > remaining[index].size)) index = i;
      }
      if (index === -1) { free = cols; continue; }
    }
    const [block] = remaining.splice(index, 1);
    out.push({ block, startsRow: free === cols });
    const used = block.size % cols;
    free = free === cols ? (used === 0 ? cols : cols - used) : free - block.size;
    if (free <= 0) free = cols;
  }
  return out;
}
