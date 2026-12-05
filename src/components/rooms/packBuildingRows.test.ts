import { describe, expect, it } from "vitest";
import { packBuildingRows } from "./packBuildingRows";

const ids = (r: ReturnType<typeof packBuildingRows>) => r.map((p) => `${p.block.id}${p.startsRow ? "*" : ""}`);

describe("packBuildingRows", () => {
  it("fills Alpine's leftover spaces with a single-unit building", () => {
    const r = packBuildingRows([{ id: "alpine", size: 4 }, { id: "lodge", size: 7 }, { id: "cabin", size: 2 }], 6);
    expect(ids(r)).toEqual(["alpine*", "cabin", "lodge*"]);
  });
  it("never splits a building: leaves the row short when nothing fits", () => {
    const r = packBuildingRows([{ id: "a", size: 5 }, { id: "b", size: 3 }], 6);
    expect(ids(r)).toEqual(["a*", "b*"]);
  });
  it("starts an oversized building on a fresh row and fills its last row", () => {
    const r = packBuildingRows([{ id: "walden", size: 8 }, { id: "opas", size: 2 }, { id: "cabin", size: 2 }], 6);
    expect(ids(r)).toEqual(["walden*", "opas", "cabin"]);
  });
  it("prefers the largest building that fits, ties by original order", () => {
    const r = packBuildingRows([{ id: "a", size: 3 }, { id: "x", size: 2 }, { id: "y", size: 3 }, { id: "z", size: 3 }], 6);
    expect(ids(r)).toEqual(["a*", "y", "x*", "z"]);
  });
  it("one column stacks every building in order", () => {
    const r = packBuildingRows([{ id: "a", size: 4 }, { id: "b", size: 2 }], 1);
    expect(ids(r)).toEqual(["a*", "b*"]);
  });
});
