import type { MultiRoomLayout } from "../types/site-settings";

export type RoomView = "spreads" | "index" | "fitted";

export const ROOM_TOOLBAR_WIDE_BREAKPOINT = 1440;

export function roomToolbarSize(width: number): "small" | "xsmall" {
  return width >= ROOM_TOOLBAR_WIDE_BREAKPOINT ? "small" : "xsmall";
}

export function roomViewOptions(comparison: boolean): readonly RoomView[] {
  return comparison ? ["spreads", "index", "fitted"] : ["spreads", "index"];
}

export function groupedRoomLayout(view: RoomView, setting: MultiRoomLayout, comparison: boolean): MultiRoomLayout {
  if (!comparison) return setting;
  return view === "fitted" ? "fitted" : "list";
}

export function roomViewLabel(view: RoomView): string {
  return view === "spreads" ? "Photo View" : view === "fitted" ? "Fitted View" : "Multi Room View";
}