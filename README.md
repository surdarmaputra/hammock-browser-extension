# Hammock

A browser extension for mocking REST API responses while you build a frontend.

![Hammock mocks grouped per project, with variants and response counts](branding/store/screenshot-1-endpoints.png)

- Group mocks per project, scoped to the sites they run on.
- Switch environments (and their `baseUrl`) in one place.
- Give each endpoint several response variants and switch between them, or
  pick one automatically with conditions on the request body, query, headers
  and more.
- Turn single endpoints off as the real API becomes ready.
- Select several endpoints and move them to another group in one action.
- See every hit: counters, a toolbar badge and logs in the page console.
- Create mocks from OpenAPI, Postman, cURL or HAR.
- Drive mocks from an AI agent over MCP (Claude Code, Codex, Cursor, VS Code,
  opencode), locally.

Everything stays in your browser. No account, no server. Agent access is
optional and local-only. See [PRIVACY.md](PRIVACY.md) for what Hammock stores
and what it never sends.

Status: v1.0.0. Download it from <https://usehammock.netlify.app/download/>
(it is not on the Chrome Web Store, see [Release on the website](#release-on-the-website)),
or build it yourself below. See `docs/SPEC.md` for the full spec and
`DESIGN.md` for the UI system.

## Website

`site/` holds the landing page and privacy policy for
<https://usehammock.netlify.app>, plain HTML and CSS. Preview locally:

```sh
pnpm build:site       # builds the zip and MCP bundle, fills site/assets and site/download
python3 -m http.server -d site 4399
```

### Release on the website

The zip is not committed or uploaded by hand. Netlify builds it on every deploy
of `main`, so the website always serves what is on `main`:

1. Merge to `main`. Netlify starts a deploy (`netlify.toml`).
2. Netlify runs `pnpm build:site` (`scripts/build-site.ts`). It builds
   `hammock-<version>-chrome.zip` and `hammock-mcp.mjs` from that commit and
   copies them to `site/download/` with a `SHA256SUMS` file.
3. The script fills `scripts/download.template.html` with the version, commit
   and checksums, and writes it to `site/download/index.html`.
4. Netlify publishes `site/`, so the files and the page go live together at
   `https://usehammock.netlify.app/download/`.

`site/download/` is generated and git-ignored. To release a new version, bump
`version` in `package.json` and merge. Only the current version is published,
and users update by unzipping over their unpacked folder.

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

## Publish to the Chrome Web Store

Store assets are in `branding/store/`: `LISTING.md` (paste-ready listing
copy, permission justifications, privacy answers), five 1280×800 screenshots,
the 128px store icon and both promo tiles.

```sh
pnpm verify   # lint, typecheck, tests, build, e2e
pnpm zip      # writes .output/hammock-1.0.0-chrome.zip
```

1. Register a [Chrome Web Store developer account](https://chrome.google.com/webstore/devconsole)
   (one-time fee) and click **New item**.
2. Upload `.output/hammock-1.0.0-chrome.zip`. The version comes from
   `package.json`, so bump it and re-zip for every upload.
3. Listing tab: name, summary and detailed description from `LISTING.md`;
   category **Developer Tools**; language **English**; screenshots 1–5 in
   order; icon `branding/store/icon-128.png`; promo tiles
   `promo-small-440x280.png` and `promo-marquee-1400x560.png`.
4. Privacy tab: the single purpose and one justification per declared
   permission (`storage`, `unlimitedStorage`, `scripting`, `sidePanel`,
   `alarms`), plus the localhost/127.0.0.1 host permissions. Answer **No** to
   remote code, tick the data-use categories and certifications, and use
   `https://usehammock.netlify.app/privacy`
   as the privacy policy URL.
5. **Save draft**, then **Submit for review**. Expect reviewer questions
   about the optional `<all_urls>` grant (requested one site at a time) and
   the bundled local MCP server (ships in the package, no remote code).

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
Hammock card after a rebuild. Then open the side panel and click **Agent** in
the top bar (its dot shows the connection state), then turn on **Allow agents
to connect**. The dialog shows the MCP URL to give your agent:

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
| write | `move_endpoints` | Move endpoints to another group in one call, reporting duplicates and undefined variables. |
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

### Tool reference

The arguments and results below mirror the schemas in
`src/core/agent/methods.ts`, `src/core/agent/inputs.ts`,
`src/core/agent/views.ts` and `mcp/src/tools/output.ts`; clients also receive
them as JSON Schema from `tools/list`.

#### Shared types

```ts
type EndpointMethod =
  | "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS" | "ANY";

type SetEnabledTarget =
  | { kind: "global" }
  | { kind: "group"; groupId: string }
  | { kind: "endpoint"; groupId: string; endpointId: string };

type VariableScope =
  | { kind: "global" }
  | { kind: "group"; groupId: string }
  | { kind: "environment"; groupId: string; environmentId: string };

type Body =
  | { type: "json" | "text" | "html" | "xml"; content: string }
  | { type: "binary"; base64: string; mimeType: string; fileName: string }
  | { type: "empty" };

type Delay =
  | { mode: "none" }
  | { mode: "fixed"; ms: number }
  | { mode: "range"; minMs: number; maxMs: number };

type VariantResponseInput =
  | {
      kind: "mock";
      status?: number;              // 200
      statusText?: string;          // ""
      headers?: { key: string; value: string; enabled?: boolean /* true */ }[]; // []
      body?: Body;                  // { type: "json", content: "{}" }
      delay?: Delay;                // { mode: "none" }
    }
  | { kind: "passthrough"; delay?: Delay /* { mode: "none" } */ }
  | {
      kind: "failure";
      failure: "network-error" | "timeout" | "abort";
      delay?: Delay;                // { mode: "none" }
    };

type ConditionInput = {
  source:
    | "method" | "path-param" | "query" | "header" | "cookie"
    | "body-json" | "body-form" | "body-text" | "hit-count";
  key: string;
  operator:
    | "equals" | "not-equals" | "contains" | "not-contains"
    | "starts-with" | "ends-with" | "regex" | "exists" | "not-exists"
    | "gt" | "gte" | "lt" | "lte" | "in" | "json-schema";
  value: string;
  caseSensitive?: boolean;          // false
};

type ConditionGroupInput = {
  op: "and" | "or";
  items: (ConditionInput | ConditionGroupInput)[];
};

type Variable = { id: string; key: string; value: string; enabled: boolean };

type GroupSummary = {
  id: string;
  name: string;
  enabled: boolean;
  sites: string[];
  activeEnvironment: { id: string; name: string } | null;
  endpointCount: number;
  enabledEndpointCount: number;
};

type GroupDetail = GroupSummary & {
  variables: Variable[];
  environments: { id: string; name: string; variables: Variable[] }[];
  endpoints: EndpointSummary[];
};

type EndpointSummary = {
  id: string;
  name: string;
  enabled: boolean;
  method: EndpointMethod;
  url: string;
  urlMatch: "path" | "regex";
  selection: "active" | "sequence" | "random";
  tags: string[];
  activeVariant: { id: string; name: string };
  variantCount: number;
};

type FoundEndpointSummary = EndpointSummary & {
  groupId: string;
  groupName: string;
};

type Preview =
  | { kind: "group"; id: string; name: string; endpointCount: number }
  | {
      kind: "endpoint";
      groupId: string;
      id: string;
      name: string;
      method: string;
      url: string;
      variantCount: number;
    }
  | { kind: "variant"; groupId: string; endpointId: string; id: string; name: string }
  | { kind: "environment"; groupId: string; id: string; name: string }
  | { kind: "variable"; scope: VariableScope; key: string };

type DeleteToolResult = {
  status: "confirmation_required" | "deleted";
  action:
    | "delete_group" | "delete_endpoint" | "delete_variant"
    | "delete_environment" | "delete_variable";
  preview: Preview;
  confirmationToken?: string;       // present when status is confirmation_required
  expiresAt?: string;               // ISO timestamp, present with the token
};
```

`get_endpoint` returns the stored `Endpoint` shape, specified in
[SPEC §3](docs/SPEC.md#3-data-model-srccoremodelts); its full definition is
not repeated here.

#### Read tools

```ts
get_status(args: {}): {
  connected: boolean;
  port: number;
  hint?: string;                    // only when disconnected
  extension?: {                     // only when connected
    extensionVersion: string;
    enabled: boolean;
    groupCount: number;
    endpointCount: number;
    globalVariables: Variable[];
    logLevel: "off" | "hits" | "verbose";
  };
}

list_groups(args: {}): { groups: GroupSummary[] }

get_group(args: { groupId: string }): { group: GroupDetail }

get_endpoint(args: { groupId: string; endpointId: string }): {
  endpoint: Endpoint;               // stored shape, SPEC §3
}

find_endpoints(args: {
  query?: string;
  method?: EndpointMethod;
  groupId?: string;
  enabled?: boolean;
}): { endpoints: FoundEndpointSummary[] }
```

#### Write tools

```ts
set_enabled(args: { target: SetEnabledTarget; enabled: boolean }): {
  enabled: boolean;
  group?: GroupSummary;             // for target kind group
  endpoint?: EndpointSummary;       // for target kind endpoint
}

create_group(args: { name: string; sites?: string[] }): {
  groupId: string;
  sitesNeedingPermission: string[];
  group: GroupSummary;
}

update_group(args: {
  groupId: string;
  name?: string;
  addSites?: string[];
  removeSites?: string[];
}): { sitesNeedingPermission: string[]; group: GroupSummary }

create_endpoint(args: {
  groupId: string;
  name?: string;
  method: EndpointMethod;
  url: string;
  urlMatch?: "path" | "regex";
  response?: VariantResponseInput;
}): { endpointId: string; variantId: string; endpoint: EndpointSummary }

update_endpoint(args: {
  groupId: string;
  endpointId: string;
  name?: string;
  method?: EndpointMethod;
  url?: string;
  urlMatch?: "path" | "regex";
  selection?: "active" | "sequence" | "random";
  tags?: string[];
}): { endpoint: EndpointSummary }

move_endpoints(args: {
  sourceGroupId: string;
  endpointIds: string[];
  targetGroupId: string;
}): {
  moved: EndpointSummary[];
  duplicates: { method: string; url: string }[];
  missingVariables: string[];
}

create_variant(args: {
  groupId: string;
  endpointId: string;
  name: string;
  conditions?: ConditionGroupInput | null;
  response?: VariantResponseInput;
  activate?: boolean;
}): { variantId: string; endpoint: EndpointSummary }

update_variant(args: {
  groupId: string;
  endpointId: string;
  variantId: string;
  name?: string;
  conditions?: ConditionGroupInput | null;
  response?: VariantResponseInput;
}): { variantId: string; endpoint: EndpointSummary }

set_active_variant(args: {
  groupId: string;
  endpointId: string;
  variantId: string;
}): { endpoint: EndpointSummary }

create_environment(args: {
  groupId: string;
  name: string;
  baseUrl?: string;
}): { environmentId: string; group: GroupSummary }

update_environment(args: {
  groupId: string;
  environmentId: string;
  name?: string;
  baseUrl?: string;
}): { environmentId: string; group: GroupSummary }

set_active_environment(args: {
  groupId: string;
  environmentId: string;
}): { group: GroupSummary }

set_variable(args: {
  scope: VariableScope;
  key: string;
  value: string;
  enabled?: boolean;
}): { variable: Variable; group?: GroupSummary }
```

#### Delete tools

```ts
delete_group(args: {
  groupId: string;
  confirmationToken?: string;
}): DeleteToolResult

delete_endpoint(args: {
  groupId: string;
  endpointId: string;
  confirmationToken?: string;
}): DeleteToolResult

delete_variant(args: {
  groupId: string;
  endpointId: string;
  variantId: string;
  confirmationToken?: string;
}): DeleteToolResult

delete_environment(args: {
  groupId: string;
  environmentId: string;
  confirmationToken?: string;
}): DeleteToolResult

delete_variable(args: {
  scope: VariableScope;
  key: string;
  confirmationToken?: string;
}): DeleteToolResult
```

#### Errors

A failure comes back as an MCP error result (`isError: true`) whose text is
the message; successful results carry `structuredContent` matching the
declared `outputSchema`, error results carry none. The codes are:

- `not_found`: the group, endpoint, variant, environment or variable does not exist (also an unknown `groupId` in `find_endpoints`).
- `invalid`: the arguments fail their schema, or a stored value fails validation; the text carries the validation message.
- `unknown_method`: the extension received a method it does not implement.
- `internal`: an extension handler threw an unexpected error.
- `not_connected`: no extension has connected; `get_status` reports this state instead of failing.
- `timeout`: the extension did not answer within the call timeout.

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
