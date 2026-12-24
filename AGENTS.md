# Hammock: agent guide

Browser extension (Chrome/Edge, Manifest V3) that mocks REST API responses.

- Product and technical contracts: `docs/SPEC.md`. Cite sections by number.
  When your change deviates from it, update it in the same PR.
- Visual rules: `DESIGN.md`. Every UI PR follows its review checklist.
- `site/` is the static landing page, user guide, privacy page and download
  page published at <https://usehammock.netlify.app> (`netlify.toml`).
  `site/privacy.html` mirrors `PRIVACY.md`: change both together. The user
  guide source is `docs/USER_GUIDE.md`; `pnpm build:guide` generates
  `site/guide/index.html` (committed, and `pnpm build:site` regenerates it).
  Netlify runs `pnpm build:site`, which publishes the extension zip and
  `hammock-mcp.mjs` with SHA-256 checksums under `/download/`. The page text
  is `scripts/download.template.html`; bump `package.json` `version` to
  release.
  The feature screenshots and the usage video on the landing page are
  generated from the built extension: when the UI changes, run
  `pnpm guides` and `pnpm video` and commit `branding/guides/`.
  `site/robots.txt` and `site/sitemap.xml` list the public pages: add a new
  page to the sitemap. Check phones (320 to 640 px wide) for horizontal scroll
  when you change the site CSS.

## Toolchain

`mise.toml` pins Node 22 and pnpm 10. In the repo root run `mise install`
once; `pnpm` then resolves through the mise shim with Node 22. If `pnpm` is
missing or a script picks another Node, prefix the command with
`mise exec --` (for example `mise exec -- pnpm verify`). CI uses Node 22 and
the `packageManager` field.

## Commands

| Command | What it does |
|---|---|
| `pnpm install` | install |
| `pnpm dev` | WXT dev build with hot reload in a fresh Chromium profile |
| `pnpm build` | production build: extension to `.output/chrome-mv3` and `hammock-mcp` to `.output/mcp/` |
| `pnpm build:mcp` | bundle `hammock-mcp` only |
| `pnpm mcp` | run the built MCP server (`127.0.0.1:17345`) |
| `pnpm lint` | ESLint + Prettier check |
| `pnpm typecheck` | `tsc --noEmit` for the extension and `mcp/` |
| `pnpm test` | Vitest unit tests |
| `pnpm e2e` | builds, then Playwright E2E against `.output/chrome-mv3` |
| `pnpm verify` | lint + typecheck + test + guide + build + e2e, the full CI gate |
| `pnpm zip` | zipped build in `.output/` |
| `pnpm build:guide` | regenerates `site/guide/index.html` from `docs/USER_GUIDE.md` |
| `pnpm build:site` | guide + zip + MCP bundle + checksums + brand assets into `site/` (what Netlify runs) |
| `pnpm guides [name]` | builds, then redraws the annotated feature screenshots in `branding/guides/` (`scripts/render-guides.ts`) |
| `pnpm video` | builds, then re-records `branding/guides/usage.mp4` and its poster (`scripts/render-video.ts`, needs `ffmpeg`) |
| `pnpm fixture` | runs the E2E fixture server (`e2e/server.ts`) on `http://localhost:4317` for manual testing |

Cheap checks while working: `pnpm typecheck` and `pnpm test -- <path>`.

## Definition of done

`pnpm verify` is green locally (all steps, no skipped tests), then push once
and open the PR. CI runs the same command.

`pnpm verify` takes several minutes. Your run ends when your turn ends, and
anything still running in the background is killed with it: no result
arrives later. If your tool moves `pnpm verify` (or `gh pr checks --watch`)
to the background, block on it (your tool's wait) until it finishes. Never
end a turn with "waiting for verify": that leaves the issue stalled with
nothing pushed.

Before opening the PR, rebase on the latest `origin/main` (another builder may
have merged since you branched) and re-run `pnpm verify` if the rebase pulled
anything in. Never force-push `main`, never merge your own PR: the lead
reviews and merges.

Manual smoke for runtime or UI changes: `pnpm build`, then reload the
unpacked extension (README "Install locally") and exercise the change on
`pnpm fixture` (`http://localhost:4317`).

## Layout

```
src/
  core/        pure TypeScript domain: model, matching, conditions, templating, importers.
               No chrome.*, no DOM, no React. Fully unit tested.
  storage/     chrome.storage adapters (state-repo, hits-repo)
  runtime/     interceptor (MAIN world) and bridge (ISOLATED world) code, messages.ts
  ui/          React: components/ (primitives), features/<area>/, app/ (shells, store, router), styles/
  entrypoints/ WXT entrypoints only; thin, they import from the folders above
e2e/           Playwright tests, fixtures and the fixture server
mcp/           hammock-mcp: MCP server and extension WebSocket bridge (Node 22)
docs/          SPEC.md, USER_GUIDE.md
```

## Conventions

- TypeScript strict. No `any`; parse unknown data with the zod schemas in
  `src/core/model.ts`.
- `src/core` must not import from `storage`, `runtime` or `ui`.
- Code that runs in the page (`src/runtime/interceptor`) must be CSP-safe:
  no `eval`, no `new Function`, no dynamic `import()` of remote code.
- UI reads and writes state only through `src/storage/state-repo.ts`.
- No new runtime dependency without a line in the PR description saying why.
- Tests: behaviour, boundaries and errors. No snapshot tests, no tests of
  wiring or default values.

## Pull requests

Conventional Commits title, `<type>(<scope>): <summary>`, 72 characters max.
Scopes: `core`, `runtime`, `ui`, `popup`, `import`, `log`, `storage`, `e2e`,
`ci`, `release`. First line of the body: `Closes <ISSUE-KEY>`. UI PRs include
light and dark screenshots.
