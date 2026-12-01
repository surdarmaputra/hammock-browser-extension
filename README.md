# Hammock

A browser extension for mocking REST API responses while you build a frontend.

- Group mocks per project, scoped to the sites they run on.
- Switch environments (and their `baseUrl`) in one place.
- Give each endpoint several response variants and switch between them, or
  pick one automatically with conditions on the request body, query, headers
  and more.
- Turn single endpoints off as the real API becomes ready.
- See every hit: counters, a toolbar badge and logs in the page console.
- Create mocks from OpenAPI, Postman, cURL or HAR.

Everything stays in your browser. No account, no server.

Status: in development. See `docs/SPEC.md` for the full spec and
`DESIGN.md` for the UI system.

## Install locally

Requires Node 22 and pnpm (`corepack enable`).

```sh
pnpm install
pnpm build            # writes the unpacked extension to .output/chrome-mv3
```

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and pick the `.output/chrome-mv3` folder.
4. Pin Hammock in the toolbar. Click it for the popup; open the side panel
   from the popup or the browser's side panel menu.

To update: `git pull && pnpm install && pnpm build`, then click the reload
icon on the Hammock card in `chrome://extensions` and reload the tabs you are
testing. Your mocks are kept across reloads.

To try it without your own app, run `pnpm fixture` and open
`http://localhost:4317`. Hammock works on `localhost` and `127.0.0.1` (any
port) without asking; other sites ask for permission when you add them to a
group.

## Limits

Hammock intercepts the page's `fetch` and `XMLHttpRequest`. It does not see
requests made by service workers, page navigations, images, scripts,
`sendBeacon`, WebSocket or EventSource, and cookie conditions cannot read
`HttpOnly` cookies.
