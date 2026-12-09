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
`#E9EEF9`; the trunk, post, ropes and hammock bed use `#FFFFFF`.

## Typography

System sans only, no web fonts:

```
system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif
```

The landing site (`site/`) is the one exception: it is light-only and sets
Geist (SIL OFL, self-hosted in `site/fonts/`, no third-party requests) ahead of
the system stack, with a few small CSS motion effects (leaves drifting past,
hover and press micro-interactions) that switch off under
`prefers-reduced-motion`. The extension UI keeps system fonts only.

The lock-up sets "Hammock" at weight 600 with `-0.5px` letter spacing. Promo
tiles use display sizes (32px on the small tile, 88px on the marquee) outside
the UI type scale in `DESIGN.md`; that scale is for in-product UI, not
marketing artwork.

## Mark

`src/mark.svg` is the master artwork (verbatim, owner-approved): a white
hammock with fanned ropes tied between one leaning palm tree and a post on a
cobalt rounded square. The scene is asymmetric on purpose; that breaks the
symmetry that would otherwise read as a face.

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
  hammock, palm or post; do not mirror the scene into two trees (a symmetric
  version reads as a face); do not place the mark on a busy image without a
  solid cobalt field behind it.

## Files

`branding/src/` (editable sources):

| File | Use |
| --- | --- |
| `mark.svg` | Master mark, 96×96 |
| `icon.svg` | Store icon / 128px, 96×96 artwork with 16px transparent padding |
| `icon-small.svg` | Toolbar icon at 16 and 32px, full 96px canvas, no padding |
| `illustration.svg` | Mark scene without the tile, with sun and ground; promo tiles |
| `wordmark.svg` | Mark + "Hammock", graphite text |
| `wordmark-inverse.svg` | Mark + "Hammock", white text |
| `promo-small.html` | Small promo tile, 440×280 |
| `promo-marquee.html` | Marquee promo tile, 1400×560 |
| `brand-preview.html` | Review sheet: icons on light/dark toolbars, both wordmarks |
| `screenshot-frame.html` | 1280×800 frame: cobalt caption band over a UI capture |
| `demo-state.ts` | Demo `HammockState` and hit counters seeded into the extension |

`branding/store/` (rendered, upload to the Chrome Web Store):

| File | Size | Notes |
| --- | --- | --- |
| `icon-128.png` | 128×128 | Same file as `public/icon/128.png`; transparency kept |
| `promo-small-440x280.png` | 440×280 | RGB, no alpha |
| `promo-marquee-1400x560.png` | 1400×560 | RGB, no alpha |
| `screenshot-1-endpoints.png` | 1280×800 | Endpoints grouped per project, with variant chips |
| `screenshot-2-response-editor.png` | 1280×800 | Endpoint variants and the JSON response editor |
| `screenshot-3-conditions.png` | 1280×800 | Variant condition builder (body JSON, operators) |
| `screenshot-4-request-log.png` | 1280×800 | Request log with "Mock this" on a real response |
| `screenshot-5-import.png` | 1280×800 | Import dialog with OpenAPI selected |
| `brand-preview.png` | 760×600 | Review sheet for PRs only, not a store asset |

## Screenshots

The five store screenshots are captured from the built extension, not drawn.
`pnpm brand` builds `.output/chrome-mv3`, loads it with
`--load-extension`, seeds `demo-state.ts` through the service worker, and
drives `chrome-extension://<id>/dashboard.html` with the labels the E2E specs
use. Screenshot 4 starts the fixture server on `http://localhost:4317` and
sends requests to fill the log. Each capture is composed into
`screenshot-frame.html`: a 72px cobalt caption band with the inverse wordmark
on top and the full-bleed UI below, 1280×800 with no alpha channel.

| File | Caption |
| --- | --- |
| `screenshot-1-endpoints.png` | Mock every endpoint of your API, grouped per project |
| `screenshot-2-response-editor.png` | Several responses per endpoint. Switch in one click |
| `screenshot-3-conditions.png` | Pick a response by body, query, headers and more |
| `screenshot-4-request-log.png` | See every request. Turn any of them into a mock |
| `screenshot-5-import.png` | Import OpenAPI, Postman, cURL or HAR, or let your AI agent manage mocks |

`public/icon/{16,32,48,96,128}.png` are the icons WXT bundles into the
extension; 16 and 32 come from `icon-small.svg`, the rest from `icon.svg`.

## Regenerate

```sh
pnpm brand
```

Renders every PNG from the sources with Playwright's bundled Chromium at
`deviceScaleFactor: 1`. Sources are the single source of truth: edit the SVG,
HTML or demo state and re-run, never retouch the outputs by hand. The command
builds the extension first, so the store screenshots always show the current
UI.

Playwright's Chromium must be installed once:

```sh
pnpm exec playwright install chromium
```

CI already installs it before `pnpm verify`.
