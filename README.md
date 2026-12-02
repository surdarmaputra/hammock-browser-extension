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
- Drive mocks from an AI agent over MCP (Claude Code, Codex, Cursor, VS Code,
  opencode), locally.

Everything stays in your browser. No account, no server. Agent access is
optional and local-only.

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

## Use with AI agents (MCP)

Hammock ships a local MCP server, so an AI agent can read and manage your
mocks in plain language: list groups and endpoints, add responses, switch
variants, toggle mocks. It works only while Chrome or Edge with the Hammock
extension is open, with agent access turned on.

### Setup

```sh
pnpm build
pnpm mcp              # keep this running while agents are connected
```

Load the unpacked extension as in **Install locally**, or click reload on the
Hammock card after a rebuild. Then open the side panel, open the group menu
(the group name with the chevron), choose **Agent access**, and turn on
**Allow agents to connect**. The dialog shows the MCP URL to give your agent:

```
http://127.0.0.1:17345/mcp
```

`pnpm mcp` serves the bundle at `.output/mcp/hammock-mcp.mjs`, so run
`pnpm build` first. The server holds no state; every request goes to the
extension, which keeps the mocks in `chrome.storage.local`.

### Client config

Claude Code:

```sh
claude mcp add --transport http hammock http://127.0.0.1:17345/mcp
```

[Claude Code MCP docs](https://code.claude.com/docs/en/mcp)

Codex CLI, in `~/.codex/config.toml`:

```toml
[mcp_servers.hammock]
url = "http://127.0.0.1:17345/mcp"
```

`codex mcp add hammock --url http://127.0.0.1:17345/mcp` writes the same
entry. [Codex MCP docs](https://developers.openai.com/codex/mcp/)

Cursor, in `.cursor/mcp.json` in your project:

```json
{
  "mcpServers": {
    "hammock": { "url": "http://127.0.0.1:17345/mcp" }
  }
}
```

[Cursor MCP docs](https://cursor.com/docs/context/mcp)

VS Code, in `.mcp.json` at the workspace root:

```json
{
  "mcpServers": {
    "hammock": { "type": "http", "url": "http://127.0.0.1:17345/mcp" }
  }
}
```

Older editor-managed setups read `.vscode/mcp.json` and want the same entry
under `"servers"`. [VS Code MCP
docs](https://code.visualstudio.com/docs/agent-customization/mcp-servers)

opencode, in `opencode.json` in your project:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "hammock": { "type": "remote", "url": "http://127.0.0.1:17345/mcp" }
    }
  }
}
```

[opencode MCP docs](https://opencode.ai/docs/mcp-servers/)

#### Stdio instead of HTTP

A client that only launches processes can spawn the server itself:

```sh
node /absolute/path/to/hammock-browser-extension/.output/mcp/hammock-mcp.mjs --stdio
```

Put that command in the client's stdio fields (`command`: `node`, `args`:
the script path and `--stdio`) instead of the URL. Stdio mode serves one agent
at a time and still takes the port for its extension bridge, so stop
`pnpm mcp` first; when the port is taken it exits with "Port ... is in use".

### Tools

| Kind | Tool | What it does |
|---|---|---|
| read | `get_status` | Connection state, extension version, enabled flag, group and endpoint counts. |
| read | `list_groups` | Groups with id, name, sites, active environment and endpoint counts. |
| read | `get_group` | One group's variables, environments and endpoint summaries. |
| read | `get_endpoint` | One endpoint's URL match, selection and every variant with its conditions and response. |
| read | `find_endpoints` | Search endpoints by name or URL substring, method, group or enabled state. |
| write | `set_enabled` | Turn Hammock, a group or an endpoint on or off. |
| write | `create_group` | Add a group scoped to sites. |
| write | `update_group` | Rename a group, add or remove its sites. |
| write | `create_endpoint` | Add an endpoint with an optional first response. |
| write | `update_endpoint` | Change an endpoint's name, method, URL, URL matching, selection or tags. |
| write | `create_variant` | Add a variant with conditions and/or a response. |
| write | `update_variant` | Replace a variant's name, conditions or response. |
| write | `set_active_variant` | Choose the fallback variant that active selection uses. |
| write | `create_environment` | Add an environment and make it active. |
| write | `update_environment` | Rename an environment or change its `baseUrl`. |
| write | `set_active_environment` | Switch a group's active environment. |
| write | `set_variable` | Create or update a global, group or environment variable. |
| delete | `delete_group` | Remove a group with its endpoints, variants, environments and variables. |
| delete | `delete_endpoint` | Remove an endpoint and its variants. |
| delete | `delete_variant` | Remove one variant. |
| delete | `delete_environment` | Remove an environment and its variables. |
| delete | `delete_variable` | Remove a variable from its scope. |

### Confirmation before deletes

A delete always takes two calls. The first one changes nothing: it returns a
preview (the group, endpoint, variant, environment or variable that would be
removed) plus a `confirmationToken` that expires after five minutes, works
once and is bound to the exact arguments. The tool result tells the agent to
show you the preview and ask; only your explicit "yes" should trigger the
second call with the same arguments and that token. Keep the delete tools on
**ask** in your client's approval settings as well: they are marked
destructive, so the client prompts before each call.

### Example prompts

- "List my Hammock groups."
- "Make `GET /api/users` return 500, and add a variant that times out."
- "Turn off every mock in group Shop."

### Troubleshooting

- **The agent reports Hammock is not connected.** Turn on **Allow agents to
  connect** in Agent access, keep Chrome or Edge open with Hammock installed,
  and check that the dialog's Port matches the server's. The dialog's Status
  reads Connected when the extension has dialled in; after the server restarts
  or Chrome wakes from sleep, the extension retries within about 30 seconds.
- **`pnpm mcp` exits with "Port is in use".** Another `pnpm mcp` already runs.
  Point the agent at `http://127.0.0.1:17345/mcp`, or start a second server on
  another port with `pnpm mcp --port 17346` and set the same port in Agent
  access. `HAMMOCK_MCP_PORT=17346 pnpm mcp` sets the port too.
- **`pnpm mcp` exits with "Cannot find module".** Run `pnpm build` first.
- **The agent lacks sites.** New groups report `sitesNeedingPermission` for
  sites Chrome has not granted. An agent cannot grant them; add the site in
  the group's settings and accept the permission prompt.
- **A tool is refused.** Your client may still need to approve it (or the
  server), and a delete needs its confirmation token, as above.

### Security

Agent access is off by default and turned on in Hammock's UI. The server binds
`127.0.0.1` only: `/mcp` validates the `Host` and `Origin` headers against DNS
rebinding, and the WebSocket bridge accepts only `chrome-extension://`
origins. Mocks, environments and variables never leave the extension;
`hammock-mcp` keeps no copy. There is no account, no token and no remote
endpoint, so anyone who can run a local process on your machine can ask your
agent to read and change your mocks — the delete confirmation and your
client's approval prompts are the guards.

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

## Architecture

Hammock intercepts page requests in the tab, compiles mocks in the extension, and lets a local MCP server expose them to AI agents.

```mermaid
flowchart LR
  subgraph page["Web page (tab)"]
    app["App code<br/>fetch / XMLHttpRequest"]
    interceptor["Interceptor<br/>MAIN world<br/>src/runtime/interceptor"]
    bridge["Bridge<br/>ISOLATED world<br/>src/runtime/bridge"]
  end

  subgraph ext["Hammock extension"]
    sw["Service worker<br/>src/entrypoints/background.ts<br/>script registration, hit counters, badge,<br/>request log, agent client src/runtime/agent"]
    ui["Side panel / dashboard<br/>src/ui"]
    core["Core<br/>src/core<br/>model, ops, compile, match/resolve,<br/>conditions, templating, importers"]
    storage["Storage<br/>chrome.storage.local: hammock:state, hammock:hits, hammock:agent<br/>chrome.storage.session: tab hits, request log, agent status"]
  end

  subgraph local["Local machine"]
    mcp["hammock-mcp<br/>127.0.0.1:17345<br/>/mcp HTTP or --stdio, /extension,<br/>confirmation store"]
  end

  agent["AI agent<br/>Claude Code, Codex, Cursor, ..."]
  api["Real API server"]

  app -->|"patched fetch / XHR"| interceptor
  bridge -->|"ruleset via window.postMessage"| interceptor
  interceptor -->|"hit / request events"| bridge
  bridge -->|"hammock-tab port"| sw
  bridge -->|"loadState + compileRuleset"| storage
  storage -->|"onChanged: recompile and re-post"| bridge
  ui -->|"core ops"| core
  core -->|"state-repo"| storage
  interceptor -->|"passthrough"| api
  mcp <-->|"MCP tools over HTTP /mcp or stdio"| agent
  sw <-->|"WebSocket /extension, extension dials out"| mcp
  sw -->|"agent client: core ops"| core
```

```mermaid
sequenceDiagram
  autonumber
  participant U as User
  participant WA as Web app
  participant I as Interceptor
  participant B as Bridge
  participant S as Storage
  participant SW as Service worker
  participant R as Real API

  Note over B,S: page load at document_start
  B->>S: loadState
  B->>B: compileRuleset for location.href
  B->>I: ruleset via window.postMessage
  Note over I: Ready gate: requests before the first ruleset wait up to 1000 ms

  U->>WA: user action
  WA->>I: fetch or XMLHttpRequest
  I->>I: resolveRequest: URL and method match, specificity, conditions to variant
  alt mock variant
    I->>I: wait delay, render templates, build response
    I-->>WA: mocked Response
  else passthrough variant or no match
    I->>R: original fetch or XHR
    R-->>I: real response
    I-->>WA: response clone
  else failure variant
    I-->>WA: network error, timeout or abort
  end
  WA->>U: render result
  I->>B: hit event
  I->>B: request event
  B->>SW: hammock-tab port
  SW->>SW: counters, badge, request log
  Note over B,S: UI or agent edits state, and chrome.storage.onChanged makes the bridge recompile and re-post the ruleset
```

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Limits

Hammock intercepts the page's `fetch` and `XMLHttpRequest`. It does not see
requests made by service workers, page navigations, images, scripts,
`sendBeacon`, WebSocket or EventSource, and cookie conditions cannot read
`HttpOnly` cookies.
