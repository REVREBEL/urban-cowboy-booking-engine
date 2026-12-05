/** Pair adjacent single-room buildings without reordering or splitting groups. */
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