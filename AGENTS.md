# Hammock: agent guide

Browser extension (Chrome/Edge, Manifest V3) that mocks REST API responses.

- Product and technical contracts: `docs/SPEC.md`. Cite sections by number.
  When your change deviates from it, update it in the same PR.
- Visual rules: `DESIGN.md`. Every UI PR follows its review checklist.

## Commands

| Command | What it does |
|---|---|
| `pnpm install` | install |
| `pnpm dev` | WXT dev build with hot reload in a fresh Chromium profile |
| `pnpm build` | production build to `.output/chrome-mv3` |
| `pnpm lint` | ESLint + Prettier check |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm test` | Vitest unit tests |
| `pnpm e2e` | builds, then Playwright E2E against `.output/chrome-mv3` |
| `pnpm verify` | lint + typecheck + test + build + e2e, the full CI gate |
| `pnpm zip` | store package in `.output/` |

Cheap checks while working: `pnpm typecheck` and `pnpm test -- <path>`.

## Definition of done

`pnpm verify` is green locally (all steps, no skipped tests), then push once
and open the PR. CI runs the same command.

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
docs/          SPEC.md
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
