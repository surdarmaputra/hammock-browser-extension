# Hammock brand

**Name:** Hammock
**Tagline:** Mock REST APIs right in your browser
**Positioning:** Hammock is a quiet workbench for mocking REST API responses
while you build a frontend. It sits in the browser next to the page you are
working on: define endpoints and variants, import an OpenAPI, Postman, cURL or
HAR contract, and let an AI agent manage the mocks over MCP. One cobalt accent,
graphite neutrals, no decoration beyond the work itself.

## Colours

Tokens are copied from `DESIGN.md`; do not invent new values.

| Role | Light | Dark |
| --- | --- | --- |
| Accent (cobalt) | `#2B59C3` | `#6C93F0` |
| Accent foreground | `#FFFFFF` | `#0E1525` |
| Accent subtle | `#E9EEF9` | `#1D2A47` |
| Foreground | `#1A1A19` | `#ECECEA` |
| Muted foreground | `#62615D` | `#A3A29D` |
| Background | `#FFFFFF` | `#161615` |
| Surface | `#F6F6F5` | `#1E1E1D` |
| Border | `#E3E2DF` | `#2C2C2A` |

The mark is white line art on the cobalt accent. The palm fronds use
`#E9EEF9`; the trunks, ropes, spreader bars and hammock bed use `#FFFFFF`.

## Typography

System sans only, no web fonts:

```
system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif
```

The lock-up sets "Hammock" at weight 600 with `-0.5px` letter spacing. Promo
tiles use display sizes (32px on the small tile, 88px on the marquee) outside
the UI type scale in `DESIGN.md`; that scale is for in-product UI, not
marketing artwork.

## Mark

`src/mark.svg` is the master artwork (verbatim, owner-approved): a white
hammock with fanned ropes slung between two leaning palm trees on a cobalt
rounded square.

- **Clear space:** at least ¼ of the mark width on every side (24px at the
  96px master).
- **Minimum size:** 16px. Below that, the hammock bed stops reading; use the
  wordmark instead when space allows.
- **Light and dark backgrounds:** the cobalt tile carries the contrast, so the
  mark works unchanged on white, graphite and cobalt surfaces.
- **Store icon:** `src/icon.svg` adds 16px of transparent padding per side
  (96px artwork in a 128px canvas), per the Chrome Web Store rule. Never crop
  that padding from the store icon.
- **Wordmark:** `src/wordmark.svg` for light backgrounds;
  `src/wordmark-inverse.svg` (white text) for dark and cobalt backgrounds.
- **Don'ts:** do not recolour, invert, rotate or stretch the mark; do not add
  shadows, gradients, outlines or effects; do not redraw or replace the
  hammock, palms or fronds; do not place the mark on a busy image without a
  solid cobalt field behind it.

## Files

`branding/src/` (editable sources):

| File | Use |
| --- | --- |
| `mark.svg` | Master mark, 96×96 |
| `icon.svg` | Store icon / 128px, 96×96 artwork with 16px transparent padding |
| `icon-small.svg` | Toolbar icon at 16 and 32px, full 96px canvas, no padding |
| `illustration.svg` | Mark scene without the tile, sun and ground; promo tiles |
| `wordmark.svg` | Mark + "Hammock", graphite text |
| `wordmark-inverse.svg` | Mark + "Hammock", white text |
| `promo-small.html` | Small promo tile, 440×280 |
| `promo-marquee.html` | Marquee promo tile, 1400×560 |
| `brand-preview.html` | Review sheet: icons on light/dark toolbars, both wordmarks |

`branding/store/` (rendered, upload to the Chrome Web Store):

| File | Size | Notes |
| --- | --- | --- |
| `icon-128.png` | 128×128 | Same file as `public/icon/128.png`; transparency kept |
| `promo-small-440x280.png` | 440×280 | RGB, no alpha |
| `promo-marquee-1400x560.png` | 1400×560 | RGB, no alpha |
| `brand-preview.png` | 760×600 | Review sheet for PRs only, not a store asset |

`public/icon/{16,32,48,96,128}.png` are the icons WXT bundles into the
extension; 16 and 32 come from `icon-small.svg`, the rest from `icon.svg`.

## Regenerate

```sh
pnpm brand
```

Renders every PNG from the sources with Playwright's bundled Chromium at
`deviceScaleFactor: 1`. Sources are the single source of truth: edit the SVG
or HTML and re-run, never retouch the outputs by hand.

Playwright's Chromium must be installed once:

```sh
pnpm exec playwright install chromium
```

CI already installs it before `pnpm verify`.
