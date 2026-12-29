export type BuildingIconName =
  | "Default"
  | "Alpine"
  | "SlideMountain"
  | "Ralphs"
  | "Chalet"
  | "ForestHaus"
  | "MountianViewHaus"
  | "EstonianSauna"
  | "Cabin"
  | "OpasCabin";

export type BuildingIconColor =
  | "Smoke"
  | "Snow"
  | "LakeForest"
  | "Ash"
  | "Alpine";

export interface BuildingIconProps {
  className?: string;
  buildingName?: BuildingIconName;
  color?: BuildingIconColor;
  /** Optional prefix for icon asset URLs when hosted under a base path. */
  imageBaseUrl?: string;
}

const BUILDING_ICON_CONFIG: Record<
  BuildingIconName,
  { src: string; height: number; label: string }
> = {
  Default: {
    src: "/assets/icons/buildings/lodge.svg",
    height: 154.88,
    label: "The Lodge",
  },
  Alpine: {
    src: "/assets/icons/buildings/alpine.svg",
    height: 144.028,
    label: "Alpine",
  },
  SlideMountain: {
    src: "/assets/icons/buildings/slide_mountain_haus.svg",
    height: 196.149,
    label: "Slide Mountain Haus",
  },
  Ralphs: {
    src: "/assets/icons/buildings/ralphs_bar_bowling.svg",
    height: 130.089,
    label: "Ralph’s Bar and Bowling",
  },
  Chalet: {
    src: "/assets/icons/buildings/chalet.svg",
    height: 144.476,
    label: "Chalet",
  },
  ForestHaus: {
    src: "/assets/icons/buildings/forest_haus.svg",
    height: 228.762,
    label: "Forest Haus",
  },
  MountianViewHaus: {
    src: "/assets/icons/buildings/mountian_view_haus.svg",
    height: 131.991,
    label: "Mountain View Haus",
  },
  EstonianSauna: {
    src: "/assets/icons/buildings/estonian_sauna.svg",
    height: 171.469,
    label: "Estonian Sauna",
  },
  Cabin: {
    src: "/assets/icons/buildings/cabin.svg",
    height: 171.342,
    label: "Cabin",
  },
  OpasCabin: {
    src: "/assets/icons/buildings/opas_cabin.svg",
    height: 192.172,
    label: "Opa’s Cabin",
  },
};

/**
 * Figma BuildingIcon component set (1352:9306).
 *
 * Variant names and geometry intentionally mirror the Figma component set,
 * including the source spelling "MountianViewHaus".
 */
const BUILDING_ICON_COLOR_CLASS: Record<BuildingIconColor, string> = {
  Smoke: "bg-smoke",
  Snow: "bg-[var(--paper-50)]",
  LakeForest: "bg-lake-forest",
  Ash: "bg-ash",
  Alpine: "bg-alpine-linen-fade",
};

/**
 * Figma BuildingIconColors component set (1352:15806) explicitly documents
 * Color as part of BuildingIcon. It is folded into this API rather than kept
 * as a separate wrapper component.
 */
export function BuildingIcon({
  className = "",
  buildingName = "Default",
  color = "Smoke",
  imageBaseUrl = "",
}: BuildingIconProps) {
  const config = BUILDING_ICON_CONFIG[buildingName];
  const colorClass = BUILDING_ICON_COLOR_CLASS[color];
  const iconUrl = `${imageBaseUrl}${config.src}`;

  return (
    <div
      data-figma-node="1352:9306"
      data-building-name={buildingName}
      data-color={color}
      className={["flex w-full min-w-0 max-w-[283px] items-center justify-center", className]
        .filter(Boolean)
        .join(" ")}
    >
      <div
        className="relative w-full min-w-0"
        style={{ aspectRatio: `283 / ${config.height}` }}
        role="img"
        aria-label={config.label}
      >
        <span
          aria-hidden="true"
          className={["absolute inset-0 block size-full", colorClass].join(" ")}
          style={{
            WebkitMask: `url("${iconUrl}") center / contain no-repeat`,
            mask: `url("${iconUrl}") center / contain no-repeat`,
          }}
        />
      </div>
    </div>
  );
}

export default BuildingIcon;
