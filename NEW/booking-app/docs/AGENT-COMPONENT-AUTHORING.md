# Component Organization & Architecture Guidelines

## 1. Purpose

Establish a consistent component architecture that promotes clear ownership, predictable dependencies, intentional reuse and maintainability across the Booking Engine.

Components must be organized according to their responsibility, scope and actual usage, rather than their visual complexity or size.

---

## 2. Canonical Directory Structure

src/\
└── components/\
&#x20;   ├── global/\
&#x20;   │   ├── forms/\
&#x20;   │   └── ui/\
&#x20;   ├── layouts/\
&#x20;   ├── pages/\
&#x20;   │   ├── arrival/\
&#x20;   │   ├── confirmation/\
&#x20;   │   ├── extras/\
&#x20;   │   ├── guest/\
&#x20;   │   ├── manage/\
&#x20;   │   ├── payment/\
&#x20;   │   ├── rates/\
&#x20;   │   └── rooms/\
&#x20;   └── primitives/

---

## 3. Component Ownership

| Directory       | Responsibility                                                             |
| --------------- | -------------------------------------------------------------------------- |
| `primitives/`   | Application-agnostic foundational UI components.                           |
| `global/ui/`    | Shared composite and application-specific UI components used across pages. |
| `global/forms/` | Shared form components, field groups and form compositions.                |
| `layouts/`      | Structural arrangements and page-level composition.                        |
| `pages/`        | Page-specific components, organized by their owning page.                  |

Every component must have one canonical location and one authoritative implementation.

---

## 4. Core UI Philosophy: Strict Isolation of Primitives

Shadcn-style repositories tend to drift over time because true atomic primitives and massive composite widgets end up in the same flat folder, importing each other freely until no one knows where anything lives. To prevent this, this repo enforces a hard two-layer boundary:

1. **Primitives (`src/primitives/`):** Truly atomic, single-concern building blocks (`button`, `input`, `badge`, `dialog`, etc.). Every primitive is a **single, self-contained `.tsx` file** with **zero local imports**.

2. **Composites (`src/components/`):** Higher-level widgets (`calendar`, `data-table`, `combobox`, `command`, `sidebar`, `form`, etc.) that legitimately compose multiple primitives together.

**One-way dependency rule:** `src/components/` and app code may import from `@primitives`. Files inside `src/primitives/` may **never** import from each other, from `src/components/`, or from any local utility/alias.

---

## 5. Primitive vs. Composite Classification**

### **Tier 1: Atomic Primitives**

**Location:** `src/components/primitives/`

Foundational UI building blocks that provide a single, clearly defined responsibility.

| Category   | Components                                                                                                |
| ---------- | --------------------------------------------------------------------------------------------------------- |
| Actions    | `button`, `icon-button`, `toggle`, `link`                                                                 |
| Inputs     | `input`, `textarea`, `checkbox`, `radio`, `radio-group`, `switch`, `slider`, `native-select`, `input-otp` |
| Indicators | `label`, `badge`, `avatar`, `kbd`                                                                         |
| Feedback   | `skeleton`, `spinner`, `progress`, `alert`, `empty`                                                       |
| Structure  | `separator`, `box`, `card`, `stack`, `cluster`, `grid`, `scroll-area`, `collapsible`                      |
| Media      | `aspect-ratio`, `image`                                                                                   |
| Content    | `code`, `table` (semantic HTML only)                                                                      |

### **Tier 2: Standalone Headless & Overlay Primitives**

**Location:** `src/components/primitives/`

Self-contained interactive components that encapsulate accessibility, interaction state, focus management and presentation behavior without application-specific business logic.

| Category         | Components                                  |
| ---------------- | ------------------------------------------- |
| Disclosure       | `accordion`, `tabs`                         |
| Floating content | `tooltip`, `hover-card`, `popover`          |
| Overlays         | `dialog`, `alert-dialog`, `drawer`, `sheet` |
| Menus            | `dropdown-menu`, `context-menu`             |
| Selection        | `select`, `toggle-group`                    |
| Navigation       | `breadcrumb`                                |
| Interaction      | `resizable`                                 |
| Notifications    | `toast`                                     |

### **Tier 3: Composites**

**Location:** `src/components/global/ui/` or `src/components/global/forms/`

Components that combine primitives or other shared components to provide more advanced functionality.

| Category             | Components                              |
| -------------------- | --------------------------------------- |
| Date selection       | `calendar`, `date-picker`               |
| Search and selection | `combobox`, `command`                   |
| Data presentation    | `data-table`, `pagination`, `chart`     |
| Media                | `carousel`                              |
| Navigation           | `menubar`, `navigation-menu`, `sidebar` |
| Forms                | `form`, `input-group`, `file-upload`    |
| Actions              | `button-group`                          |
| Content              | `code-block`                            |

Tier 3 classification does not automatically require global placement. A composite exclusively supporting a specific page belongs within that page's directory.


---

## 6. Global Components

**Location:** `src/components/global/`

Global components are non-primitive components shared between multiple pages.

Unlike primitives, global components may contain application-specific presentation and booking-domain behavior.

### **Global UI**

**Location:** `src/components/global/ui/`

Reusable visual and interactive components.

Examples:

- Reservation Summary
- Stay Details
- Price Breakdown
- Occupancy Selector
- Property Selector
- Booking Progress
- Image Gallery
- Policy Summary

### **Global Forms**

**Location:** `src/components/global/forms/`

Reusable form components, field compositions and shared form interaction patterns.

Examples:

- Guest Name Fields
- Address Fields
- Phone Number Field
- Email Confirmation Fields
- Consent Fields
- Country Selector

Shared validation schemas and non-visual business logic belong in the appropriate `lib/` directories, rather than inside form components.

---

## 7. Layout Components

**Location:** `src/components/layouts/`

Layouts define the structural arrangement of an application, page or content region.

Their responsibilities include positioning, responsive behavior, spacing, content regions and structural composition.

| Example              | Responsibility                        |
| -------------------- | ------------------------------------- |
| `BookingLayout`      | Overall Booking Engine structure      |
| `SplitPaneLayout`    | Primary and secondary content regions |
| `CheckoutLayout`     | Checkout content arrangement          |
| `SingleColumnLayout` | Centered single-column presentation   |

Layouts must not own page-specific business logic, API requests, reservation mutations or page-specific component implementations.

Page-specific content should be supplied through children, slots or explicit component properties.

--- 

## 8. Page Components

**Location:** `src/components/pages/{page}/`

Components exclusively associated with a particular page must reside within that page's directory.

This includes page entry components, sections, cards, dialogs, forms and supporting UI compositions that are not shared with other pages.

| Page directory  | Example components                                           |
| --------------- | ------------------------------------------------------------ |
| `arrival/`      | ArrivalPage, ArrivalCalendar, DateSelectionPanel             |
| `rooms/`        | RoomsPage, RoomCard, RoomHotspot, RoomMatchingPanel          |
| `rates/`        | RatesPage, RateCard, RateComparison                          |
| `extras/`       | ExtrasPage, ExtraCard, UpgradeCard                           |
| `guest/`        | GuestPage, GuestDetailsForm                                  |
| `payment/`      | PaymentPage, PaymentForm, PaymentReview                      |
| `confirmation/` | ConfirmationPage, ConfirmationDetails                        |
| `manage/`       | ManageReservationPage, ReservationLookup, CancellationDialog |

Component size, complexity or composition does not determine whether it belongs in a page directory.

**Page ownership takes precedence over composite classification.**

---

## 9. Component Placement Decision


---

## 10. Dependency Hierarchy

Components must follow a predictable, directional dependency model.

Dependencies flow downward. Higher-level components may consume lower-level components directly.

| Consumer   | Primitives | Global | Layouts | Pages         |
| ---------- | ---------- | ------ | ------- | ------------- |
| Primitives | Yes        | No     | No      | No            |
| Global     | Yes        | Yes    | No      | No            |
| Layouts    | Yes        | Yes    | Yes     | No            |
| Pages      | Yes        | Yes    | Yes     | Own page only |

Circular dependencies are prohibited at every level.

Page components must never import components from another page directory.

---

## 11. Component Promotion

Components should be promoted to a shared location only when their reuse is established.

| Existing location | New requirement                                 | Action                                     |
| ----------------- | ----------------------------------------------- | ------------------------------------------ |
| Page directory    | Required by another page                        | Promote to `global/ui/` or `global/forms/` |
| Global            | Identified as an application-agnostic primitive | Refactor and promote to `primitives/`      |
| Page or global    | Responsibility is exclusively structural        | Relocate to `layouts/`                     |

Promotion must preserve existing functionality, accessibility, styling and public component contracts.

Do not duplicate a component to support another page. Extend its existing implementation through appropriate properties, variants or composition.

Do not promote components based solely on anticipated future reuse.

---

## 12. Naming Conventions

| Element                     | Convention         | Example                   |
| --------------------------- | ------------------ | ------------------------- |
| Directories                 | kebab-case         | `global/forms/`           |
| Primitive files             | kebab-case         | `icon-button.tsx`         |
| Application component files | PascalCase         | `ReservationSummary.tsx`  |
| React components            | PascalCase         | `ReservationSummary`      |
| Component properties        | camelCase          | `displayTotal`            |
| Component property types    | PascalCase + Props | `ReservationSummaryProps` |
| Barrel exports              | `index.ts`         | `global/ui/index.ts`      |

Names must describe the component's responsibility rather than its current visual treatment or implementation history.

Avoid ambiguous naming such as `NewCard`, `CustomButton`, `UpdatedLayout` or `RoomCardV2`.

---

## 13. Imports and Barrel Exports

Every component category and page directory must expose its public components through an appropriate `index.ts` barrel.

Use the established `@components/*` alias for cross-directory component imports.

```typescript
import { Button, Dialog } from "@components/primitives";
import { ReservationSummary } from "@components/global/ui";
import { BookingLayout } from "@components/layouts";
```

Deep imports that bypass public component exports are prohibited.

Same-directory relative imports are permitted for internal implementation details. Components must not import from their own barrel when doing so creates circular dependencies.

* `src/primitives/index.ts` is the canonical barrel file re-exporting every primitive (`export * from "./<name>";`).
* Outside of `src/primitives/`, always import primitives from `@primitives` (never deep relative paths).

Keep all internal repository paths behind standardized `@*` aliases defined in `tsconfig.json` so moving folders later never requires rewriting imports:

  * `@primitives` / `@primitives/*`
  * `@components` / `@components/*`
  * `@api` / `@api/*`
  * `@data` / `@data/*`
  * `@icons` / `@icons/*`
  * `@lib` / `@lib/*`
  * `@hooks` / `@hooks/*`
  * `@types` / `@types/*`
  * `@styles` / `@styles/*`


Barrel exports must be deliberate. Internal implementation details should not automatically become public exports.

---

## 14. Design System Requirements

All component tiers must consume the established design system and semantic design tokens.

| Requirement         | Standard                                                 |
| ------------------- | -------------------------------------------------------- |
| Colors              | Semantic color tokens                                    |
| Typography          | Defined typography tokens                                |
| Spacing             | Established spacing scale                                |
| Borders             | Semantic border tokens                                   |
| Radius              | Defined radius tokens                                    |
| Shadows             | Established elevation tokens                             |
| Variants            | Explicit, reusable component variants                    |
| Responsive behavior | Established responsive conventions                       |
| Accessibility       | Semantic HTML, keyboard interaction and focus management |

Primitives must not contain property-specific styling, tenant-specific content or booking-specific business rules.

Application components may apply contextual styling through approved semantic tokens and component variants.

---

## 15. Separation of Responsibilities

The `components/` directory is reserved for visual components and their presentation-specific behavior.

| Responsibility        | Canonical location         |
| --------------------- | -------------------------- |
| Reusable React hooks  | `src/hooks/`               |
| Business logic        | `src/lib/`                 |
| Validation schemas    | `src/lib/validation/`      |
| Shared types          | `src/types/`               |
| Static assets         | `src/assets/`              |
| Global styles         | `src/styles/`              |
| Generated API clients | `api/client/generated/`    |
| API contracts         | `api/contracts/`           |
| Server-side routes    | `worker/src/routes/`       |
| Tests                 | `workflows/tests/booking/` |

Components should consume these resources rather than introduce duplicate implementations.

Do not create standalone `config/` or `state/` directories. Classify configuration and state-related files according to their actual responsibilities within `lib/` or `types/`.

---

## 16. Component Migration Requirements

When migrating components from `OLD` to `NEW`, the implementing agent must:

1. Identify the component's actual responsibility and usage.
2. Determine its canonical destination using these guidelines.
3. Check whether an equivalent implementation already exists in `NEW`.
4. Copy only required components and their confirmed dependencies.
5. Consolidate duplicate implementations without losing required functionality.
6. Correct imports, aliases and barrel exports.
7. Preserve approved design tokens, accessibility and component behavior.
8. Validate the component within its intended page.
9. Record the original and new file locations.
10. Obtain approval before completing the page migration.

The legacy directory structure is not authoritative. Existing components must be classified according to their responsibilities before being introduced into `NEW`.

---

## 17. Mandatory Architecture Rules

* Every component has one canonical implementation.
* All visual components reside within components/.
* Primitives remain application-agnostic.
* Global components require established cross-page reuse.
* Layouts own structure, not business logic.
* Page-specific components remain within their owning page.
* Cross-page component imports are prohibited.
* Dependencies follow the established hierarchy.
* Public component imports use canonical barrels and aliases.
* Components consume the established design system.
* No speculative abstractions or duplicate implementations.
* No automatic component deletion or export removal.
* These requirements apply to all newly created, migrated and modified Booking Engine components.