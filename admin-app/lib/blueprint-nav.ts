import type { DashboardRouteId } from "../../src/dashboard/navigation.ts";

export type BlueprintClassification =
  | "editable"
  | "read-only"
  | "inherited"
  | "system"
  | "backend-only";

export type BlueprintGroup =
  | "The Collection"
  | "Stay"
  | "Eat & Drink"
  | "Experiences"
  | "Commercial Engine"
  | "Content Studio"
  | "Signals"
  | "Controls";

export interface BlueprintPage {
  readonly name: string;
  readonly label: string;
  readonly slug: string;
  readonly path: string;
  readonly group: BlueprintGroup;
  readonly subgroup?: string;
  readonly classification: BlueprintClassification;
  readonly repoRoute: string | null;
  readonly issue: string;
  readonly iconName: string;
  readonly description: string;
  readonly isDelivered: boolean;
  readonly deliveredRouteId?: DashboardRouteId;
  readonly deliveredBlueprintRouteId?: "locations" | "buildings" | "users-access" | "social-feed" | "data-sync" | "audit-log";
  readonly filterCategories?: readonly string[];
  readonly featureFlag?: string;
  readonly integrationIssue?: string;
}

export interface BlueprintGroupDefinition {
  readonly id: string;
  readonly title: BlueprintGroup;
  readonly iconName: string;
  readonly description: string;
  readonly pages: readonly BlueprintPage[];
  readonly subgroups?: readonly {
    readonly title: string;
    readonly iconName: string;
    readonly pages: readonly BlueprintPage[];
  }[];
}

export const BLUEPRINT_PAGES: readonly BlueprintPage[] = [
  // The Collection
  {
    name: "Locations",
    label: "Locations",
    slug: "locations",
    path: "/locations",
    group: "The Collection",
    classification: "editable",
    repoRoute: "/locations",
    issue: "COW-150",
    iconName: "MapPin",
    description: "Property profiles, public contact details, legal links, editorial content, and canonical media placements.",
    isDelivered: true,
    deliveredBlueprintRouteId: "locations",
  },
  {
    name: "Buildings",
    label: "Buildings",
    slug: "buildings",
    path: "/buildings",
    group: "The Collection",
    classification: "editable",
    repoRoute: "/buildings",
    issue: "COW-150",
    iconName: "Building2",
    description: "Property-scoped building names, editorial descriptions, display order, and media placements.",
    isDelivered: true,
    deliveredBlueprintRouteId: "buildings",
  },
  {
    name: "Highlights",
    label: "Highlights",
    slug: "highlights",
    path: "/highlights",
    group: "The Collection",
    classification: "editable",
    repoRoute: "/amenities",
    issue: "COW-151",
    iconName: "Sparkles",
    description: "Location-level feature highlights, grounds attractions, and signature estate amenities.",
    isDelivered: true,
    deliveredRouteId: "amenities",
    filterCategories: ["Property", "Outlet", "Location", "Other"],
  },

  // Stay
  {
    name: "Rooms",
    label: "Rooms",
    slug: "rooms",
    path: "/rooms",
    group: "Stay",
    classification: "editable",
    repoRoute: "/rooms",
    issue: "COW-152",
    iconName: "BedDouble",
    description: "Room inventory, visual galleries, max occupancy, bed configs, and room type specifications.",
    isDelivered: true,
    deliveredRouteId: "rooms",
  },
  {
    name: "Hotspots",
    label: "Visual Features",
    slug: "hotspots",
    path: "/hotspots",
    group: "Stay",
    classification: "editable",
    repoRoute: "/hotspots",
    issue: "COW-153",
    iconName: "Focus",
    description: "Interactive visual photo hotspots, amenity coordinates, and desktop/mobile medallion tags.",
    isDelivered: true,
    deliveredRouteId: "hotspots",
  },
  {
    name: "Amenities",
    label: "The Benefits",
    slug: "amenities",
    path: "/amenities",
    group: "Stay",
    classification: "editable",
    repoRoute: "/amenities",
    issue: "COW-151",
    iconName: "CheckCircle2",
    description: "Room and property amenities, category groupings, and D1 icon registry links.",
    isDelivered: true,
    deliveredRouteId: "amenities",
    filterCategories: ["Rooms"],
  },

  // Eat & Drink
  {
    name: "Outlets",
    label: "Outlets",
    slug: "outlets",
    path: "/outlets",
    group: "Eat & Drink",
    classification: "backend-only",
    repoRoute: null,
    issue: "COW-161",
    iconName: "UtensilsCrossed",
    description: "Dining spaces, cocktail lounges, dining bars, and operating hour schedules.",
    isDelivered: false,
  },
  {
    name: "Menu Builder",
    label: "Menu Builder",
    slug: "menu-builder",
    path: "/menu-builder",
    group: "Eat & Drink",
    classification: "backend-only",
    repoRoute: null,
    issue: "COW-162",
    iconName: "BookOpen",
    description: "Food and drink menus, dietary tags, seasonal provisions, and bar specials.",
    isDelivered: false,
  },

  // Experiences
  {
    name: "Events",
    label: "Events",
    slug: "events",
    path: "/events",
    group: "Experiences",
    classification: "editable",
    repoRoute: "/events",
    issue: "COW-161",
    iconName: "CalendarDays",
    description: "Live music sessions, communal dinners, seasonal gatherings, and residency programming.",
    isDelivered: true,
    deliveredRouteId: "events",
  },
  {
    name: "Local Insights",
    label: "Local Insights",
    slug: "local-insights",
    path: "/local-insights",
    group: "Experiences",
    classification: "backend-only",
    repoRoute: null,
    issue: "COW-161",
    iconName: "Compass",
    description: "Neighborhood guides, swimming holes, trailheads, and hidden local recommendations.",
    isDelivered: false,
  },

  // Commercial Engine
  {
    name: "Rates",
    label: "Rates + Offers",
    slug: "rates",
    path: "/rates",
    group: "Commercial Engine",
    classification: "read-only",
    repoRoute: "/rates",
    issue: "COW-155",
    iconName: "DollarSign",
    description: "Direct rate plans, seasonal promotions, minimum night restrictions, and member packaging.",
    isDelivered: true,
    deliveredRouteId: "rates",
  },
  {
    name: "Add-ons",
    label: "Extras",
    slug: "add-ons",
    path: "/add-ons",
    group: "Commercial Engine",
    classification: "read-only",
    repoRoute: "/add-ons",
    issue: "COW-158",
    iconName: "PlusCircle",
    description: "In-room provisions, welcome beverage packages, firewood bundles, and experiential additions.",
    isDelivered: true,
    deliveredRouteId: "add-ons",
  },
  {
    name: "Upgrades",
    label: "Upgrades",
    slug: "upgrades",
    path: "/upgrades",
    group: "Commercial Engine",
    classification: "read-only",
    repoRoute: "/upgrades",
    issue: "COW-158",
    iconName: "ArrowUpRight",
    description: "Post-booking room type upgrade offers, premium suites, and guest upsell journeys.",
    isDelivered: true,
    deliveredRouteId: "upgrades",
  },
  {
    name: "Policies",
    label: "Policies",
    slug: "policies",
    path: "/policies",
    group: "Commercial Engine",
    classification: "read-only",
    repoRoute: "/policies",
    issue: "COW-157",
    iconName: "ShieldAlert",
    description: "Cancellation terms, deposit schedules, pet policies, age requirements, and check-in windows.",
    isDelivered: true,
    deliveredRouteId: "policies",
  },
  {
    name: "Targeting",
    label: "Targeting",
    slug: "targeting",
    path: "/targeting",
    group: "Commercial Engine",
    classification: "backend-only",
    repoRoute: null,
    issue: "COW-157",
    iconName: "Target",
    description: "Guest segmentation, geographic targeting, returning guest parameters, and loyalty rules.",
    isDelivered: false,
  },
  {
    name: "Booking Recovery",
    label: "Booking Recovery",
    slug: "recovery",
    path: "/recovery",
    group: "Commercial Engine",
    classification: "read-only",
    repoRoute: "/recovery",
    issue: "COW-164",
    iconName: "RotateCcw",
    description: "Abandoned checkout sessions, recovery notification queues, and reservation salvage flows.",
    isDelivered: true,
    deliveredRouteId: "recovery",
  },

  // Content Studio
  {
    name: "Media",
    label: "Media Library",
    slug: "media",
    path: "/media",
    group: "Content Studio",
    classification: "read-only",
    repoRoute: "/media",
    issue: "COW-147",
    iconName: "Image",
    description: "Cloudflare Images / R2 asset library, focal crop points, and architectural photography.",
    isDelivered: true,
    deliveredRouteId: "media",
  },
  {
    name: "Icon Library",
    label: "Icon Library",
    slug: "icons",
    path: "/icons",
    group: "Content Studio",
    classification: "editable",
    repoRoute: "/icons",
    issue: "COW-148",
    iconName: "Shapes",
    description: "Validated SVG icon registry, symbol keys, and amenity badge associations.",
    isDelivered: true,
    deliveredRouteId: "icons",
  },
  {
    name: "Wordsmith",
    label: "Wordsmith",
    slug: "wordsmith",
    path: "/wordsmith",
    group: "Content Studio",
    classification: "editable",
    repoRoute: "/wordsmith",
    issue: "COW-159",
    iconName: "FileText",
    description: "System copy definitions with inherited tenant and property overrides.",
    isDelivered: true,
    deliveredRouteId: "wordsmith",
  },
  {
    name: "Social Feed",
    label: "Social Feed",
    slug: "social-feed",
    path: "/social-feed",
    group: "Content Studio",
    classification: "editable",
    repoRoute: "/social-feed",
    issue: "COW-160",
    iconName: "Share2",
    description: "Property-scoped Instagram post curation with classification, captions, media and publication.",
    isDelivered: true,
    deliveredBlueprintRouteId: "social-feed",
  },
  {
    name: "Messaging",
    label: "Messaging",
    slug: "messaging",
    path: "/messaging",
    group: "Content Studio",
    classification: "backend-only",
    repoRoute: null,
    issue: "COW-164",
    iconName: "Mail",
    description: "Pre-arrival SMS sequences, email confirmation templates, and departure dispatches.",
    isDelivered: false,
  },
  {
    name: "Design + Layout",
    label: "Design + Layout",
    slug: "design-layout",
    path: "/design-layout",
    group: "Content Studio",
    classification: "inherited",
    repoRoute: null,
    issue: "COW-156",
    iconName: "Palette",
    description: "Layout templates, rate card visual treatments, typography, and hospitality design tokens.",
    isDelivered: false,
  },
  {
    name: "Rate Cards",
    label: "Rate Cards",
    slug: "rate-cards",
    path: "/rate-cards",
    group: "Content Studio",
    subgroup: "Design + Layout",
    classification: "backend-only",
    repoRoute: null,
    issue: "COW-155",
    iconName: "LayoutGrid",
    description: "Rate card presentation blueprints, badge arrangements, and price breakdown styles.",
    isDelivered: false,
    featureFlag: "configurable-rate-cards",
    integrationIssue: "COW-146",
  },
  {
    name: "Themes",
    label: "Themes",
    slug: "themes",
    path: "/themes",
    group: "Content Studio",
    subgroup: "Design + Layout",
    classification: "editable",
    repoRoute: "/themes",
    issue: "COW-156",
    iconName: "Layers",
    description: "Property color themes, dark/light contrast pairs, and cowboy typographic scale.",
    isDelivered: true,
    deliveredRouteId: "themes",
    featureFlag: "configurable-rate-cards",
    integrationIssue: "COW-146",
  },

  // Signals
  {
    name: "Performance Insights",
    label: "Performance Insights",
    slug: "analytics",
    path: "/analytics",
    group: "Signals",
    classification: "read-only",
    repoRoute: "/analytics",
    issue: "COW-165",
    iconName: "BarChart3",
    description: "Conversion funnels, lookup velocity, direct booking yield, and ADR tracking.",
    isDelivered: true,
    deliveredRouteId: "analytics",
  },
  {
    name: "Guest Behavior",
    label: "Guest Behavior",
    slug: "guest-behavior",
    path: "/guest-behavior",
    group: "Signals",
    classification: "backend-only",
    repoRoute: null,
    issue: "COW-165",
    iconName: "LineChart",
    description: "Room viewer heatmaps, photo hotspot dwell analytics, and booking path milestones.",
    isDelivered: false,
  },

  // Controls
  {
    name: "Engine Options",
    label: "Engine Options",
    slug: "settings",
    path: "/settings",
    group: "Controls",
    classification: "editable",
    repoRoute: "/settings",
    issue: "COW-146",
    iconName: "Settings",
    description: "Global booking engine parameters, deposit requirements, currency, and debug flags.",
    isDelivered: true,
    deliveredRouteId: "settings",
  },
  {
    name: "Users & Access",
    label: "Users & Access",
    slug: "users-access",
    path: "/users-access",
    group: "Controls",
    classification: "editable",
    repoRoute: "/users-access",
    issue: "COW-163",
    iconName: "Users",
    description: "Cloudflare Access session roles, team permission tiers, and invited editor accounts.",
    isDelivered: true,
    deliveredBlueprintRouteId: "users-access",
  },
  {
    name: "Data Sync",
    label: "Data Sync",
    slug: "data-sync",
    path: "/data-sync",
    group: "Controls",
    classification: "backend-only",
    repoRoute: "/data-sync",
    issue: "COW-166",
    iconName: "RefreshCw",
    description: "PMS sync health, D1 migration states, Webflow CMS webhooks, and cache invalidation.",
    isDelivered: true,
    deliveredBlueprintRouteId: "data-sync",
  },
  {
    name: "Audit Log",
    label: "Audit Log",
    slug: "audit-log",
    path: "/audit-log",
    group: "Controls",
    classification: "system",
    repoRoute: "/audit-log",
    issue: "COW-166",
    iconName: "History",
    description: "Immutable administrative ledger, policy alterations, user sessions, and D1 write logs.",
    isDelivered: true,
    deliveredBlueprintRouteId: "audit-log",
  },
];

export const BLUEPRINT_GROUPS: readonly BlueprintGroupDefinition[] = [
  {
    id: "the-collection",
    title: "The Collection",
    iconName: "Building2",
    description: "Estate properties, grounds, buildings, and flagship attractions.",
    pages: BLUEPRINT_PAGES.filter(
      (p) => p.group === "The Collection" && !p.subgroup,
    ),
  },
  {
    id: "stay",
    title: "Stay",
    iconName: "BedDouble",
    description: "Guest rooms, suites, hotspots, and room amenity definitions.",
    pages: BLUEPRINT_PAGES.filter((p) => p.group === "Stay" && !p.subgroup),
  },
  {
    id: "eat-and-drink",
    title: "Eat & Drink",
    iconName: "UtensilsCrossed",
    description: "Outlets, cocktail bars, lounges, and seasonal dining menus.",
    pages: BLUEPRINT_PAGES.filter(
      (p) => p.group === "Eat & Drink" && !p.subgroup,
    ),
  },
  {
    id: "experiences",
    title: "Experiences",
    iconName: "CalendarDays",
    description: "Live events, residencies, and neighborhood recommendations.",
    pages: BLUEPRINT_PAGES.filter(
      (p) => p.group === "Experiences" && !p.subgroup,
    ),
  },
  {
    id: "commercial-engine",
    title: "Commercial Engine",
    iconName: "DollarSign",
    description: "Rate packages, policies, add-ons, upgrades, and recovery flows.",
    pages: BLUEPRINT_PAGES.filter(
      (p) => p.group === "Commercial Engine" && !p.subgroup,
    ),
  },
  {
    id: "content-studio",
    title: "Content Studio",
    iconName: "Palette",
    description: "Media assets, SVG icons, brand language, and design layouts.",
    pages: BLUEPRINT_PAGES.filter(
      (p) => p.group === "Content Studio" && !p.subgroup,
    ),
    subgroups: [
      {
        title: "Design + Layout",
        iconName: "Layers",
        pages: BLUEPRINT_PAGES.filter(
          (p) => p.group === "Content Studio" && p.subgroup === "Design + Layout",
        ),
      },
    ],
  },
  {
    id: "signals",
    title: "Signals",
    iconName: "BarChart3",
    description: "Commercial performance metrics, conversion signals, and dwell telemetry.",
    pages: BLUEPRINT_PAGES.filter((p) => p.group === "Signals" && !p.subgroup),
  },
  {
    id: "controls",
    title: "Controls",
    iconName: "Settings",
    description: "Engine options, user access controls, PMS sync, and audit ledger.",
    pages: BLUEPRINT_PAGES.filter((p) => p.group === "Controls" && !p.subgroup),
  },
];

export type BlueprintSlug = (typeof BLUEPRINT_PAGES)[number]["slug"];

export function getBlueprintPageBySlug(slug: string): BlueprintPage | undefined {
  return BLUEPRINT_PAGES.find((p) => p.slug === slug);
}

export function getBlueprintPageByName(name: string): BlueprintPage | undefined {
  return BLUEPRINT_PAGES.find((p) => p.name === name);
}

export function isBlueprintSlug(slug: string): slug is BlueprintSlug {
  return BLUEPRINT_PAGES.some((p) => p.slug === slug);
}

/** Multi-property portfolio switcher definitions */
export interface PropertyScope {
  readonly id: string;
  readonly name: string;
  readonly shortName: string;
  readonly location: string;
  readonly timeZone?: string;
  readonly locationSlug?: string;
  readonly isPortfolio?: boolean;
}

export const PORTFOLIO_PROPERTIES: readonly PropertyScope[] = [
  {
    id: "all",
    name: "All Properties (Portfolio)",
    shortName: "All Properties",
    location: "Portfolio-wide",
    timeZone: "America/New_York",
    locationSlug: "catskills",
    isPortfolio: true,
  },
  {
    id: "catskills",
    name: "Urban Cowboy Catskills",
    shortName: "Catskills",
    location: "Big Indian, NY",
    timeZone: "America/New_York",
    locationSlug: "catskills",
  },
  {
    id: "nashville",
    name: "Urban Cowboy Nashville",
    shortName: "Nashville",
    location: "Nashville, TN",
    timeZone: "America/Chicago",
    locationSlug: "nashville-downtown",
  },
  {
    id: "dive-motel",
    name: "The Dive Motel",
    shortName: "The Dive Motel",
    location: "Nashville, TN",
    timeZone: "America/Chicago",
    locationSlug: "nashville-east",
  },
  {
    id: "denver",
    name: "Urban Cowboy Denver",
    shortName: "Denver",
    location: "Denver, CO",
    timeZone: "America/Denver",
    locationSlug: "denver",
  },
];
