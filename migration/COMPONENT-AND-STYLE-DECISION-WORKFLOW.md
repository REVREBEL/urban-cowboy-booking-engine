# Component & Style Migration Decision Workflow (`OLD` -> `NEW`)

Authoritative decision workflow for agents reconstructing `REVREBEL/urban-cowboy-booking-engine` page-by-page from `OLD/` into `NEW/booking-app/` under Linear `COW-231` (`COW-232`–`COW-244`).

Use alongside:
- `NEW/booking-app/docs/AGENT-COMPONENT-AUTHORING.md` (permanent component ownership, tiers, barrels, aliases)
- `NEW/booking-app/docs/STYLING-STANDARDS.md` (permanent token hierarchy & embedded component `<style>` rules)
- `NEW/booking-app/docs/APP-THEME-TOKEN-MAP.md` (canonical token dictionary)
- `migration/CSS-MIGRATION.md` (temporary reconstruction reference)

---

## 1. Master Agent Workflow (Per Page Slice)

Every page issue (`COW-234`–`COW-241`) executes one vertical slice from `OLD/` into `NEW/booking-app/`. Never bulk-copy `OLD/src/` folders and never import `OLD/` or `components.css` at runtime.

```mermaid
flowchart TD
    A[Start Page Slice COW-234..241] --> B[Trace Live Entrypoints in OLD<br/>Both Card step & Photo journey if applicable]
    B --> C{Is file/selector actually<br/>reachable from this page?}
    C -- No --> X1[DROP: Leave in OLD<br/>Do not migrate dead bloat]
    C -- Yes --> D{What kind of artifact?}

    D -- UI Control / Widget --> E{Exists in NEW Foundation?<br/>@primitives or @components/global/*}
    E -- Yes --> E1[SWAP: Replace OLD ui/* import<br/>Translate props per Section 3 Matrix<br/>Validate against component-definition-props.json]
    E -- No --> E2{Used by >= 2 pages?}
    E2 -- Structural shell only --> L1[Place in src/components/layouts/<br/>Export from barrel]
    E2 -- Shared form group --> G1[Place in src/components/global/forms/<br/>Export from barrel]
    E2 -- Shared UI / Media / Icon --> G2[Place in src/components/global/ui/<br/>Export from barrel]
    E2 -- Single page only --> P1[Place in src/components/pages/{page}/<br/>Export from page barrel]

    D -- Hook / State / Config / Util --> H1[Move to src/hooks/, src/lib/, or src/types/<br/>No src/config/ or src/state/ folders]

    D -- CSS Rule in components.css<br/>or OLD/*.css --> S1{Can primitives + standard<br/>Tailwind v4 utilities express it?}
    S1 -- Yes --> S2[REWRITE IN JSX: Use @primitives variants<br/>& approved TW4 token classes<br/>Delete legacy CSS rule & !important]
    S1 -- No --> S3{Is it an app-wide reusable<br/>utility e.g. no-scrollbar?}
    S3 -- Yes --> S4[PROMOTE TO UTILITIES.CSS:<br/>Add @utility in src/styles/utilities.css<br/>Run manual lock update after approval]
    S3 -- No --> S5{Is it a theme/palette override<br/>e.g. .photo-journey?}
    S5 -- Yes --> S6[RECONCILE IN CANONICAL THEME:<br/>Map to src/styles/colors.css & theme-base.css<br/>Never redefine tokens in components]
    S5 -- No --> S7[EMBED IN OWNING TSX COMPONENT:<br/>Static <style> block using .component-name<br/>& .component-name_element selectors]

    E1 & L1 & G1 & G2 & P1 & H1 & S2 & S4 & S6 & S7 --> V[Run tsc, vite build, &<br/>foundation-drift.mjs check]
```

---

## 2. Alias, `components.json` & Lock-File Contract

Before migrating components on any page slice, agents must honor the exact path aliases and lock files in `NEW/booking-app/`:

| Config / Lock File                            | Role in `NEW/booking-app/`                                         | Mandatory Agent Rule                                                                                                     |
| :-------------------------------------------- | :----------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------- |
| `NEW/booking-app/components.json`             | Declares `@primitives`, `@components`, `@lib`, `@hooks`, `@icons`  | Never run `shadcn add` into `src/components/ui/`; `ui` aliases to `@primitives` (`src/components/primitives/`).          |
| `NEW/booking-app/tsconfig.json`               | TypeScript module resolution (`@primitives`, `@components/*`, ...) | Import primitives from `@primitives`; import composites from `@components/global/ui`, `@components/global/forms`, etc.   |
| `.foundation/style-definitions.lock.json`     | Locked CSS custom properties, `@theme` scales, and `@utility` set  | Read-only during page PRs. Any new `@utility` (like `no-scrollbar`) requires Gary's approval + manual CI `update`.       |
| `.foundation/component-definition-props.json` | Locked Foundation components, props interfaces, and variant unions | Read-only during page PRs. Consuming code must pass valid prop names/variants; new shared components update post-review. |

---

## 3. Primitive Swap & Prop Translation Matrix (`OLD` -> `NEW`)

In `OLD/`, controls lived in `OLD/src/components/ui/*` (Radix + `cva` + `cn()` + `lucide-react`). In `NEW/booking-app/`, all 50 atomic/overlay primitives live in `src/components/primitives/` (`@primitives`) and 16 composites live in `src/components/global/{ui,forms}/` (`@base-ui/react` + `@tabler/icons-react`, zero `cn()` inside primitives).

### 3.1 Component & Import Replacement Map

| `OLD` Import / Component                         | `──▶` | `NEW` Canonical Import                                     | Migration Action & Notes                                                                                     |
| :----------------------------------------------- | :---: | :--------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| `@/components/ui/Button` (`Button`)              | `──▶` | `@primitives` (`Button` or `IconButton`)                   | Map props per Table 3.2; use `IconButton` (with required `ariaLabel`) for square/circle icon-only controls.  |
| `@/components/ui/Pill` (`Pill`, `PillButton`)    | `──▶` | `@primitives` (`Badge`, `Button`, or `Toggle`)             | Static status/tag -> `<Badge>`; clickable filter/sort chip -> `<Button rounded>` or `<Toggle rounded>`.      |
| `@/components/ui/banner` (`Banner`)              | `──▶` | `@primitives` (`Alert`) or `@components/global/ui`         | Compose `<Alert>` + `<Button>` action; promote `Banner` to `global/ui/` only if reused across >= 2 pages.    |
| `@/components/ui/ReservationSummaryBar`          | `──▶` | `@components/global/ui` (`ReservationSummaryBar`)          | Domain UI widget (not a primitive) — migrate into `src/components/global/ui/` and re-export from `index.ts`. |
| `@/components/ui/{dialog,sheet,drawer,popover}`  | `──▶` | `@primitives` (`Dialog*`, `Sheet*`, `Drawer*`, `Popover*`) | Base UI v1 backed; replace Radix `asChild` with Base UI `render={<TriggerElement />}`.                       |
| `@/components/ui/{tabs,accordion,collapsible}`   | `──▶` | `@primitives` (`Tabs*`, `Accordion*`, `Collapsible*`)      | Replace `[role="tablist"]` CSS hacks with `<Tabs variant="line">` or `<Tabs variant="pill">`.                |
| `@/components/ui/{input,textarea,select,switch}` | `──▶` | `@primitives` (`Input`, `Textarea`, `Select`, `Switch`)    | Pass `label`, `description`, `error` directly on primitive controls instead of manual wrapper divs.          |
| `@/components/ui/{checkbox,radio-group,slider}`  | `──▶` | `@primitives` (`Checkbox`, `RadioGroup`, `Slider`)         | Supports `size="sm\|md\|lg"` and `color="primary\|secondary\|light\|dark"` utility scaling out of the box.   |
| `@/components/ui/{calendar,command,carousel}`    | `──▶` | `@components/global/forms` or `@components/global/ui`      | `Calendar` / `DatePicker` / `DateRangePicker` live in `@components/global/forms`; `Carousel` in `global/ui`. |
| `@/components/forms/date-range-picker`           | `──▶` | `@components/pages/arrival` (composing `global/forms`)     | Booking-specific rate/restriction calendar cells belong in `pages/arrival/` composing `Calendar` / tokens.   |
| `@/components/forms/phone-input`                 | `──▶` | `@components/global/forms` (`PhoneInput`)                  | Shared guest/manage phone field composing `InputGroup` + `Select` / `Combobox` from Foundation.              |
| `@/components/feedback/{empty,error,loading}-*`  | `──▶` | `@primitives` (`Empty`, `Alert`, `Spinner`, `Skeleton`)    | Replace bespoke feedback wrappers directly with Foundation feedback primitives.                              |
| `@/components/global/{SmartImage,RegistryIcon}`  | `──▶` | `@components/global/ui` (`SmartImage`, `RegistryIcon`)     | Migrate in `COW-233` (`eslint.config.mjs` forbids raw `<img>` everywhere except `SmartImage.tsx`).           |
| `lucide-react` icons                             | `──▶` | `@tabler/icons-react` (or `<RegistryIcon>` for D1 SVGs)    | Use `@tabler/icons-react` for UI chrome icons and `<RegistryIcon>` for tenant/CMS amenity & building SVGs.   |

### 3.2 `Button` & `Badge` (`Pill`) Prop Translation Ladder

| `OLD` Prop / Value (`Button.tsx` / `Pill.tsx`) | `──▶` | `NEW` Prop / Value (`button.tsx` / `badge.tsx`)                     | Notes                                                                                     |
| :--------------------------------------------- | :---: | :------------------------------------------------------------------ | :---------------------------------------------------------------------------------------- |
| `colorScheme="dark"` .. `"paper"`              | `──▶` | `color="dark"` .. `"paper"` (or `"primary"`/`"secondary"`)          | Prop renamed from `colorScheme` to `color`. All 14 brand palette names remain valid.      |
| `borderColor="background\|foreground\|faded"`  | `──▶` | `borderIntent="background\|foreground\|faded"`                      | Prop renamed from `borderColor` to `borderIntent`.                                        |
| `variant="filled\|outline\|transparent"`       | `──▶` | `variant="filled\|outline\|pill-outline\|translucent\|transparent"` | Identical core names; `pill-outline` and `translucent` are first-class variants.          |
| `size="xsmall"`                                | `──▶` | `size="xs"`                                                         | Maps to `.btn-xs` / `.pill-xs`.                                                           |
| `size="small"`                                 | `──▶` | `size="sm"`                                                         | Maps to `.btn-sm` / `.pill-sm`.                                                           |
| `size="default"`                               | `──▶` | `size="default"`                                                    | Maps to `.btn` / `.pill-default`.                                                         |
| `size="medium"`                                | `──▶` | `size="md"`                                                         | Maps to `.btn-md` (`Button` only).                                                        |
| `size="large"`                                 | `──▶` | `size="lg"`                                                         | Maps to `.btn-lg` / `.pill-lg`.                                                           |
| `size="xlarge"`                                | `──▶` | `size="xl"`                                                         | Maps to `.btn-xl` (`Button` only).                                                        |
| `size="room-card"`                             | `──▶` | `size="xs"` + `className="min-h-11 w-full"`                         | Legacy `.btn-card` (`min-h: 11 * unit` over `btn-xs`); do not add domain sizes to Button. |
| `size="room-card-fitted"`                      | `──▶` | `size="xs"` + `className="min-h-10"`                                | Legacy `.btn-card-fitted` (`min-h: 10 * unit` over `btn-xs`).                             |
| `rounded-full` class override on `Button`      | `──▶` | `rounded` boolean prop (`rounded={true}`)                           | Applies `.btn-rounded` (`--ap-button-rounded: 9999px`) cleanly without `!important`.      |
| `textCase="uppercase\|title\|lowercase"`       | `──▶` | Theme `data-button-case` or `toTitleCase()` helper                  | Respect `--ap-button-case` token; never use CSS `capitalize` for editorial Title Case.    |
| `asChild`                                      | `──▶` | `render={<a href="...">...</a>}`                                    | `@base-ui/react` composition pattern replaces Radix `<Slot>` / `asChild`.                 |

---

## 4. CSS Classification Decision Tree (`components.css` & Legacy `.css` Files)

When migrating a page that touches rules from `components.css` (or `OLD/src/styles/{room-photo-tour,RateCard,RoomListCard}.css`, `ProductionBasicRateTray.css`, `manage-editorial.css`), evaluate **every** selector block through these five gates in strict order:

### Gate 1 — Is the selector live on an active page?
- Search the `OLD` TSX tree for the class/keyframe name.
- **If 0 live callers** (e.g., `@keyframes j-rise`, legacy `.j-photo-peek`, superseded `.j-feature-cycle` / `.j-hotspot-card` if replaced by `FocusAmenity`): **DROP IT.** Record as retired bloat in the PR mapping table.

### Gate 2 — Is the rule only overriding an old primitive with `!important` or setting standard tokens?
- Inspect all 31 `!important` declarations in `components.css` (e.g., `.j-tour-control`, `.j-panel-close`, `.j-photo-dot`). Most existed only because `OLD` wrapped `<Button>` and fought its padding, min-width, border, and hover color.
- **Action:** Replace with `<IconButton variant="translucent" color="smoke" rounded>` or a native `<button>` inside the owning component (for circular medallion pins requiring round focus rings), and express standard flex/grid, spacing, colors (`bg-smoke`, `text-paper`, `bg-smoke/85`), radii, and typography with **Tailwind v4 utilities** (`prefix-(--var)`, `text-(length:--...)`, `border-0!`).

### Gate 3 — Is it a genuinely reusable, component-agnostic utility?
- Criteria: (a) 1–5 declarations of generic CSS behavior (scrollbars, text-wrap, mask helpers), (b) zero component-specific geometry or magic pixel offsets, and (c) needed by `>= 2` unrelated components.
- **Action:** Move to **`NEW/booking-app/src/styles/utilities.css`** as a Tailwind v4 `@utility` rule, document it, and run the manual lock update (`node scripts/foundation-drift.mjs update`) once approved.
- **Confirmed `components.css` match:**
  ```css
  @utility no-scrollbar {
    scrollbar-width: none;
    -ms-overflow-style: none;
    &::-webkit-scrollbar {
      display: none;
    }
  }
  ```

### Gate 4 — Is it defining or overriding palette/semantic tokens?
- Criteria: Sets `--color-*`, `--paper`, `--smoke`, `--alpine-linen`, `--card-*`, or `--calendar-*` (e.g., `.photo-journey` in `components.css` lines 9–20, `[data-card-theme="paper"]` in `RoomListCard.css`, `--calendar-*` in `OLD/src/styles/index.css`).
- **Action:** **Never** define design tokens or duplicate OKLCH values inside components (`STYLING-STANDARDS.md` §Token boundaries). Reconcile against `src/styles/colors.css` and `src/styles/theme-base.css` (note lines 10–19 of `components.css` had literal duplicate lines and hardcoded OKLCH overrides). Use approved semantic utilities (`bg-smoke text-paper`) or a documented theme scope in `src/styles/`.

### Gate 5 — Does it require the Embedded Component `<style>` Exception?
- Criteria (`STYLING-STANDARDS.md` §Embedded component CSS exception): Uncropped photography viewport math (`min(100%, calc(100dvh * var(--photo-gallery_ratio)))`), editorial neighbor strips, SVG noise/grain & `blur(64px)` halo filters, percentage hotspot coordinates, container-query (`cqw`) rate-card artwork overlays (`RateCard.css`), double-frame pseudo-borders, or multi-step exit/enter keyframe choreography.
- **Action:** Embed a static `<style>{`...`}</style>` block inside the **single owning `.tsx` component** (hoisted to a module-level `const COMPONENT_CSS = ...` string so React does not recreate strings, and rendered once at the component root—not inside `.map()` loops) following `STYLING-STANDARDS.md` naming:

| Construct           | Required Naming Pattern (`STYLING-STANDARDS.md`) | Example (`PhotoGallery.tsx`)                     | Forbidden Legacy Pattern                  |
| :------------------ | :----------------------------------------------- | :----------------------------------------------- | :---------------------------------------- |
| Root selector       | `.kebab-component-name`                          | `.photo-gallery`                                 | `.j-photo-viewport` (unscoped global)     |
| Child element       | `.kebab-component-name_element`                  | `.photo-gallery_fx-halo`, `.photo-gallery_slide` | `.j-fx-halo`, `.j-photo-image > img`      |
| Component state     | `.kebab-component-name_is-state`                 | `.photo-gallery_is-details-open`                 | `.is-open`, `.is-hidden` (bare globals)   |
| `@keyframes`        | `kebab-component-name_animation`                 | `photo-hotspots_amenity-enter`                   | `@keyframes j-amenity-enter`              |
| Local CSS parameter | `--kebab-component-name_param`                   | `--photo-gallery_ratio`                          | `--photo-ratio`, `--color-smoke` override |

- **Cross-Component Coordination Rule (`STYLING-STANDARDS.md` line 24):** In `components.css` lines 488–510, `.j-room-stage.is-details-open` reached down into 8 child classes (`.j-photo-prev`, `.j-tour-actions > button`, `.j-roomnav-desktop`, etc.) to hide them when details opened. In `NEW`, **never** write parent CSS selectors targeting child components' classes. Pass `isDetailsOpen: boolean` as a React prop from `PhotoRoomStage` / `PhotoRoomTour` to `PhotoFilters`, `PhotoGallery`, and `PhotoRoomFooter`, and let each component toggle its own state class or Tailwind `data-[details-open=true]:opacity-0 data-[details-open=true]:pointer-events-none`.
- **Document-Level Selector Rule (`STYLING-STANDARDS.md` line 24):** `html:has(.j-room-spreads):not(.j-room-scroll-animating) { scroll-snap-type: y proximity; }` (line 544) mutates `<html>` and **requires explicit approval** in `COW-235` with narrowly bounded ownership on `PhotoRoomStage`.

---

## 5. Complete `components.css` Selector-by-Selector Disposition Table

Every rule in `OLD/src/styles/room-photo-tour.css` (consolidated `components.css`, lines 1–1072) is mapped below to its target issue, `NEW` destination, disposition gate, and required selector rename:

| `components.css` Lines                     | Legacy Selector / Block                                                                                            | Issue     | Gate            | `NEW/booking-app/` Destination                                      | Required New Selector / Action                                                                                                                    |
| :----------------------------------------- | :----------------------------------------------------------------------------------------------------------------- | :-------- | :-------------- | :------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------ |
| `1–2`                                      | `@import "./colors.css"; @import "./typography.css";`                                                              | `COW-233` | **A — Drop**    | None (`src/styles/theme.css` owns imports)                          | Do not copy; `theme.css` already imports canonical layers in order.                                                                               |
| `9–20`                                     | `.photo-journey` (contains duplicate `--color-*` lines)                                                            | `COW-233` | **D — Theme**   | `src/styles/theme-base.css` / `colors.css` + shell `bg-smoke`       | Remove duplicate declarations; bind Photo shell to canonical `--smoke`, `--paper`, `--alpine-linen` tokens.                                       |
| `24–86`                                    | `.j-photo-filter-desktop`, `-pair`, `-segment`, `-strip`, `-nav`, `-actions`                                       | `COW-235` | **B + C**       | `src/components/pages/rooms/PhotoFilters.tsx`                       | Express grid/flex/`sm:`/`min-[1440px]:` in Tailwind v4 + `no-scrollbar` utility + `invisible` for hidden nav.                                     |
| `89–94`, `463–511`                         | `.j-room-tour`, `.j-room-tour.is-details-open ...`                                                                 | `COW-235` | **E — Embed**   | `src/components/pages/rooms/PhotoRoomTour.tsx`                      | Scope as `.photo-room-tour`; replace cross-child `.is-details-open` overrides with explicit React props.                                          |
| `95–132`, `473–483`                        | `.j-photo-viewport`, `-track`, `-slide`, `-image`                                                                  | `COW-235` | **E — Embed**   | `src/components/pages/rooms/PhotoGallery.tsx`                       | Scope as `.photo-gallery`, `.photo-gallery_viewport`, `.photo-gallery_image` with `--photo-gallery_ratio`.                                        |
| `134–185`                                  | `.j-tour-control`, `.j-tour-arrow`, `.j-tour-chevron`                                                              | `COW-235` | **B / E**       | `src/components/pages/rooms/PhotoTourControl.tsx` (or `global/ui/`) | Replace `!important` overrides with `<IconButton>` props; embed mask-only `.photo-tour-control_chevron` if kept.                                  |
| `166–180`, `421–428`, `663–678`            | `.j-journey-header`, `.j-journey-back`, `-back-icon`                                                               | `COW-234` | **B / E**       | `src/components/layouts/PhotoJourneyHeader.tsx`                     | Layout flex/border in Tailwind v4; embed multi-stop smoke scrim gradient under `.photo-journey-header`.                                           |
| `186–230`, `470–472`, `687–696`            | `.j-photo-prev`, `.j-photo-next`, `.j-photo-pagination`, `.j-photo-dot`                                            | `COW-235` | **B + E**       | `src/components/pages/rooms/PhotoGallery.tsx`                       | Position controls via Tailwind or `.photo-gallery_nav-*`; eliminate `!important` by owning button classes.                                        |
| `231–336`, `697–729`, `950–983`            | `.j-hotspots`, `.j-hotspot*`, `.j-pin-*`, `@keyframes j-amenity-enter`                                             | `COW-235` | **E — Embed**   | `src/components/pages/rooms/PhotoHotspots.tsx`                      | Scope as `.photo-hotspots`, `.photo-hotspots_anchor`, `.photo-hotspots_pin`, `@keyframes photo-hotspots_enter`.                                   |
| `295–305`                                  | `.j-side-focus-amenities-host`                                                                                     | `COW-235` | **B — TW4**     | `src/components/pages/rooms/PhotoRoomTour.tsx`                      | Pure Tailwind: `pointer-events-none absolute inset-x-8 top-23.5 z-1 hidden sm:flex [&>*]:pointer-events-auto`.                                    |
| `337–373`, `641–647`, `793–832`            | `.j-tour-footer`, `.j-tour-actions`, `.j-roomnav-*`                                                                | `COW-235` | **E — Embed**   | `src/components/pages/rooms/PhotoRoomFooter.tsx`                    | Scope as `.photo-room-footer`, `.photo-room-footer_actions`, `.photo-room-footer_nav` + top scrim pseudo-el.                                      |
| `374–418`, `601–639`, `648–655`, `767–790` | `.j-tour-details`, `.j-tour-amenities`, `.j-amenity-list`, `.j-panel-close`, `.j-tour-feature`, `.j-feature-cycle` | `COW-235` | **A / B / E**   | `src/components/pages/rooms/PhotoRoomDetails.tsx`                   | Drop dead `.j-tour-feature`/`.j-feature-cycle` if unused; use `<Sheet>` on mobile or scoped `.photo-room-details`.                                |
| `429–462`, `543–551`, `679–683`            | `.j-room-stage`, `.j-room-spreads`, `.j-room-filters`, `html:has(...)`                                             | `COW-235` | **E — Embed**   | `src/components/pages/rooms/PhotoRoomStage.tsx`                     | Scope as `.photo-room-stage` (`--photo-room-stage_top`); obtain explicit approval for `html:has(...)` snap rule.                                  |
| `515–541`                                  | `.j-photo-neighbor` (`.is-prev`, `.is-next`)                                                                       | `COW-235` | **E — Embed**   | `src/components/pages/rooms/PhotoGallery.tsx`                       | Scope as `.photo-gallery_neighbor`, `.photo-gallery_neighbor-prev`, `.photo-gallery_neighbor-next`.                                               |
| `554–600`                                  | `.j-photo-peek`                                                                                                    | `COW-235` | **A — Drop**    | None (verify 0 callers in `OLD`)                                    | Legacy rule superseded by `.j-photo-neighbor`; drop once confirmed unused.                                                                        |
| `730–766`                                  | `.j-highlight-row`, `.j-highlight-card`, `.j-highlight-num`                                                        | `COW-235` | **B / E**       | `src/components/pages/rooms/PhotoMobileHighlights.tsx`              | Horizontal scroll-snap & pressed states expressible in Tailwind v4 (`snap-x snap-mandatory aria-pressed:...`).                                    |
| `834–843`                                  | `@keyframes j-rise`                                                                                                | `COW-235` | **A — Drop**    | None                                                                | Dead keyframe (0 references in `components.css` or `OLD`); use canonical `animate-fade-up` if needed.                                             |
| `854–858`                                  | `.j-cms-icon`                                                                                                      | `COW-233` | **B — TW4**     | `src/components/global/ui/RegistryIcon.tsx` (or `CmsAmenityIcon`)   | Replace 3-line class with inline Tailwind `block shrink-0 object-contain`.                                                                        |
| `861–867`                                  | `.no-scrollbar`                                                                                                    | `COW-233` | **C — Utility** | `NEW/booking-app/src/styles/utilities.css`                          | Add `@utility no-scrollbar` in `utilities.css` and run manual lock update.                                                                        |
| `871–916`                                  | `.j-fx-badge`, `.j-fx-halo`, `.fx-backlight`, `.fx-grain`                                                          | `COW-235` | **E — Embed**   | `src/components/pages/rooms/PhotoGallery.tsx`                       | Matches `STYLING-STANDARDS.md` canonical example: `.photo-gallery_fx-halo`, `.photo-gallery_fx-grain`, etc.                                       |
| `919–946`                                  | `.j-price-sort-toggle`, `-label`, `@keyframes j-price-sort-state`                                                  | `COW-235` | **E — Embed**   | `src/components/pages/rooms/PriceSortToggle.tsx`                    | Compose `<Button rounded>` + scoped `.price-sort-toggle_label` & `@keyframes price-sort-toggle_enter`.                                            |
| `987–1071`                                 | `.manage-editorial`, `.manage-*`                                                                                   | `COW-241` | **B + E**       | `src/components/pages/manage/ManageReservationPage.tsx`             | Replace `[role="tablist"]` & `.checkout-field` overrides with `<Tabs variant="line">` & `<Input>` variants; scope header scrim to `ManageHeader`. |

### Other Legacy Stylesheets in `OLD/` (Must Follow the Same 5-Gate Workflow)

| Legacy Stylesheet in `OLD/`                            | Target Issue | Required Migration Handling                                                                                                                                                                                                      |
| :----------------------------------------------------- | :----------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OLD/src/styles/RoomListCard.css` (`190` lines)        | `COW-235`    | Move `[data-card-theme]` token mappings to approved theme layer if retained; convert room-card classes to Tailwind v4 in `pages/rooms/`.                                                                                         |
| `OLD/src/styles/RateCard.css` (`733` lines)            | `COW-236`    | Split: standard rate list/drawer UI (`rc-*`) -> `<Drawer>`/`<Sheet>`/`<Card>` primitives; container-query (`cqw`) poster frame & double border -> embed in `pages/rates/ConfigurableRateCard.tsx` (`.configurable-rate-card_*`). |
| `OLD/src/components/rates/ProductionBasicRateTray.css` | `COW-236`    | Do not copy `.css` file; inline grid/drawer layout classes directly in `ProductionBasicRateTray.tsx`.                                                                                                                            |
| `OLD/src/manage/manage-editorial.css` (`41` lines)     | `COW-241`    | Same rules as `components.css` lines `987–1071`; replace with variant props on `ManageReservationPage` + `<Tabs>`/`<Input>` primitives.                                                                                          |

---

## 6. Pre-PR Drift & Acceptance Checklist (Required on Every Issue)

1. **Zero `OLD` or Colocated `.css` Imports:** `grep -rn "OLD/" NEW/booking-app/` and `find NEW/booking-app/src/components -name "*.css"` both return empty.
2. **Embedded `<style>` Audit (`STYLING-STANDARDS.md`):**
   - Every selector inside `<style>{...}</style>` starts with `.owning-component-kebab` (and `_*` for elements/states/keyframes/`--*` rendering vars).
   - Zero hex literals (`#...`), `rgb(...)` brand colors, or unapproved tokens inside embedded `<style>` (except physical rendering alpha like film-grain vignette `rgb(0 0 0 / 0.38)`).
   - `@media (prefers-reduced-motion: reduce)` included whenever custom transitions or `@keyframes` are embedded.
3. **Drift Runner Gate:** Run `node scripts/foundation-drift.mjs check --staged` (must score `100% compliant` or have explicit Gary-approved overrides recorded). If an approved shared component or `@utility` was added, trigger the manual lock update only after Gary's review.
4. **Breakpoint & Dual-Layout Visual Parity:** Verify both `card` and `photo` layouts (where applicable) across `375px` (`<640`), `768px` (`640–1023`), `1280px` (`1024–1439`), `1440px`, and `1600px+`.
