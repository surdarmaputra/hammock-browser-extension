---
version: v1
name: Hammock
description: Quiet workbench design system for Hammock: graphite neutrals, one cobalt accent, dense rows, monospace for anything that is data.
---

## Overview

Hammock is a tool you keep open next to the page you are building. It should
feel like a well-made part of the browser's DevTools: calm, dense, precise, and
fast to scan. It must not look like a generated SaaS template.

Three ideas carry the whole system:

1. **Data is monospace, chrome is sans.** Methods, URLs, status codes, JSON,
   variable names and counters are set in the mono face. Labels, buttons and
   prose use the system sans. That one contrast does most of the visual work.
2. **One accent, used sparingly.** Cobalt marks the primary action of a view,
   focus, the selected item and hits. Everything else is graphite.
3. **Flat and ruled.** Structure comes from 1px rules and tone, not cards,
   shadows or spacing bloat.

## Not allowed

These are the tells of generic AI-generated UI. None of them ship:

- Purple, violet or indigo anywhere; gradients of any kind; glassmorphism,
  blur, glow, noise textures.
- Cards inside cards; large rounded corners (anything above 6px); drop shadows
  on anything that is not a floating layer.
- Emojis in the UI, sparkle/magic/wand icons, illustrations, mascots,
  decorative empty-state art.
- Pill-shaped filled badges for methods or status codes (use coloured mono
  text). Group on/off is the one exception: a small pill, accent for On and a
  surface tone for Off.
- Hero-style headings, marketing copy, exclamation marks, "Let's get started",
  "Oops!", "Awesome".
- Centred layouts with big padding in the side panel.
- Icon-only buttons without a tooltip and accessible name; icons that only
  decorate a text label that already says the same thing.
- Animated entrances, bouncing, scaling on hover, skeleton shimmer.

## Colors

Graphite neutrals and one accent. Status colours are signals only and appear
as text colour, a 2px left rule, or a subtle tint, never as large fills.

```yaml
colors:
  background: "#FFFFFF"      # panel surface
  surface: "#F6F6F5"         # toolbars, list headers, code blocks
  surface-hover: "#EFEFED"
  surface-selected: "#E9EEF9" # selected row (accent at low strength)
  foreground: "#1A1A19"
  muted-foreground: "#62615D"
  subtle-foreground: "#8C8B86" # placeholders, disabled
  border: "#E3E2DF"
  border-strong: "#C9C8C3"   # inputs, 3:1 against background
  accent: "#2B59C3"          # cobalt: primary action, focus ring, selection, hit
  accent-foreground: "#FFFFFF"
  accent-subtle: "#E9EEF9"
  success: "#1F7A3F"         # 2xx
  info: "#62615D"            # 3xx, kept neutral on purpose
  warning: "#9A5B00"         # 4xx
  danger: "#B42318"          # 5xx, failure variants, destructive actions
  danger-subtle: "#FBEAE8"
dark:
  background: "#161615"
  surface: "#1E1E1D"
  surface-hover: "#262625"
  surface-selected: "#1D2A47"
  foreground: "#ECECEA"
  muted-foreground: "#A3A29D"
  subtle-foreground: "#74736E"
  border: "#2C2C2A"
  border-strong: "#46453F"
  accent: "#6C93F0"
  accent-foreground: "#0E1525"
  accent-subtle: "#1D2A47"
  success: "#5FBF7F"
  info: "#A3A29D"
  warning: "#E0A341"
  danger: "#F0796C"
  danger-subtle: "#3A1D1A"
```

Theme follows `prefers-color-scheme`. Tokens are CSS variables in
`src/ui/styles/tokens.css` and mapped into Tailwind v4 with `@theme`.

HTTP methods are coloured mono text, never filled:
GET `success`, POST `accent`, PUT/PATCH `warning`, DELETE `danger`,
others `muted-foreground`.

## Typography

No web fonts. System faces load instantly, match the browser chrome and keep
the bundle small.

```yaml
typography:
  sans: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
  mono: 'ui-monospace, "SF Mono", "Cascadia Mono", "JetBrains Mono", Menlo, Consolas, monospace'
  scale:
    xs:   { size: 11px, lineHeight: 16px }   # meta, counters, column headers
    sm:   { size: 12px, lineHeight: 16px }   # secondary text, mono data in rows
    base: { size: 13px, lineHeight: 20px }   # body, inputs, buttons
    lg:   { size: 15px, lineHeight: 22px }   # view titles, the only "heading" size
  weights: { regular: 400, medium: 500, semibold: 600 }
```

- Only `lg` is used for view titles; there are no larger sizes.
- Section labels: `xs`, medium, `muted-foreground`, sentence case. No
  uppercase tracking.
- Numbers in counters use `font-variant-numeric: tabular-nums`.

## Layout and density

```yaml
spacing: { base: 4px, scale: [0, 2, 4, 6, 8, 12, 16, 20, 24, 32] }
sizes:
  row: 32px          # list rows
  row-compact: 28px  # key-value editor rows
  control: 28px      # inputs, selects, buttons
  toolbar: 40px
```

- The side panel is a vertical stack: header / view / optional footer. In the
  side panel the header is two 40px rows: the master switch, then the group
  selector and its on/off switch. The second row holds environment, test and
  agent access. The dashboard puts those controls in one 40px row. Content
  padding is 12px horizontally; list rows run edge to edge with 12px inner
  padding.
- The dashboard uses two panes separated by a 1px rule: list (320px,
  resizable 260 to 480) and detail.
- Group related fields with a section label and a 1px rule, not with boxes.
- Forms are label-left in the dashboard (label column 120px) and label-above
  in the side panel.

## Elevation and shape

```yaml
radius: { control: 4px, layer: 6px }
shadow:
  layer: "0 4px 16px rgb(0 0 0 / 0.08), 0 0 0 1px var(--border)"   # menus, popovers, dialogs only
```

Nothing else has a shadow. Lists, panels, editors and sections are flat.

## Components

- **Button**: three variants only. `primary` (accent fill, one per view),
  `secondary` (background, `border-strong` 1px), `ghost` (no border, hover
  `surface-hover`). Destructive actions use `secondary` with `danger` text and
  confirm in a dialog. Height 28px, padding 0 10px, `base` text, medium.
- **Icon button**: 28x28, ghost, lucide icon 16px at stroke 1.75, tooltip and
  `aria-label` required.
- **Switch**: 28x16 track, accent when on. Used for every on/off (group,
  endpoint, master). Never a checkbox for on/off.
- **Status pill**: 16px high, `xs` text, fully rounded. Accent fill for On and
  `surface-hover` with muted text for Off. Only the group status uses it.
- **Input / Select / Textarea**: 28px, 1px `border-strong`, radius 4px, focus
  = 2px accent ring offset 0. Mono when the value is data (URL, header, JSON
  path, variable).
- **Segmented control**: for small exclusive choices (response kind, selection
  mode, AND/OR). Not tabs.
- **Tabs**: variant tabs on an endpoint. Underline style (2px accent under the
  active tab), not boxes. Overflow scrolls horizontally; "+" at the end adds a
  variant.
- **Endpoint row**: `[switch] METHOD  /url/pattern ........ variant name  12`.
  Method fixed width (56px, mono, coloured). URL mono, truncates in the middle
  so the tail stays visible. Variant name `muted-foreground`. Hit count mono
  `xs`, tabular, right aligned. Disabled endpoints: whole row
  `subtle-foreground`, switch off.
- **Status code**: mono, coloured by class (SPEC colours above). Failure
  variants show `ERR`, `TIMEOUT` or `ABORT` in `danger`.
- **Key-value editor** (headers, variables, form fields): rows of
  `[checkbox enabled] key | value [remove]`, 28px rows, a trailing empty row
  adds a new entry on type. Secret-looking keys (`token`, `secret`,
  `password`, `authorization`) mask the value until focused.
- **Code editor**: CodeMirror with a theme built from the tokens (no default
  One Dark / GitHub theme), mono `sm`, line numbers in `subtle-foreground`,
  invalid JSON shown as a one-line message under the editor in `danger`, never
  a modal.
- **Empty state**: one sentence in `muted-foreground` and one action. Example:
  "No endpoints in this group. [Add endpoint] [Import]".
- **Notice**: a single line with a 2px left rule in the signal colour. No
  icons in circles, no toasts that stack. Transient confirmations ("Copied")
  appear inline next to the control for 1.5s.

## Motion

- Durations: 120ms for popovers and menus, 0 for everything else.
- **Hit flash**: when a hit arrives, the endpoint row background goes to
  `accent-subtle` and fades back over 600ms. The counter updates without
  animation.
- Respect `prefers-reduced-motion`: the flash becomes a static 2px accent left
  rule for 1s.

## Copy

- Sentence case everywhere. Verbs on buttons: "Add endpoint", "Import",
  "Duplicate variant".
- Use the product's nouns consistently: group, environment, endpoint, variant,
  condition, variable, hit.
- Errors say what happened and what to do, in one line: "Regex is invalid:
  unterminated group. This endpoint is skipped until fixed."

## Review checklist (every UI PR)

- [ ] No item from "Not allowed".
- [ ] Data in mono, chrome in sans.
- [ ] At most one `primary` button in the view.
- [ ] Works in light and dark (screenshots of both in the PR).
- [ ] Keyboard: every action reachable, visible focus ring, Escape closes layers.
- [ ] Side panel at 360px wide has no horizontal scroll.
