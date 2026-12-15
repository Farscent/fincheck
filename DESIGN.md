---
name: FinCheck
description: A practical Indonesian financial planning workspace
colors:
  primary: "#173e35"
  canvas: "#f4f6f3"
  surface: "#ffffff"
  ink: "#19382f"
  secondary-text: "#52685e"
  peach: "#f0b784"
  border: "#d9e1d9"
  essentials: "#315d4a"
  emergency: "#82a589"
  goals: "#efb37c"
  flexible: "#a9b8cb"
typography:
  body:
    fontFamily: "Plus Jakarta Sans, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.8
  page-heading:
    fontFamily: "Plus Jakarta Sans, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.035em"
rounded:
  control: "10px"
  panel: "16px"
  hero: "22px"
spacing:
  small: "8px"
  medium: "16px"
  large: "24px"
  section: "28px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    padding: "13px 20px"
---

# FinCheck design system

## Current theme: student finance workspace

The primary reference is [Fynix / Finance Management SaaS](https://www.behance.net/gallery/234937291/AI-Finance-Management-SaaS-UX-UI-DashboardDesign). Its compact balance and KPI row, pale navigation, tinted panels and crisp data hierarchy inform the workspace. [Monivo / Smarter Money Management](https://www.behance.net/gallery/255912899/AI-Finance-Dashboard-Smarter-Money-Management-Design/modules/1491563811) informs the small trend displays and spending breakdown. The project covers were inspected via Behance’s official embeds. The later user references inform the two-column page finder, globe language menu and optional mirrored flow curves. Financial values, names and artwork belong to FinCheck; all charts are drawn from account records.

Forest green, white and sage carry across the whole workspace, including Analytics. Tinted glass reuses the assistant panel’s soft green lighting, inner highlights and ring motif; the strongest color lives on the balance card, with warm accents marking spending. Dense data and overlays use high-contrast text over more opaque surfaces. Bars or Flow can be selected in the dashboard and Analytics, and the choice is saved on the device. The FinCheck mark pairs a geometric F with a check. Shared surface and text tokens live in `src/finance-ui.css`; the UI uses React/TypeScript, Tailwind v4, Radix and locally owned shadcn-style components.

## Four integral visual references

Use all four references together for future changes. The screenshots guide how the product is presented; the names, assets and numbers in them are illustrative and are not FinCheck content.

| User reference | FinCheck design commitment |
| --- | --- |
| 1. High-color dashboard | Lead with a refracted green balance surface and clear safe-to-spend. Show recent real transactions in the same composition. |
| 2. Compact workspace and sidebar | Keep a labeled desktop rail and compact search header. The light sage rail continues across all screens. On mobile, use a five-destination bottom bar and a dedicated More page. |
| 3. Transaction activity | Make period → date group → entry obvious. Align amounts on the right, pair directional icons with text, and reserve row menus for Edit and Delete. Normal entry and editing use focused pages. |
| 4. Financial analytics | Keep a dedicated ledger-based analytics page in the main light theme. Show totals, spending categories and the option to switch the mirrored monthly chart between bars and smooth flows. |

Design process: [Taste Skill](https://github.com/leonxlnx/taste-skill) for a software-first public page that shows a working allocation example; [Hallmark](https://github.com/nutlope/hallmark) for contrast, focus, consistency and independent review; [Unslop](https://github.com/heydamir/unslop) for useful visual hierarchy, plain copy and removing decorative elements that do not explain the data. Keep the FinCheck mark, Plus Jakarta Sans and forest-green primary actions. The ember/apricot pair is the focal point, not the color of every control.

**Public flow:** `/` → `/register` or `/login` → `/onboarding` when needed → the requested screen. `/demo` is a public, labeled example and `/recover` handles account recovery, including existing links.

**Workspace flow:** `/dashboard`, `/transactions`, `/plan`, `/bills`, `/goals`, `/analytics`, `/learn`, `/assistant`, `/settings`, `/help` and `/more`. Transactions, bills and analytics preserve the period in the URL. Add/edit transactions, adjust the plan, add bills, manage goal savings and read lessons on addressable pages. Short confirmations and in-form help can remain dialogs when leaving would lose the task context.

### Redesign verification

- Production build and typecheck passed. All 58 automated tests passed, including route return validation and year analytics reconciliation and account isolation.
- `scripts/ux-browser-qa.mjs` passed against development and the built provider fixture in English at 1440px and Indonesian at 390px. It exercises protected deep links through signup and login, refresh on archived transactions and individual edits, Back/Forward, keyboard transaction menus and focus return, bill creation, plan and goal changes, the chart-to-ledger link, and assistant draft review in the mocked fixture. The dashboard was also checked for overflow at 320, 390, 768 and 1440px.
- Hallmark's rendered check of the public entry pages reported no blocking findings; it noted the round analytics shortcut on the balance card. The fresh visual review prompted larger mobile chart labels plus a month selector, moving emergency progress back up on Home, and a multi-date ledger test. Taste's public-page consistency check informed the contrast, touch targets and hero height. It still flags scaffold conventions such as full-viewport footers, exact screen tiles and its expected `.wrap` hierarchy. FinCheck uses a compact footer and the existing React root instead of padding or restructuring those elements to satisfy the static-page checker.

## Overview

Operate mode: familiar side navigation, primary planning workspace, clear form and review states. The chosen cultural reference is the quiet typography and practical green/orange color coding of neighborhood cooperative stationery. Grounded candidates considered: family calendar, passbook, market signage, commuter maps, cooperative stationery, school workbook, and household envelopes. The direction seed assigned the fifth candidate; the remote catalog was unavailable, so no external challengers were reviewed. Code-led implementation; no raster comps or generated imagery.

## Colors

- Font: self-hosted Plus Jakarta Sans, weights 400/500/600/700/800.
- Canvas #f4f6f3; surface #ffffff; ink #19382f; secondary #52685e.
- Brand #173e35; accent #f0b784; soft green #e5eee5; warning #8b391f.
- Border #d9e1d9. Radius 12–16px, controls 8px. Space scale 4, 8, 12, 16, 24, 32, 48px.
- Body 16px; labels 14px; headings 24–40px. Tabular numerals for money.

## Typography

Self-hosted Plus Jakarta Sans, weights 400/500/600/700/800. Body text is 16px, form labels 14px, metadata 12-13px, and page headings scale from 30px to 26.4px on mobile. Money uses tabular numerals. Large public headlines are confined to account entry.

## Layout

The labeled desktop rail starts at 208px, reduces to 172px on intermediate widths, and becomes bottom navigation at 800px. Workspace layouts stack at narrow widths. Panels use a 16px gap, with route-specific heading, loading and empty states.

## Elevation & Depth

Panels use one thin border. The mobile drawer uses a diffuse offset shadow. A brief clip-path/opacity transition introduces pages; reduced motion disables animation and transitions.

## Shapes

Gently curved controls use smaller radii than grouped work areas. Progress bars are linear and paired with amounts and targets. Status tags use compact rounded rectangles.

## Components

A proportional, labeled allocation strip shows where each income rupiah goes. Color is always paired with text; shortfall has a textual warning. The strip represents recorded amounts, never invented performance data.

FinCheck uses a reusable wallet/checkmark SVG mark, with matching favicon and PNG install icons. The longer wordmark uses a compact sidebar size to preserve the existing navigation width. ID | EN is a standard button group with a filled selected state and explicit accessible names. It appears on account entry, onboarding, the app header, and Settings. Long translations wrap naturally; user-entered form state is preserved when language changes. Monetary input controls have explicit names, with hints provided separately as descriptions.

## Do's and Don'ts

Desktop sidebar and two-column workspace; mobile scrollable navigation and stacked content. Persistent forms use visible labels and inline error/success feedback. Preview precedes income confirmation. Focus rings, reduced motion, offline banner, empty states, and pending controls are part of the interface.

## Design tokens and system layer

`src/tokens.css` is the single source for type, space, shape, depth and motion (`--ds-*`). New and revised components read only these tokens; the legacy `--green`, `--s-*` and `--finance-*` variables remain for older rules and should be retired as screens are touched. `src/system.css` loads last and owns cross-cutting behavior: one focus ring, 44px touch targets, pressed states, the segmented control, sheet and toast entrance, the translucent tab bar, tabular numerals for money, and reduced motion.

- **Type.** Caption 12px, footnote 13px, body 15px, headline 17px, title 22px, large 30px, display 40px. Display and title tighten tracking; caption loosens it. Legacy CSS was snapped to this scale (53 font-size declarations).
- **Shape.** Control 10px, card 16px, hero 22px, pill. Legacy radii were snapped (61 declarations): 3-5 to 4, 6-7 to 6, 8-10 to 10, 11-16 to 16, 17-24 to 22.
- **Space.** A 4pt grid: 4, 8, 12, 16, 20, 24, 32.
- **Motion.** One spring-like easing (`cubic-bezier(0.32, 0.72, 0, 1)`), 160ms for state changes and 260ms for entrances, a 0.98 press scale. Everything is removed under `prefers-reduced-motion`.
- **Depth.** One hairline plus soft shadow for cards, a stronger shadow for hero surfaces. Blur is reserved for the tab bar and sheet backdrop.
- **Color carries meaning.** Brand green for primary action and positive movement, ember for spending increases and overdue, amber for "ahead of pace" and due soon. Status is always also written or iconified, never color alone.

## Accounts wallet

The wallet (`/accounts`) leads with one net-worth hero, then a type filter, then the accounts. Cards use generic themed finishes (forest, sage, sand, peach, slate, ink) with the account name as text. On phones the cards stack and only the top band of each shows; from 720px they form a grid. **Open design decision:** whether to add bank-specific card artwork or card photos is deliberately deferred. Generic cards avoid trademark and sensitive-image issues; revisit with legal and product input before adding either.

Reference: Worthful (worthful.app). Borrowed ideas are the stacked card wallet, net worth, per-account figures (remaining, start of month, money in, used), the spending donut and daily calendar, category limits with pace, and the left-to-pay bills summary with status pills. Its artwork, branding and copy are not reused.
