# Hammock privacy policy

Effective date: December 2, 2026

Hammock is a browser extension that mocks REST API responses while you build
a frontend. This policy explains what data it touches and where that data
goes: it stays on your device.

## What Hammock handles

- **Mocks you create**: groups, sites, endpoints, variants, environments,
  variables, imported API definitions and preferences.
- **Request data on sites you add**: method, URL, headers, body, response
  status, headers, body and timing, read to choose a mock and to fill hit
  counts and the request log.
- **Cookies**: only those JavaScript can read, used by cookie conditions.
  `HttpOnly` cookies are not visible.
- **Hit counts and log entries** derived from those requests.

Hammock does not read browser-saved passwords, files or browsing history.
Request headers and bodies can contain credentials or personal data that
your page sends; Hammock handles them only as described here.

## Where it is stored

- `chrome.storage.local`, on your device: mocks, preferences and lifetime hit
  counts.
- `chrome.storage.session`, in memory for the browser session: per-tab hit
  counts, the current tab's request log (at most 200 entries), selected group
  and agent status.

There is no remote server, account, analytics or telemetry, and nothing is
synced or backed up by Hammock.

## Retention

- Mocks, preferences and lifetime counters stay until you delete them (delete
  a group, reset counters, uninstall). Uninstalling removes local data, so
  export groups you want to keep first.
- Per-tab counters and the request log are dropped when the tab closes; the
  Log view has a **Clear** action.
- Request-log bodies are text truncated to 64 KB (request) and 1 MB
  (response). Mock response bodies are kept in full.

## No collection or transmission

Hammock does not send your data to the developer or to any third party. It
does not sell data, use it for advertising, or use it for any purpose
unrelated to mocking API responses. Requests Hammock does not mock go to the
real API exactly as they would without the extension.

## Optional local agent access

Agent access is off by default and turned on inside Hammock. When it is on,
you run the bundled `hammock-mcp` server yourself. It listens on `127.0.0.1`
only, and the extension connects over a local WebSocket to exchange data
requests, never code. The server keeps no copy of your mocks. Anyone who can
run a local process can use it while it is enabled, so turn it off when you
are not using it.

## Permissions in plain language

- **Storage and unlimited storage**: keep mocks, counters and logs on your
  device, with room for large response bodies.
- **Scripting**: run the interceptor only on sites you add and approve.
- **Side panel**: show the Hammock interface.
- **Alarms**: reconnect to the local agent server in the background.
- **Localhost and 127.0.0.1 access**: work on local dev servers without a
  prompt.
- **All-sites access (optional)**: requested one site at a time, never at
  install.
- **ActiveTab**: declared in the manifest but not required by any flow; it
  will be removed before release.

## Contact

Questions about this policy: open an issue at
<https://github.com/surdarmaputra/hammock-browser-extension/issues>.

This policy may be updated when Hammock changes; the effective date above
changes with it.
