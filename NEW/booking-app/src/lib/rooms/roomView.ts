import type { MultiRoomLayout } from "@/types/site-settings";

export type RoomView = "spreads" | "index" | "fitted";

export function roomViewOptions(comparison: boolean): readonly RoomView[] {
  return comparison ? ["spreads", "index", "fitted"] : ["spreads", "index"];
}

export function groupedRoomLayout(
  view: RoomView,
  setting: MultiRoomLayout,
  comparison: boolean,
): MultiRoomLayout {
  if (!comparison) return setting;
  return view === "fitted" ? "fitted" : "list";
}

export function roomViewLabel(view: RoomView): string {
  return view === "spreads" ? "Photo View" : view === "fitted" ? "Fitted View" : "Multi Room View";
}

export function groupBuildingRows(roomCounts: readonly number[]): number[][] {
  const rows: number[][] = [];
  for (let index = 0; index < roomCounts.length; index++) {
    if (roomCounts[index] === 1 && roomCounts[index + 1] === 1) {
      rows.push([index, index + 1]);
      index++;
    } else {
      rows.push([index]);
    }
  }
  return rows;
}

export interface PackableBlock {
  id: string;
  size: number;
}

export interface PackedBlock<T extends PackableBlock> {
  block: T;
  startsRow: boolean;
}

export function packBuildingRows<T extends PackableBlock>(
  blocks: readonly T[],
  columns: number,
): PackedBlock<T>[] {
  const cols = Math.max(1, Math.floor(columns));
  const remaining = [...blocks];
  const out: PackedBlock<T>[] = [];
  let free = cols;

  while (remaining.length) {
    let index = -1;
    if (free === cols) {
      index = 0;
    } else {
      for (let i = 0; i < remaining.length; i++) {
        if (remaining[i].size <= free && (index === -1 || remaining[i].size > remaining[index].size)) {
          index = i;
        }
      }
      if (index === -1) {
        free = cols;
        continue;
      }
    }
    const [block] = remaining.splice(index, 1);
    out.push({ block, startsRow: free === cols });
    const used = block.size % cols;
    free = free === cols ? (used === 0 ? cols : cols - used) : free - block.size;
    if (free <= 0) free = cols;
  }
  return out;
}
