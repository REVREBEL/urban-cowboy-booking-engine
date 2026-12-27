# Configurable Rate Card Model

The rate card renderer separates editorial artwork from live booking data. D1 is the canonical runtime source for published rate-card configuration; Webflow references in this document describe the retired source model and imported provenance only. The Worker makes no Webflow API calls and does not fall back to fabricated cards when D1 is unavailable or incomplete.

## Ownership

### D1 editorial content owns

- internal card name
- optional Mews Rate ID binding
- active state
- member-only flag
- desktop/full artwork
- mobile/compact artwork
- horizontal artwork
- border style (none / single / double)
- button fill style
- button color
- overlay text color
- rate font pair
- eyebrow
- headline
- short description
- call to action
- cancellation free-cancellation threshold
- cancellation full-forfeit threshold
- default/fallback flag
- sort order
- desktop overlay position
- mobile overlay position

### Booking engine / Mews owns

- Mews Rate.Id
- availability / sellability
- price amounts
- currency
- tax amounts
- booking action
- structured rate/policy data when exposed by the Mews integration

Webflow must not become the source of truth for live availability or price.

## Artwork sizes

Desktop/full artwork:

- 500 × 1038
- aspect ratio is locked by the renderer

Mobile/compact artwork:

- 500 × 675
- aspect ratio is locked by the renderer

Horizontal artwork:

- 1475 × 380
- the renderer crops from the right before scaling
- the live transactional overlay moves left while cropping
- the overlay may not move left of 51% of the original 1475px artboard
- after that guardrail is reached, the cropped composition scales proportionally

In automatic mode the component responds to its own rendered width using CSS
container queries. At 420px and below it switches to the compact composition.
A card rendered at 300px therefore becomes 300 × 405. The overlay swaps to
the compact typography treatment at the same breakpoint.

Rate typography:
- full card: 45px amount and cadence / 22px tax disclaimer
- compact card: 24px amount / 14px cadence

The live price/disclaimer container uses a fixed 80px inset on both sides of
the 500px source artwork in both compositions, producing a 340px source-width
region. The price aligns to the region's left edge and the tax disclaimer to
its right edge. Carousel scaling then scales the complete card proportionally.

The CTA is deliberately more substantial than the global default button on these oversized artwork cards: 300px wide and 58px high on the full composition, and 300px wide and 54px high on the compact composition. This compensates for the carousel's visual scaling so the action still reads as a primary booking control.

Full and compact artwork use separate vertical placement scales. The CMS
high/normal/low value positions only the live price/disclaimer block;
the CTA and cancellation policy retain their fixed composition-specific anchor.
The 500×1038 full card keeps the price lower in the composition, while the
500×675 compact card moves the live rate upward so it does not drift into the
action area.

## Current Webflow Offers fields

The production Offers collection currently exposes these rate-card fields:

| Webflow slug | RateCardConfig |
| --- | --- |
| `mews-rate-id` | `mewsRateId` |
| `active` | `active` |
| `member-only` | `memberOnly` |
| `default-card` | `isDefault` |
| `sort-order` | `sortOrder` |
| `desktop-overlay-position` | `desktopOverlayPosition` |
| `mobile-overlay-position` | `mobileOverlayPosition` |
| `full-card` | `desktopArtworkUrl` |
| `compact-card` | `mobileArtworkUrl` |
| `horizontal-card` | `horizontalArtworkUrl` |
| `border-options` | `borderStyle` |
| `card-fill` | `buttonStyle` |
| `button-color` | `buttonColor` |
| `text-color` | `textColor` |
| `rate-font` | `fontPair` |
| `call-to-action` | `ctaLabel` (max 24 characters in the renderer; blank/overlong values fall back to **Book Now**) |
| `cancellation-penalty-window` | `cancellationPenaltyWindow` |
| `cancellation-penalty-window-period` | `cancellationPenaltyWindowPeriod` |
| `cancellation-full-forfeit-window` | `cancellationFullForfeitWindow` |
| `cancellation-full-forfeit-window-period` | `cancellationFullForfeitWindowPeriod` |
| `eyebrow` | `eyebrow` |
| `headline` | `headline` |
| `description` | `description` |

These fields now exist in the production Offers collection. Existing items use
the renderer's safe defaults until an editor chooses explicit values.

## Border style

Webflow `border-options` values map to the renderer as:

- **No Border** → `none`
- **Solid Line** → `single`
- **Double Solid Line** → `double`

Borders are rendered by CSS rather than baked into the artwork. The border
color always uses the same normalized Webflow `text-color` as the live rate
overlay.

- single line: 5px
- double line: 3px outer line, 2px gap, 3px inner line

A blank CMS border option safely defaults to no border.

## Button style

Current Webflow `card-fill` values:

- filled
- outline

Button color and text color are independent CMS choices.

## Cowboy color presets

The rate-card adapter maps Webflow option labels to the existing Cowboy palette:

- Paper
- Ash
- Alpine Linen
- Nude Ember
- Lodge Yellow
- Oxidized Teal
- Lake Forest
- Oxblood
- Whiskey Sour
- Bandana Red
- Copper
- Cowboy Umber
- Smoke

No arbitrary CSS color is returned by Webflow. The option label is normalized to
a typed preset and the renderer supplies the known design-system value.

## Font-pair presets

The current Webflow `rate-font` options map to:

- Quattrocento & Bianco Sans
- Rundeck & Noto Serif Tibetan
- League Spartan & Arvo
- League Gothic & DM Sans
- Noto Serif Tibetan & Lato
- Motter Corpus Std & Coustard
- Filicudi & Special Elite

The repository currently contains the required local font assets except for a
Special Elite font file. Until that asset is supplied, the Filicudi / Special
Elite preset uses Filicudi for the primary live price and a monospace fallback
for the secondary line.

The rate-card font pairs are scoped to the rate-card renderer and do not change
the booking engine's global typography tokens.

## Booking interaction

The CMS artwork card never confirms a reservation on the first click.

1. **Book Now** opens the rate-detail flyout horizontally to the right.
2. The flyout shows the short current cancellation state, live rate totals,
   deposit/remaining amounts, and the full Mews rate-description/policy text.
3. **Confirm Booking** proceeds with the selected Mews rate.

Both artwork variants use the same interaction:
- full 500 × 1038 card → horizontal full-detail panel
- compact 500 × 675 card → horizontal compact-detail panel

The dynamic price, tax disclosure, CTA, short cancellation state, and full
policy text must not be baked into the uploaded artwork. Those values are
rendered by the booking engine.

## Accessibility

Artwork is decorative and renders with an empty alt attribute and
`aria-hidden="true"`.

The CMS headline and description are required machine-readable fields. They are
rendered as semantic HTML inside the rate-card article and visually hidden while
artwork is available.

If artwork is missing or fails to load, the same CMS text becomes the visible
fallback card. The transactional overlay remains live and usable.

A CMS item with a blank headline or description is considered incomplete by
the resolver and is skipped.

## Published-content boundary (current D1 runtime)

The Worker resolves rate-card assignments, card content, and themes from canonical D1 for:

```text
GET /api/content/rate-cards
         ↓
D1 rate_card_assignments + rates + rate_cards + ref_themes
```

Published/active rate rows are read from D1. A missing D1 binding or failed query returns an explicit error. When the configurable-rate-cards feature is explicitly disabled, the route returns the documented empty `cards` collection; this is not an error fallback.

The browser receives only normalized `RateCardConfig[]`. There are no Webflow runtime credentials or feature flags.

The former Webflow bindings are retired and must not be added:

- `WEBFLOW_SITE_ID`
- `WEBFLOW_RATE_CARD_COLLECTION_ID`

The historical Webflow behavior described in earlier revisions of this document is not a supported runtime or fallback path.

## Rate-card resolution

For a live Mews rate:

1. Find an active CMS card whose `mewsRateId` exactly equals Mews `Rate.Id`.
2. If none exists, use the first active card marked `isDefault`, ordered by
   `sortOrder`.
3. If no valid CMS card resolves, the application generates an accessible
   semantic rate card from the live Mews rate instead of falling back to a
   legacy promotional component.

Inactive, archived, and semantically incomplete CMS items are ignored.

A blank `mews-rate-id` is **not** automatically treated as a default. This
prevents an unrelated promotion from becoming the artwork for every unknown
Mews rate.

## Live price disclosure

The live overlay uses:

1. `perNightNet` / `totalNet` when available and labels the amount
   **Excluding Taxes + Fees**.
2. If no usable net amount exists, it falls back to gross pricing and changes
   the disclosure to **Including Taxes + Fees**.

This prevents a gross amount from being labeled as tax-exclusive.

## Cancellation confirmation

The renderer no longer uses a Mews marketing description as cancellation text.

Current precedence:

1. Known Mews `NON_REFUNDABLE` rate group →
   **Full Prepay Non Refundable**
2. Before the CMS free-cancellation cutoff →
   **Free Cancellation until MMM dd, yyyy**
3. From the free-cancellation cutoff until the CMS full-forfeit cutoff →
   **Partially Refundable until MMM dd, yyyy**
4. At or inside the full-forfeit cutoff →
   **Full Prepay Non Refundable**
5. No structured policy data →
   **See rate details for cancellation terms**

Historical Webflow example (not a current runtime configuration):
- free-cancellation threshold: 14 days before arrival
- full-forfeit threshold: 5 days before arrival

The comparison uses the current Catskills calendar date
(`America/New_York`) against the selected arrival date. It does not parse
marketing prose to infer policy rules.

The CMS thresholds are a presentation fallback until the Mews integration
exposes structured cancellation-policy tiers. Mews remains authoritative when
such structured policy data becomes available.

## Retired Webflow integration boundary

No Webflow adapter, token, upstream fetch, or fallback remains in the Worker. Historical imported fields remain useful for understanding content provenance, while D1 owns the current published read model.
