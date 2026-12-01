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

Requires Chrome or Edge 114+ (for the side panel), Node 22 and pnpm
(`corepack enable`).

```sh
pnpm install
pnpm build            # writes the unpacked extension to .output/chrome-mv3
```

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and pick the `.output/chrome-mv3` folder.
4. Pin Hammock in the toolbar. Click it to open the side panel.

The extension runs from that folder, so keep the checkout where it is.
`pnpm build` replaces the files in place; Chrome picks them up on reload.

## Update or reinstall

### Update

For ordinary code changes, rebuild and reload:

```sh
git pull
pnpm install
pnpm build
```

Then click the reload icon on the Hammock card in `chrome://extensions` and
reload the tabs you are testing. Your mocks are kept across reloads.

### Reinstall from a local build

Reloading is enough for most changes. Reinstall when the card is broken, a
change does not take effect after a reload (a new permission or a removed
entrypoint such as the old popup), or you are starting from a fresh checkout.

**Removing the extension deletes its stored mocks.** Save them first: open the
group menu (the group name with the chevron), choose **Export group**, and
repeat for every group. Each group downloads as `hammock-<group>.json`.

1. Open `chrome://extensions` (`edge://extensions` on Edge) and turn on
   **Developer mode**.
2. On the Hammock card, click **Remove**.
3. Update and build the checkout:
   ```sh
   git pull
   pnpm install
   pnpm build
   ```
4. Click **Load unpacked** and pick `.output/chrome-mv3`.
5. Pin Hammock in the toolbar. Click the icon to open the side panel.
6. Restore your mocks: group menu → **Import** → choose an exported file →
   **Import**. Each file becomes a new group; repeat for every export.

### If it will not load

- **"Manifest file is missing or unreadable" when loading.** You picked the
  repo root or a stale output folder. Run `pnpm build`, then pick
  `.output/chrome-mv3`.
- **The toolbar icon still opens the old popup.** The old build is still
  loaded. Remove the card and load the new build (above).
- **Clicking the icon does nothing.** Pin Hammock from the puzzle menu and
  reload the card. The side panel needs Chrome or Edge 114+.
- **Requests are not mocked.** Reload the tab under test after reloading the
  extension; content scripts only reach reloaded tabs.

To try it without your own app, run `pnpm fixture` and open
`http://localhost:4317`. Hammock works on `localhost` and `127.0.0.1` (any
port) without asking; other sites ask for permission when you add them to a
group.

## Limits

Hammock intercepts the page's `fetch` and `XMLHttpRequest`. It does not see
requests made by service workers, page navigations, images, scripts,
`sendBeacon`, WebSocket or EventSource, and cookie conditions cannot read
`HttpOnly` cookies.
