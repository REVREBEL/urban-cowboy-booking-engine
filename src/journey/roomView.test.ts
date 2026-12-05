import { describe, expect, it } from "vitest";
import { groupedRoomLayout, roomViewOptions, roomToolbarSize } from "./roomView";

describe("room toolbar responsive sizing", () => {
  it("uses small on the wide single-row toolbar", () => {
    expect(roomToolbarSize(1440)).toBe("small");
    expect(roomToolbarSize(1801)).toBe("small");
  });
  it("returns to extra-small below the wide breakpoint", () => {
    expect(roomToolbarSize(1439)).toBe("xsmall");
    expect(roomToolbarSize(640)).toBe("xsmall");
  });
});

describe("room layout comparison", () => {
  it("exposes both grouped layouts for development", () => {
    expect(roomViewOptions(true)).toEqual(["spreads", "index", "fitted"]);
    expect(groupedRoomLayout("index", "fitted", true)).toBe("list");
    expect(groupedRoomLayout("fitted", "list", true)).toBe("fitted");
  });
  it("keeps the published guest layout controlled by Settings", () => {
    expect(roomViewOptions(false)).toEqual(["spreads", "index"]);
    expect(groupedRoomLayout("index", "fitted", false)).toBe("fitted");
    expect(groupedRoomLayout("index", "list", false)).toBe("list");
    expect(groupedRoomLayout("fitted", "list", false)).toBe("list");
  });
});