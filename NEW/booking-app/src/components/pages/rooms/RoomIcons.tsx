import {
  IconBath,
  IconBed,
  IconBuilding,
  IconDoor,
  IconFlame,
  IconHanger,
  IconHome,
  IconLayoutGrid,
  IconMusic,
  IconDroplet,
  IconSparkles,
  IconTrees,
} from "@tabler/icons-react";
import type { TourIconName } from "@lib/rooms/tourIconFallback";
import type { RoomTypeGroupKey } from "@/types/accommodations";

export function TourIcon({
  name,
  className = "size-6",
}: {
  name: TourIconName;
  className?: string;
}) {
  const props = { className, "aria-hidden": true as const };
  switch (name) {
    case "bed":
      return <IconBed {...props} />;
    case "tub":
    case "outdoor-tub":
      return <IconBath {...props} />;
    case "window":
    case "balcony":
      return <IconTrees {...props} />;
    case "stove":
      return <IconFlame {...props} />;
    case "robes":
      return <IconHanger {...props} />;
    case "speaker":
      return <IconMusic {...props} />;
    case "shower":
      return <IconDroplet {...props} />;
    case "floors":
      return <IconLayoutGrid {...props} />;
    case "desk":
      return <IconDoor {...props} />;
    case "seat":
    default:
      return <IconSparkles {...props} />;
  }
}

export function BuildingWoodcut({
  group,
  className = "size-20",
}: {
  group: RoomTypeGroupKey;
  className?: string;
}) {
  const Icon =
    group === "cabin" || group === "chalet" || group === "opas"
      ? IconHome
      : group === "forest-house" || group === "walden"
        ? IconTrees
        : IconBuilding;
  return (
    <div
      className={`grid place-items-center rounded-card border-(length:--bk-card-border-width) border-(--bk-border) bg-secondary/40 text-foreground ${className}`}
      aria-hidden="true"
    >
      <Icon className="size-12 stroke-[1.25]" />
    </div>
  );
}
