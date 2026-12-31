export type RateCardArtworkMode = "auto" | "desktop" | "mobile";

export type RateCardLayout = "vertical" | "horizontal";

export type RateCardOverlayPosition = "high" | "normal" | "low";

export type RateCardButtonStyle = "filled" | "outline";

export type RateCardBorderStyle = "none" | "single" | "double";

export type RateCardColor =
  | "paper"
  | "ash"
  | "alpine-linen"
  | "nude-ember"
  | "lodge-yellow"
  | "oxidized-teal"
  | "lake-forest"
  | "oxblood"
  | "whiskey-sour"
  | "bandana-red"
  | "copper"
  | "cowboy-umber"
  | "smoke";

export type RateCardFontPair =
  | "brothers-bianco"
  | "brothers-uchen"
  | "desert-bianco"
  | "quattrocento-bianco"
  | "rundeck-noto-serif-tibetan"
  | "league-spartan-arvo"
  | "league-gothic-dm-sans"
  | "noto-serif-tibetan-lato"
  | "motter-corpus-coustard"
  | "filicudi-special-elite";

export type CancellationPenaltyWindowPeriod = "hours" | "days";

export interface RateCardConfig {
  id: string;
  name: string;
  mewsRateId: string | null;
  isDefault: boolean;
  active: boolean;
  sortOrder: number;
  memberOnly?: boolean;
  desktopArtworkUrl: string | null;
  mobileArtworkUrl: string | null;
  horizontalArtworkUrl: string | null;
  desktopOverlayPosition: RateCardOverlayPosition;
  mobileOverlayPosition: RateCardOverlayPosition;
  buttonStyle: RateCardButtonStyle;
  buttonColor: RateCardColor;
  textColor: RateCardColor;
  accentColor?: RateCardColor;
  borderStyle: RateCardBorderStyle;
  fontPair: RateCardFontPair;
  ctaLabel?: string | null;
  cancellationPenaltyWindow?: number | null;
  cancellationPenaltyWindowPeriod?: CancellationPenaltyWindowPeriod | null;
  cancellationFullForfeitWindow?: number | null;
  cancellationFullForfeitWindowPeriod?: CancellationPenaltyWindowPeriod | null;
  eyebrow?: string | null;
  headline: string;
  description: string;
  supportingText?: string | null;
}

export interface RateCardLiveContent {
  price: string;
  priceUnit?: string;
  taxLabel: string;
  cancellationText: string;
  ctaLabel?: string;
}

export interface ResolvedRateCardConfig extends RateCardConfig {
  matchedBy: "mews-rate-id" | "default";
}

export interface LabRateOption {
  id: "ride-easy" | "sunup" | "plan-ahead" | "stay-while";
  title: string;
  subtitle?: string;
  eyebrow: string;
  tagline?: string;
  description: string;
  rateMultiplier: number;
  inclusions: string[];
  minNights?: number;
}
