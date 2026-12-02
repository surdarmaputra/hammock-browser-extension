# Chrome Web Store listing

Paste-ready copy for the Chrome Web Store listing and privacy tab. Each field
names its store limit. Every claim below is checked against the code and
`docs/SPEC.md`; the sources are listed in the PR body.

## Name

Limit: 45 characters. Must match `manifest.name` in `wxt.config.ts`.

```
Hammock
```

## Summary

Limit: 132 characters. Must match `manifest.description` in `wxt.config.ts`
(51 characters).

```
Mock REST API responses while you build a frontend.
```

## Detailed description

Limit: 16,000 characters. The store renders plain text only, so this field
uses no Markdown. The copy below is under 2,500 characters.

```
Mock REST API responses in your browser while you build a frontend.

Hammock intercepts your page's fetch and XMLHttpRequest calls and answers the ones you have mocked, so you can build and test UI states without a backend, without changing your code and without a proxy.

FEATURES

- Groups per site: keep each project's mocks separate and scope them to the sites they run on.
- Environments and variables: switch a group's baseUrl in one place, with global, group and environment variables plus references to the incoming request.
- Variants with conditions: give an endpoint several responses and pick one automatically with nested AND/OR rules on method, path, query, headers, cookies, request body or hit count.
- Delays and failures: add fixed or ranged latency, or simulate a network error, timeout or abort.
- Hits: per-endpoint counters, per-tab counts, a toolbar badge and a hit flash in the UI.
- Request log with "Mock this": see the current tab's requests and turn any one into an endpoint in a click.
- Test a request: preview which group, endpoint and variant a request would hit, with the condition trace and the rendered response.
- Import: OpenAPI 3.x / Swagger 2.0 (YAML or JSON), Postman collections and environments, cURL, HAR and Hammock's own JSON. Export a group to Hammock JSON.
- Optional local agent access: a bundled MCP server lets AI agents read and edit your mocks over 127.0.0.1. It is off by default.

GETTING STARTED

1. Click the Hammock icon in the toolbar to open the side panel.
2. Create a group and add the site you develop on. Sites other than localhost and 127.0.0.1 ask for permission the first time you add them.
3. Add an endpoint (method, URL and a response), or import an existing API definition.
4. Reload the tab you are testing. Matching requests are answered by Hammock; every other request passes through to the real API.

LIMITS

Hammock intercepts the page's fetch and XMLHttpRequest. It does not see requests made by service workers, page navigations, images, scripts, sendBeacon, WebSocket or EventSource, and cookie conditions cannot read HttpOnly cookies.

PRIVACY

Everything stays in your browser. No account, no backend, no analytics. Read the privacy policy at https://github.com/surdarmaputra/hammock-browser-extension/blob/main/PRIVACY.md
```

## Category and language

- Category: Developer Tools
- Language: English

## Single purpose

Limit: 1,000 characters.

```
Hammock mocks REST API responses for web development. It intercepts a page's fetch and XMLHttpRequest calls on sites the user has added, matches them against endpoints the user defines, and returns the configured response or passes the request through to the real API. Users can group mocks by project, switch environments and variables, add response variants with conditions, delays and failures, follow hit counts and a request log, import API definitions, and optionally let a local AI agent manage mocks through a bundled MCP server. Hammock does not modify page content or collect browsing history.
```

## Permission justifications

One entry per permission in `manifest` in `wxt.config.ts`. Paste each block
into the matching field of the privacy tab.

### `storage`

```
Hammock stores the user's mock groups, endpoints, variants, environments, variables and settings in chrome.storage.local, and per-tab hit counts, the request log and agent connection status in chrome.storage.session. Storage is how the side panel, dashboard, service worker and content scripts share that state.
```

### `unlimitedStorage`

```
Hammock keeps mock response bodies, including imported and base64-encoded binary bodies, in chrome.storage.local. This permission raises the extension's local storage quota so large mocks fit. It grants no access to files or data outside the extension's own storage.
```

This permission has no API call in the code: it is a quota grant for
`chrome.storage.local`, not a `chrome.*` method.

### `scripting`

```
The background service worker calls chrome.scripting.registerContentScripts to register the request interceptor (MAIN world) and bridge (ISOLATED world) only on sites the user added to an enabled group and granted permission for. Scripts run at document_start in all frames and are unregistered when those sites or groups are removed or disabled.
```

### `sidePanel`

```
The side panel is Hammock's primary interface. The manifest declares sidepanel.html, and the service worker calls chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }) so clicking the toolbar icon opens it.
```

### `activeTab`

**Do not paste a justification: this permission is unused.** `activeTab` is
declared in `wxt.config.ts`, but no code calls an activeTab-gated API:
content scripts are registered explicitly with `scripting`, and the side panel
opens through `sidePanel`. The only tab-URL read (`use-request-log.ts`) is a
best-effort Log-view guard that already tolerates a missing URL. Remove
`"activeTab"` from the `permissions` array before submitting the listing; the
store requires a real use for every declared permission. The PR body records
this finding.

### `alarms`

```
While agent access is enabled, chrome.alarms schedules a 30-second reconnect alarm so a suspended Manifest V3 service worker wakes and dials the local MCP server again after the browser restarts or the machine sleeps. No alarm is created while agent access is off.
```

### Host permissions (`http://localhost/*`, `http://127.0.0.1/*`, `https://localhost/*`, `https://127.0.0.1/*`)

```
Hammock is a development tool and local dev servers are its main targets. These host permissions let the interceptor run on localhost and 127.0.0.1 over HTTP or HTTPS on any port without a permission prompt. Match patterns ignore ports, so every local port is covered.
```

### Optional host permission (`<all_urls>`)

```
Declared as optional and never granted at install. When the user adds any other site to a group, Hammock calls chrome.permissions.request({ origins: [site] }) from that click handler, and the browser shows its own prompt. Content scripts are registered only for sites where chrome.permissions.contains returns true, so Hammock never runs on a site the user has not approved.
```

## Remote code

Selection: **No**.

All JavaScript that runs in the extension ships inside the package. Hammock
loads no script, module or WASM from a remote source, and the page-side
interceptor is CSP-safe (no `eval`, no `new Function`, no remote dynamic
`import()`), per `AGENTS.md` and SPEC §2.2.

The optional agent integration (SPEC §12) is not remote code. The user runs
the bundled `hammock-mcp` server locally; the extension connects to
`ws://127.0.0.1:<port>/extension` and exchanges JSON data requests only. The
server binds `127.0.0.1` and never sends code to the extension.

## Data usage

### Categories

- **Website content**: yes. On sites the user adds to a group, Hammock reads
  request and response data to match mocks and to fill the request log
  (method, URL, request headers, text request body up to 64 KB, outcome,
  status, response headers, text response body up to 1 MB, duration).
- **Authentication information**: yes. Request headers can carry credentials
  such as `Authorization` tokens, and Hammock reads page cookies (the ones
  JavaScript can see; `HttpOnly` cookies are not visible) to evaluate cookie
  conditions. Request headers are stored in the same local request log.
- No other category applies. Hammock does not target health, financial,
  location or browsing-history data; any such information can only appear
  incidentally inside the request/response content already covered by
  Website content.

### Where it goes

All of it stays on the device. Mocks, settings and lifetime counters are in
`chrome.storage.local`; per-tab counters, the request log (max 200 entries per
tab) and agent status are in `chrome.storage.session`. Hammock has no remote
server, no account, no analytics and no telemetry. See `PRIVACY.md`.

### Certifications

- [x] I do not sell or transfer user data to third parties, outside of the
      approved use cases.
- [x] I do not use or transfer user data for purposes that are unrelated to
      my item's single purpose.
- [x] I do not use or transfer user data to determine creditworthiness or for
      lending purposes.

## Privacy policy URL

```
https://github.com/surdarmaputra/hammock-browser-extension/blob/main/PRIVACY.md
```

## Support and homepage URLs

- Homepage: `https://github.com/surdarmaputra/hammock-browser-extension`
- Support: `https://github.com/surdarmaputra/hammock-browser-extension/issues`
