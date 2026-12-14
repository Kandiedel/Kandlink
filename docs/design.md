# Design

This document is the design reference for kandlink. It records the chosen design concept, the
logo usage rules and the rules that the design tokens in `packages/ui` (step 6) must implement.
Components use tokens only, never ad-hoc values.

## Decision

- **Concept:** C, "Junction" (German working title: _Knotenpunkt_).
- **Decided:** 2026-12-11, after two rounds of concept exploration.
- **Rejected:** concept A, "Path" (address-bar navigation, sharp corners) and concept B,
  "Anatomy" (URL parts as a layout grid).
- **Navigation:** the "ticket stub" strip on desktop, the bottom tab bar on small screens (see
  [Navigation](#navigation)).

## Core idea

The logo is three separate shapes that meet in a single point. That point is what a link does:
separate places joined at one spot. The concept takes three things from it:

1. **Converging lines.** Several long lines run into one point and continue as one short line.
   This is the picture for "long URL in, short link out". It appears in the landing page hero,
   in the "how it works" section and in empty states.
2. **Shape.** Surfaces have rounded outer corners with one small "tail" corner, and large
   surfaces have exactly one sharp diagonal cut, like the cut-off stem of the logo.
3. **The ticket.** A single link is shown as a ticket: a light surface on dark (or dark on light)
   with a perforated tear line. The ticket is used for the selected link, the link detail page,
   the redirect error pages and the active item of the desktop navigation.

The overall tone is calm and precise. Typography and spacing carry the design. Colour is used
sparingly: a warm neutral base and exactly one accent.

## Logo

The logo source is in `assets/brand/`. It is a geometric, monochrome "K" built from three solid
shapes (a tall stem with a diagonally cut bottom, an upper-right wedge and a lower-right wedge)
that meet in one point. Outer corners are softly rounded with varying radii. Inner edges are
sharp and straight.

### Vector version

The approved vector master is `assets/brand/kandlink-mark.svg`: three paths with true circular
arcs, a `viewBox` of 463 × 519.03 and `fill="currentColor"`. It was redrawn from the traced
original (`kandlink-logo-dark.svg` and `kandlink-logo-light.svg`, kept for reference) and differs
from it by about 0.5 % of the area. The two wedges are exact mirror images. The stem dips about
one unit below the wedge baseline, as in the original (an optical overshoot of its pointed foot).

All other logo assets (React component, favicons, app icons, social images) are generated from
this file, so the logo can be replaced in one place.

### Generated assets

`pnpm brand:assets` writes the files below into `assets/brand/public/`; their public URL paths
are defined once in `@kandlink/site-config` (`brandAssetPaths`). Every app serves them from its
root. Re-run the command after a change to the mark or the colours and commit the output.

| File                          | Content                                                                   |
| ----------------------------- | ------------------------------------------------------------------------- |
| `favicon.svg`                 | The bare mark; near-black, or near-white via `prefers-color-scheme: dark` |
| `favicon.ico`                 | 16, 32 and 48 px tiles for browsers without SVG favicons                  |
| `apple-touch-icon.png`        | 180 px, full bleed and opaque (iOS rounds the corners itself)             |
| `icons/icon-192.png`, `-512`  | App icons with the tail radius and transparent corners                    |
| `icons/icon-maskable-512.png` | Full bleed; the mark stays inside the central safe zone                   |
| `og/default.png`              | 1200 × 630 social image: converging lines, accent point, mark             |

- **Tiles** use the dark theme: background `#121214`, mark `#EEEDEA` (the dark theme's text
  colour). The mark takes 60 % of the tile height (44 % on the maskable icon).
- **Favicon exception:** in the 16 to 48 px tiles the mark takes 68 % of the height, slightly
  less clear space than the usage rules ask for, so it stays legible in browser tabs.

### Usage rules

- **Colour:** monochrome only. Use the theme text colour: near-white on dark backgrounds,
  near-black on light backgrounds. The logo component uses `currentColor`.
- **Never** apply the accent colour, gradients, shadows, outlines, patterns or transparency
  effects to the logo. Never stretch, rotate, skew, crop or redraw it in another style.
- **Minimum size:** 16 px high on screen for the mark alone. 20 px high for the mark in the
  wordmark lockup.
- **Clear space:** at least 25 % of the mark height on every side. No text, line or edge may
  enter this area. The converging-line motif and the header line may start outside it.
- **Backgrounds:** only on plain theme backgrounds or the ticket surface. Never on photos or
  busy patterns.
- **Favicon:** `favicon.svg` switches between light and dark via `prefers-color-scheme`.

### Wordmark lockup

- The mark followed by the word "kandlink" in lowercase, set in Host Grotesk SemiBold (600) with
  a letter spacing of −0.02 em.
- The wordmark cap height is about 45 % of the mark height. The gap between mark and wordmark is
  about 40 % of the mark height. Both are vertically centred.
- The wordmark and the mark always share one colour.
- Sizes are fixed steps (mark height): `sm` 20 px, `md` 24 px, `lg` 32 px, `xl` 56 px. Fixed
  steps need no inline styles, which the Content Security Policy blocks.
- The parent brand appears only as the text "a kandiedel product" in the site footer.

## Typography

| Role                                       | Family        | Weights            |
| ------------------------------------------ | ------------- | ------------------ |
| Text, headings, controls                   | Host Grotesk  | 400, 500, 600, 700 |
| Short codes, URLs, numbers, keyboard hints | IBM Plex Mono | 400, 500           |

- Both families are licensed under the SIL Open Font License. They are self-hosted as subset
  WOFF2 files with `font-display: swap` (step 6). No requests to third-party font services.
- All numbers in statistics, tables and counters use tabular figures
  (`font-variant-numeric: tabular-nums`).
- Headings use a tight letter spacing (−0.02 em to −0.04 em, tighter as size increases).
- Form inputs use at least 16 px, so mobile browsers do not zoom on focus.

### Type scale

Sizes are fluid between a 360 px and a 1440 px viewport (`clamp()`), defined as tokens in step 6.

| Token     | Mobile | Desktop | Use                              |
| --------- | ------ | ------- | -------------------------------- |
| `display` | 38 px  | 76 px   | Landing page hero                |
| `h1`      | 30 px  | 52 px   | Page titles on marketing pages   |
| `h2`      | 24 px  | 44 px   | Section titles                   |
| `h3`      | 20 px  | 26 px   | App page titles, card titles     |
| `body-lg` | 18 px  | 20 px   | Lead paragraphs                  |
| `body`    | 16 px  | 16 px   | Default text                     |
| `small`   | 13 px  | 14 px   | Helper text, captions            |
| `code-lg` | 21 px  | 30 px   | Short codes in lists and tickets |

## Colour

By default the theme follows the device setting (`prefers-color-scheme`); users can force dark
or light. Dark is the fallback for browsers that report no setting. Every text colour meets
WCAG 2.2 AA (4.5:1) on every background it is used on. The ratios below are against `bg`, `surface` and `surface-2`.

### Dark theme

| Token            | Value     | Use                                  | Contrast           |
| ---------------- | --------- | ------------------------------------ | ------------------ |
| `bg`             | `#121214` | Page background                      |                    |
| `surface`        | `#1A1A1E` | Tiles, tables, inputs                |                    |
| `surface-2`      | `#222227` | Selected rows, menus, hero input     |                    |
| `line`           | `#26262B` | Dividers                             | decorative         |
| `line-strong`    | `#3A3A40` | Outlines of secondary buttons, tears | decorative         |
| `control-border` | `#706F77` | Input and checkbox borders           | 3.8 / 3.5 / 3.2    |
| `text`           | `#EEEDEA` | Primary text                         | 16.0 / 14.8 / 13.5 |
| `text-2`         | `#C6C5C1` | Secondary text                       | 10.8 / 10.0 / 9.2  |
| `muted`          | `#94939A` | Labels, metadata                     | 6.1 / 5.7 / 5.2    |
| `accent`         | `#7C9CFF` | Primary actions, selection, links    | 7.2 / 6.7 / 6.1    |
| `on-accent`      | `#121214` | Text on accent                       | 7.2                |
| `error`          | `#FF8A80` | Errors, destructive actions          | 8.2 / 7.6 / 6.9    |
| `ticket`         | `#EEEDEA` | Ticket surface                       |                    |
| `ticket-text`    | `#151417` | Text on the ticket                   | 15.7               |
| `ticket-muted`   | `#67666D` | Metadata on the ticket               | 4.9                |

### Light theme

| Token            | Value     | Use                                  | Contrast           |
| ---------------- | --------- | ------------------------------------ | ------------------ |
| `bg`             | `#F5F3EE` | Page background                      |                    |
| `surface`        | `#FFFFFF` | Tiles, tables, inputs                |                    |
| `surface-2`      | `#ECEAE4` | Selected rows, menus                 |                    |
| `line`           | `#DAD8D1` | Dividers                             | decorative         |
| `line-strong`    | `#C9C7C0` | Outlines of secondary buttons, tears | decorative         |
| `control-border` | `#807E85` | Input and checkbox borders           | 3.6 / 4.0 / 3.3    |
| `text`           | `#151417` | Primary text                         | 16.5 / 18.4 / 15.3 |
| `text-2`         | `#3B3A3F` | Secondary text                       | 10.2 / 11.3 / 9.4  |
| `muted`          | `#67666D` | Labels, metadata                     | 5.1 / 5.7 / 4.7    |
| `accent`         | `#2F55D4` | Primary actions, selection, links    | 5.6 / 6.2 / 5.2    |
| `on-accent`      | `#FFFFFF` | Text on accent                       | 6.2                |
| `error`          | `#B3261E` | Errors, destructive actions          | 5.9 / 6.5 / 5.4    |
| `ticket`         | `#151417` | Ticket surface                       |                    |
| `ticket-text`    | `#F5F3EE` | Text on the ticket                   | 16.5               |
| `ticket-muted`   | `#B4B3B9` | Metadata on the ticket               | 8.8                |

### Colour rules

- **One accent.** Cobalt stands for "link / action": the primary button, the selected item,
  text links, focus rings, chart bars. It never appears in the logo.
- **Error** is the only other colour. It is used for validation messages, the destructive
  button and the "blocked" status. Status is never shown by colour alone: it always has a text
  label.
- On the ticket surface, destructive actions use the light-theme `error` value in dark mode and
  the dark-theme value in light mode, so they keep their contrast. Focus rings on the ticket use
  `ticket-text`.
- `line` and `line-strong` are decorative. Anything that identifies a control (input borders,
  checkboxes, toggles) uses `control-border` or a filled shape with at least 3:1.

## Shape

| Token           | Value                     | Use                                             |
| --------------- | ------------------------- | ----------------------------------------------- |
| `radius-tail`   | 14 px 14 px 14 px 3 px    | Tiles, tables, menus, toasts                    |
| `radius-ctrl`   | 12 px 12 px 12 px 3 px    | Buttons, inputs, segmented controls             |
| `radius-badge`  | 8 px 8 px 8 px 2 px       | Status badges                                   |
| `radius-key`    | 6 px 6 px 6 px 2 px       | Keyboard hints                                  |
| `radius-ticket` | 18 px 0 18 px 18 px       | Surfaces with a diagonal cut (tickets, dialogs) |
| `cut-lg`        | 20 px diagonal, top right | Tickets, dialogs, hero input, code blocks       |
| `cut-sm`        | 12 px diagonal, top right | Small tickets                                   |
| `tear`          | 2 px dashed `line-strong` | Perforation inside tickets and the nav strip    |

- The small "tail" corner is always bottom left. The diagonal cut is always top right.
- A surface has at most one diagonal cut. Surfaces with a cut use a radius of 0 on the cut corner.
- No drop shadows on resting surfaces. Overlays (menus, dialogs, the toast) use one soft shadow
  to separate them from the page.

## Layout and spacing

- **Mobile first.** Every screen is designed for 360 px first and works from 320 px to 1920 px
  and beyond, in portrait and landscape, without horizontal scrolling.
- **Spacing scale:** 4 px base (4, 8, 12, 16, 20, 24, 28, 32, 40, 48, 64, 88), fluid where it
  separates page sections.
- **Container:** content max width 1280 px with 48 px side padding on desktop, 16 px on mobile.
- **Grid:** 12 columns on desktop for marketing pages. The app uses a flexible two-column layout
  (list plus selected-link ticket) from 1280 px.
- **Breakpoint tokens** (defined once in `packages/ui`): `sm` 480 px, `md` 768 px, `lg` 1024 px,
  `xl` 1280 px, `2xl` 1440 px. Components use container queries where they appear in different
  contexts.
- **Writing queries:** media and container queries use the range syntax in rem, mobile first:
  `(width >= 48rem)` for "from `md` up", `(width < 48rem)` only where a style must stop at a
  breakpoint. rem follows the browser's font size, so layouts adapt to enlarged text. The
  values are written literally in CSS; a test in `packages/ui` fails on any other width
  condition in the repository. TypeScript uses `minWidthQuery()` from `@kandlink/ui`.
- Safe-area insets (`env(safe-area-inset-*)`) are respected for fixed bars.

## Navigation

### Web app

- **From `lg` (1024 px): ticket stub strip.** A single strip at the top with a diagonal cut,
  divided by tear lines: logo, sections (Links, Statistics, API keys, Settings), search, account.
  The active section is the torn-out piece in the ticket colours. The search field accepts a
  search term or a URL to shorten.
- **Below `lg`: bottom tab bar** with four sections (Links, Statistics, Keys, Account). The top
  bar holds the page title, a search button and the "new link" button.
- Both bars are in the page; CSS shows the one that fits (`TicketNav`, `TabBar` in
  `packages/ui`). The breakpoint may be revisited once the real components exist.

### Product website

- No classic top navigation. The header is the logo and wordmark, followed by a thin line that
  ends in a point, and a single "Sign in" button.
- Docs, privacy, imprint, API, language and theme switch live in the footer and in content
  links.

## Components and states

Base components are built in step 6. Each one defines these states, in both themes:

- **Buttons:** primary (accent), secondary (outline), destructive (outline in the error
  colour). States: default, hover, keyboard focus, active, disabled, busy. A busy button stays
  focusable, ignores activation and announces a busy label.
- **Inputs and fields:** label above, helper or error text below, linked via
  `aria-describedby`. States: default, focus, invalid, disabled. Correct `type`, `inputmode` and
  `autocomplete` on every field.
- **Select field:** native `<select>` in the look of the text fields (same focus state), with a
  chevron in the text colour. Where the browser supports customizable selects
  (`appearance: base-select`), the option list looks like the menu panel; elsewhere it stays
  native. Filters that use it apply on change; a submit button appears only without
  JavaScript.
- **Alias input** with a fixed `kandl.ink/` prefix (taken from the config) and an availability
  hint.
- **Status badges:** active, expired, disabled, blocked, alias. Always text plus shape: filled
  dot (active), ring (expired), dash (disabled), diamond (blocked), slash (alias).
- **Link ledger:** dense table on desktop with a sparkline per row. On small screens each row
  becomes a stacked entry with code and clicks first.
- **Ticket:** selected link (desktop side panel and inline on mobile), link detail header with
  QR code stub.
- **Tabs / segmented control** for time ranges (24 h, 7 days, 30 days, all time).
- **Menu** for row actions, with keyboard hints. Built on the Popover API as a disclosure with
  buttons and links (not an ARIA `menu`), so it opens and every item is reachable with Tab
  even without JavaScript. Arrow keys, Home and End are an addition.
- **Dialog** (desktop) and **bottom sheet** (mobile) for creating and editing links.
  Destructive confirmation asks the user to type the code.
  Built on the native `<dialog>` element. Opening needs JavaScript, so every flow in a dialog
  also exists as a page of its own.
- **Toast** for short confirmations such as "copied". Announced via `role="status"`. One at a
  time, a new one replaces the current one; it sits above the tab bar on phones.
- **Empty state** with the converging-line motif and one clear next action.
- **Charts:** custom SVG bar charts and sparklines in the accent colour, scaled to their
  container, each with a "show as table" alternative.

## Motion

- Only functional state changes: hover, focus, pressed, "copied" feedback, opening dialogs and
  menus. Durations at most 150 ms, no bounce.
- Everything is disabled under `prefers-reduced-motion: reduce`.
- No scroll-triggered effects, parallax, animated counters or decorative motion.

## Accessibility

- WCAG 2.2 AA in both themes.
- Visible focus ring on every interactive element: 2 px `accent`, 2 px offset.
- Touch targets at least 44 × 44 px, with enough spacing between them. Nothing depends on hover
  alone.
- Semantic HTML, real buttons and links, labelled form controls, focus management for dialogs.
- Forms work without JavaScript (progressive enhancement).
- Charts always have a text or table alternative.

## Keyboard shortcuts

| Key     | Action                          |
| ------- | ------------------------------- |
| `/`     | Focus search (or shorten a URL) |
| `n`     | New link                        |
| `c`     | Copy the selected link          |
| `j` `k` | Next / previous row             |
| `e`     | Edit the selected link          |
| `Esc`   | Close dialog or menu, go back   |
| `?`     | Show all shortcuts              |

Shortcuts are ignored while focus is in a text field. The dashboard search (`SearchField`) looks
and behaves like the search in the nav strip: magnifier, placeholder, redrawn clear button and the
`/` key at the end, which hides while the field is focused.

## Not allowed

- A classic top navigation (logo left, links in the middle, call to action right).
- Purple-blue gradients, glassmorphism, glows, blurred blobs.
- Fade-in on scroll, floating elements, parallax, animated counters, confetti.
- Generic hero lines, three feature cards with icons, fake testimonials, logo walls.
- Emoji as icons, heavy shadows, stock illustrations.
- More than one accent colour, or the accent on the logo.
