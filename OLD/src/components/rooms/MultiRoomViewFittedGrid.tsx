import { useEffect, useState, type ReactNode } from "react";
import { MultiRoomViewRoomTypeCard } from "./MultiRoomViewRoomTypeCard";
import type { MultiRoomViewRoomTypeCardData } from "./MultiRoomViewListItem";
import { packBuildingRows } from "./packBuildingRows";
import { ROOM_GRID_FRAME } from "./roomGridFrame";

export interface MultiRoomViewFittedBuilding {
  id: string;
  buildingName: string;
  buildingSectionSlot: ReactNode;
  roomTypes: readonly MultiRoomViewRoomTypeCardData[];
}

export interface MultiRoomViewFittedGridProps {
  className?: string;
  buildings: readonly MultiRoomViewFittedBuilding[];
}

const COLUMN_STEPS: ReadonlyArray<[minWidth: number, columns: number]> = [
  [1760, 6], [1440, 5], [1024, 4], [768, 3], [640, 2],
];

function useColumns() {
  const [columns, setColumns] = useState(5);
  useEffect(() => {
    const queries = COLUMN_STEPS.map(([w]) => window.matchMedia(`(min-width: ${w}px)`));
    const update = () => setColumns(COLUMN_STEPS.find((_, i) => queries[i].matches)?.[1] ?? 1);
    update();
    queries.forEach((q) => q.addEventListener("change", update));
    return () => queries.forEach((q) => q.removeEventListener("change", update));
  }, []);
  return columns;
}

/**
 * Comparison layout for Multi Room View: buildings are packed into a grid so
 * small (single-unit) buildings fill row gaps. A building never splits; the
 * packed order is the DOM order, so reading and Tab order match what is seen.
 */
export function MultiRoomViewFittedGrid({ className = "", buildings }: MultiRoomViewFittedGridProps) {
  const columns = useColumns();
  const packed = packBuildingRows(
    buildings.map((b) => ({ ...b, size: 1 + b.roomTypes.length })),
    columns,
  );

  return (
    <div className={["w-full bg-primary-foreground", className].join(" ")}>
      {/* Background runs to both screen edges; the capped, padded grid keeps
          the cards inward once the layout expands. */}
      <div
        data-name="MultiRoomViewFittedGrid"
        data-columns={columns}
        className={`${ROOM_GRID_FRAME} grid gap-[15px] py-[15px]`}
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
      {packed.map(({ block, startsRow }) => (
        <section
          key={block.id}
          aria-label={block.buildingName}
          className="contents"
        >
          <div
            data-name="BuildingTile"
            className="flex min-w-0 items-center justify-center overflow-hidden rounded-control-xs border-l border-paper/20 bg-secondary-foreground [&_h2]:text-[clamp(20px,1.6vw,30px)] [&_[data-name=ContentWrapper]]:gap-3 [&_[data-name=BuildingDecriptionWrapper]]:gap-5 [&_h2]:[word-break:normal] [&_h2]:[overflow-wrap:normal]"
            style={startsRow ? { gridColumnStart: 1 } : undefined}
          >
            {block.buildingSectionSlot}
          </div>
          {block.roomTypes.map(({ id, ...room }) => (
            <MultiRoomViewRoomTypeCard key={id} className="max-w-none min-w-0" fit="row" {...room} />
          ))}
        </section>
      ))}
      </div>
    </div>
  );
}

export default MultiRoomViewFittedGrid;
