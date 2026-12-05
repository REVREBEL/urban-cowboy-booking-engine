import { describe, expect, it } from "vitest";
import { groupBuildingRows } from "./groupBuildingRows";

describe("compact row-per-building grouping", () => {
  it("consolidates one three-card building and four two-card buildings into three rows", () => {
    expect(groupBuildingRows([2, 1, 1, 1, 1])).toEqual([[0], [1, 2], [3, 4]]);
  });
  it("keeps larger buildings in their own row and never reorders groups", () => {
    expect(groupBuildingRows([1, 6, 1, 1])).toEqual([[0], [1], [2, 3]]);
  });
  it("keeps an unpaired final single-room building intact", () => {
    expect(groupBuildingRows([2, 1, 1, 1])).toEqual([[0], [1, 2], [3]]);
  });
});