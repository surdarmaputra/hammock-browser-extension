# Hammock user guide

Hammock is a Chrome and Edge extension that answers a page's `fetch` and
`XMLHttpRequest` calls with mocked REST API responses. Your app code, dev
server and network setup stay unchanged, and your mocks, environments and logs
stay in the browser.

Click **Guide** in Hammock's top bar at any time to open this page. Install
Hammock from [usehammock.netlify.app/download/](https://usehammock.netlify.app/download/)
(Chrome or Edge 114+).

**Jump to:** [Quick start](#quick-start) ·
[Why isn't my request mocked?](#why-isnt-my-request-mocked-or-logged) ·
[Groups and sites](#groups-and-sites) · [Endpoints](#endpoints) ·
[Variants and responses](#variants-and-responses) ·
[Streaming responses](#streaming-responses-ndjson) ·
[Match conditions](#match-conditions) ·
[URL patterns](#url-patterns) ·
[Variables and templating](#variables-and-templating) ·
[Request log](#request-log) · [Import and export](#import-and-export) ·
[Test a request](#test-a-request) · [AI agents](#ai-agents-mcp) ·
[Troubleshooting](#troubleshooting)

## Quick start

1. **Install and open Hammock.** Download it from
   [usehammock.netlify.app/download/](https://usehammock.netlify.app/download/)
   or load the unpacked build, pin the extension, then click its toolbar icon
   to open the side panel.
2. **Create a group.** Click **New group** and give it your project name. A
   new group starts with the site `http://localhost/*` and a `local`
   environment whose `baseUrl` is `http://localhost:3000`.
3. **Add the site you are testing.** Open the **Group** tab → **Sites**, enter
   the page's URL or origin (for example `http://localhost:5173` or
   `https://app.example.com`) and click **Add site**. Chrome asks for
   permission on non-local sites; accept it.
4. **Create a mock.** Open the **Mocks** tab → **Add endpoint**, then enter a
   method, URL and response body. Or open **Log**, trigger a real request,
   click the request and use **Mock this**.
5. **Reload your page and trigger the request.** The **Log** tab shows it as
   **Mocked**, the endpoint row counts the hit, and the toolbar badge shows the
   mocked hits in the current tab.

**If nothing happens, check the site first.** Hammock only runs on the sites
listed in the selected group. A new group covers `http://localhost/*` only;
`http://127.0.0.1:5173` is a different site and must be added in **Group** →
**Sites**. Reload the tab after adding a site or reloading the extension.

## Why isn't my request mocked or logged?

Check these in order; they cover almost every false alarm:

- **The site is not in the group.** **Group** tab → **Sites** must contain the
  page's scheme and host. Ports and paths are ignored, so `http://localhost/*`
  covers every port on `localhost`, but not `127.0.0.1` or another hostname.
  Adding a site prompts for permission on non-local hosts; if you deny it, the
  site is not added.
- **A switch is off.** Check the master switch next to **Hammock** in the top
  bar, the switch next to the group name, the endpoint's switch in **Mocks**
  (or **Enabled** in endpoint detail), and **Hammock** in **Test a request**.
  When the master switch is off, the toolbar badge reads `off`.
- **The tab predates the change.** Reload the page after adding a site,
  enabling a group, or reloading/installing the extension.
- **The request is not a page `fetch` or `XMLHttpRequest`.** Hammock does not
  see service-worker requests, page navigations, `<img>`/`<script>`/`<link>`
  loads, `navigator.sendBeacon`, WebSocket or EventSource.
- **The endpoint URL does not match.** Absolute patterns include the origin:
  `{{baseUrl}}/api/orders` only matches when `baseUrl` has the same scheme and
  host as the request. Use a path-only pattern such as `/api/orders` to match
  any origin, or update the environment's **Base URL**. Query parameters must
  also match; see [URL patterns](#url-patterns).
- **Unmatched requests are not in the Log.** The Log captures unmatched
  requests only while the **Log** tab is open. Open **Log** first, then reload
  or trigger the request. Mocked and passthrough requests are always recorded.
- **Another endpoint or condition answered.** Use
  [Test a request](#test-a-request) to see which group, endpoint and variant
  matched, and why.

## The interface

The side panel has a top bar and four tabs:

- **Top bar:** the **Hammock** master switch, the selected group's switch and
  menu, the environment switcher, **Test a request** (flask icon), **Agent**
  (with a live connection dot), and **Guide**.
- **Mocks:** search, add and edit endpoints, and select several endpoints for
  bulk actions.
- **Log:** requests from the current tab, with **Mock this**.
- **Variables:** global, group and active-environment variables.
- **Group:** group name, sites, environments and the active environment's
  settings.

The group menu (the group name with the chevron) switches groups and has
**New group**, **Import**, **Export group**, **Rename group**,
**Duplicate group**, **Move up**, **Move down**, **Reset counters** and
**Delete group**.

## Groups and sites

A **group** holds one project's mocks, environments, variables and sites. Only
the selected group's sites are matched, and each group has its own on/off
switch. Its menu also handles duplicate, export, reordering and deletion.

A new group starts with the site `http://localhost/*` and an environment named
`local` with `baseUrl` set to `http://localhost:3000`. The **Group** tab's
**Sites** section is where you control which pages Hammock runs on:

- Enter a URL, origin or hostname, for example `http://localhost:5173`,
  `http://127.0.0.1:4173` or `app.example.com`, then click **Add site**.
  Hammock normalizes it to a site pattern such as `http://localhost/*` or
  `https://app.example.com/*`.
- Sites are matched by scheme, host and path only. Ports are ignored, so one
  pattern covers every port on that host.
- `localhost` and `127.0.0.1` need no Chrome prompt. Other sites ask for
  permission; if you deny it, the site is not added.
- Remove a site with the **×** button. A site listed in one group does not
  enable another group.

![Hammock Group tab with notes on the group list, group menu and sites list](../branding/guides/groups.png)

**Enable and disable:** the switch next to **Hammock** turns all mocking off
(badge reads `off`); the group switch turns one group on or off; the endpoint
switch turns one endpoint on or off. Turning a mock off lets the real request
through.

**Bulk actions:** in **Mocks**, click **Select**, tick rows and use **Move to
group…**, **Enable**/**Disable** or **Delete**. Moving keeps variants and
conditions and warns when the target already has the same method and URL, or
when a moved endpoint uses variables the target does not define.

## Endpoints

An **endpoint** is one method plus URL pattern, with one or more
[variants](#variants-and-responses).

**Add an endpoint:** **Mocks** → **Add endpoint**. Enter the URL (required),
method (`GET` by default, or `ANY`), status (`200` by default) and JSON body
(`{}` by default). Paste NDJSON as the body to mock a
[stream](#streaming-responses-ndjson). Hammock creates the endpoint with one variant and opens its
detail screen.

**Endpoint detail:**

- **Name**, **Method** and **URL**. The URL field previews the resolved URL.
  Under **Options**, **Enabled** toggles the endpoint and **Regex** switches
  the URL match from path matching to a regular expression.
- **Variants:** click a tab to edit that variant; **+** adds one; the variant
  actions menu renames, duplicates, sets active or deletes. A dot marks the
  active variant and `if` marks a variant with match conditions.
- **Which variant responds:** choose **Active**, **In order** or **Random**
  when an endpoint has several variants.
- **Delay**, **Match when** and **Response** for the selected variant.
- **Duplicate endpoint**, **Move up**, **Move down** and **Delete endpoint**.
  Endpoint order breaks matching ties; earlier endpoints win.

The endpoint row in **Mocks** shows its switch, method, URL pattern, variant
selector (when there are several variants), and lifetime hit count. Click the
row to edit it.

## Variants and responses

An endpoint can return several **variants**, for example success, empty list,
error and slow. How one is chosen:

1. Variants with **Match when** conditions are checked first, in tab order.
   The first one whose conditions pass wins.
2. Otherwise the endpoint's selection mode picks among unconditional variants:
   **Active** uses the variant marked with the dot; **In order** rotates
   through them (`1st request`, `2nd request`, then repeats; the counter
   resets when the page reloads); **Random** picks one per request. If there
   is no unconditional variant, the active variant answers.

Each variant has an optional **Delay** (None, Fixed or Range in milliseconds;
the delay applies before the response, passthrough or failure) and one
**Response** kind:

- **Mock:** status `100`–`599`, optional custom status text (blank uses the
  standard phrase), response headers, and a body of type JSON,
  [NDJSON stream](#streaming-responses-ndjson), Text, HTML, XML, Binary (up to
  5 MB) or Empty. If no enabled `content-type` header is set,
  Hammock derives one from the body type. Invalid JSON is saved as-is with an
  inline warning. Statuses `204`, `205` and `304` are sent without a body.
- **Passthrough:** the real request goes to the network unchanged after the
  delay. It is still counted as a hit and logged as **passthrough**.
- **Failure:** make the request fail on purpose with **Network error**,
  **Timeout** or **Abort** to build loading and error states.

Response headers and bodies support `{{...}}` placeholders; see
[Variables and templating](#variables-and-templating).

![Hammock variant editor with notes on variant tabs, conditions and selection mode](../branding/guides/variants.png)

## Streaming responses (NDJSON)

Some APIs stream their answer as NDJSON: one JSON value per line, sent over
time. Hammock can mock that line by line, so you can see how your app handles
an empty, partial, finished or broken stream.

**Create a stream mock** in one of these ways:

- **From a real response:** open the **Log** tab, trigger the request in your
  app, click it in the log and use **Mock this**. Hammock detects NDJSON and
  replays the same lines with the recorded timing.
- **From text:** click **Add endpoint** and paste NDJSON as the body.
- **On an existing mock:** set the body type to **NDJSON stream**. It starts
  with a working sample.

That is all you need. By default Hammock sends a line every 300 ms, then
closes the response. When you paste text, blank lines are dropped, and a line
that is not valid JSON is sent as-is with a warning. Lines can use `{{...}}`
[placeholders](#variables-and-templating).

![Hammock NDJSON stream editor with notes on the body, playback, ending and live controls](../branding/guides/streaming.png)

### Control an open stream

While a stream is open, a bar at the bottom of Hammock shows its progress, for
example `2/4 lines`. It works for automatic streams too:

| Control | What it does |
|---|---|
| **Next line** | Sends the next line now |
| **Pause** / **Play** | Holds the stream, or lets it continue on its own |
| **Send the rest and close** | Sends all remaining lines at once and finishes |
| **Drop connection** | Breaks the stream right there |

To control every line yourself, set **Playback** to **Step by step**. Each
request then waits until you click **Next line**, so keep Hammock open next to
your page.

### Timing and ending

These settings are optional. Open **Timing and ending** under the body:

| Setting | Options |
|---|---|
| **Between lines** | No delay, a fixed delay or a random range |
| **After the last line** | **Close** finishes normally, **Drop connection** fails, **Stay open** never finishes |
| **Delay before each line** | Overrides the delay for one line; leave it empty to use the default |

The variant's own **Delay** is the wait before the response starts.

### Example: test every state of a stream

For an app that expects a final `{"type":"done"}` line, add these variants to
one endpoint and switch between them:

| Variant | Lines | After the last line | What your app should show |
|---|---|---|---|
| Loading | none | Stay open | Its loading state |
| Partial | the first few results | Stay open | The results so far, still loading |
| Complete | all results and `done` | Close | The finished state |
| Cut short | the first few results, no `done` | Close | That the answer is incomplete |
| Connection lost | the first few results | Drop connection | Its error state |

### Good to know

- Recorded timing needs a request made with `fetch`. Responses read with
  `XMLHttpRequest` replay at the default 300 ms per line.
- A real stream appears in the Log when it ends, not while it is open.
- HAR, cURL and Postman imports detect NDJSON. OpenAPI imports do not: switch
  the body type to **NDJSON stream** after importing.
- Older Hammock versions cannot import a file that contains a stream mock.
- Server-sent events (`EventSource`) and WebSocket are not supported.

## Match conditions

Open a variant's **Match when** section and click **Add condition** or **Add
group**. Conditions combine with **AND** or **OR**, can be nested up to three
levels, and an empty group matches every request.

| Source | Reads from | Notes |
|---|---|---|
| **Method** | Request method | e.g. `POST` |
| **Header** | Request header | Header names are case-insensitive |
| **Cookie** | `document.cookie` | JavaScript-readable cookies only; `HttpOnly` cookies are invisible |
| **Body JSON** | Request JSON body | Key is a path such as `user.email`, `items[0].id` or `items[*].id` |
| **Body form** | Form or URL-encoded body | Key is the field name |
| **Body text** | Raw text body | No key |
| **Hit count** | Resolved hits for this endpoint before this request | First request sees `0` |

Body sources appear only when the endpoint method is not `GET` or `HEAD`.

Operators are **equals**, **does not equal**, **contains**, **does not
contain**, **starts with**, **ends with**, **matches regex**, **exists**,
**does not exist**, **is one of** (comma-separated values), **matches JSON
schema** (Body JSON), and **is greater than**, **is at least**, **is less
than**, **is at most** (Body JSON and Hit count). Text comparisons can be
case-sensitive. In Body JSON, non-string values compare as their JSON text,
except numeric numeric operators compare numbers; a missing path is "does not
exist". Condition values may use `{{variable}}` placeholders.

Example: answer `409` when a `POST` order has `body.quantity` at least `5`.
Add a variant with response status `409`, open **Match when**, add a condition
with source **Body JSON**, key `quantity`, operator **is at least**, value `5`.

![Hammock match rules editor with notes on AND/OR and rule sources](../branding/guides/conditions.png)

## URL patterns

**Path matching** (the default) templates the pattern with variables first,
then matches:

| Pattern | Matches |
|---|---|
| `{{baseUrl}}/api/products` | Same scheme and host as `baseUrl`, then path `/api/products` |
| `/api/products` | Path `/api/products` on any origin |
| `/api/products/:id` | One segment captured as path param `id`; usable as `{{request.params.id}}` |
| `/api/*/items` | One segment for `*` |
| `/api/**` | Zero or more segments; `**` only allowed as the last token |
| `/api/products?page=1` | Path plus exactly the query pairs given (order ignored) |
| `/api/products?` | Path with no query parameters |
| `/api/products?page=1&*` | Requires `page=1`; extra query pairs allowed |
| `/api/products?*` | Any query string |

No `?` in the pattern means the request query is ignored. In a query pattern,
keys and values are case-sensitive, repeated keys are allowed, and decoded
values compare as a multiset (`a%20b`, `a+b` and `a b` are equal). Trailing
slashes and URL hashes are ignored.

**Regex matching:** turn on **Regex** in endpoint detail. The pattern is
compiled with `new RegExp(pattern)` and tested against the full request URL,
including the query string. Named groups become path params. An invalid regex
is shown on the endpoint and that endpoint is skipped until fixed.

**Multiple matches:** the most specific endpoint wins: exact method over
`ANY`, then absolute path over path-only over regex, then more literal
segments, fewer `:param`/`*` segments, no `**`, more query pairs, and a closed
query. Ties go to the earlier group, then the earlier endpoint.

## Variables and templating

Variables exist in three scopes. When the same key appears more than once,
the more specific scope wins: **environment** > **group** > **global**.
Manage them in the **Variables** tab. Keys must be unique within a scope;
untick a row to disable it. `baseUrl` is the environment variable edited as
**Base URL** in **Group** → **Environments**; use `{{baseUrl}}` in endpoint
URLs and switch environments from the top bar.

Placeholders use `{{name}}` syntax (whitespace inside the braces is allowed).
Values resolve in this order:

1. **Request references** (response headers/bodies only):
   `{{request.method}}`, `{{request.url}}`, `{{request.path}}`,
   `{{request.params.<name>}}`, `{{request.query.<name>}}`,
   `{{request.headers.<lower-case-name>}}`, `{{request.cookies.<name>}}`,
   `{{request.body}}`, and `{{request.body.<json.path>}}` (or a form field
   name). Example: `"{{request.body.user.name}}"` stays a JSON string, while
   `{{request.body.items[0].price}}` without quotes inserts the value.
2. **Built-ins:** `{{$uuid}}`, `{{$timestamp}}` (epoch milliseconds),
   `{{$isoDate}}`, `{{$randomInt}}` (`0`–`1000`),
   `{{$randomInt <min> <max>}}` (inclusive), `{{$randomFloat}}` (`0`–`1`),
   `{{$randomBoolean}}`, `{{$randomItem a,b,c}}`.
3. **Variables:** environment, then group, then global.

URL patterns are templated with variables only when the ruleset is compiled:
request references and built-ins do not work in URLs. Response headers and
bodies are templated per request with all three placeholder kinds. Condition
values are templated with variables only. Unknown placeholders are left
unchanged. Values in key-value editors that look like secrets (`token`,
`secret`, `password`, `authorization`) are masked until focused.

## Request log

The **Log** tab shows requests for the current tab. Use the outcome filter
(**All outcomes**, **Mocked**, **Passthrough**, **Unmatched**) and the filter
box to narrow the list. Click an entry to see request and response headers,
bodies, status and duration.

- **Mocked** means Hammock answered. **Passthrough** means a variant chose the
  real network. **Unmatched** means no endpoint matched and the real server
  answered.
- **Unmatched requests are captured only while the Log tab is open.** Open
  **Log**, then reload or trigger the request. Mocked and passthrough requests
  are always captured.
- Click **Mock this** on an unmatched or passthrough request, choose a group
  and click **Add mock**. Hammock creates an endpoint matching that request
  (including its query), or adds a variant when the same method and URL
  already exist. The URL uses `{{baseUrl}}` when the request origin matches
  the group's active environment; otherwise it uses the full origin. An
  NDJSON response becomes a [stream](#streaming-responses-ndjson).
- **Clear** empties the log. Up to 200 entries are kept per tab; they are
  dropped when the tab closes. Text bodies are truncated to 64 KB (request)
  and 1 MB (response).
- The toolbar badge counts mocked hits in the current tab; endpoint rows show
  lifetime hits and briefly flash on a hit. **Group menu** → **Reset counters**
  clears the totals.

![Hammock request log with notes on unmatched and mocked requests](../branding/guides/request-log.png)

## Import and export

Open **Import** from the group menu. Choose a format and a source:

| Format | Accepts |
|---|---|
| **OpenAPI / Swagger** | OpenAPI 3.x or Swagger 2.0, JSON or YAML, from a file, paste or URL |
| **Postman** | Collection v2.1 JSON; Postman environment JSON |
| **cURL** | A bash "Copy as cURL" command pasted from Chrome or Firefox |
| **HAR** | A HAR 1.2 export from DevTools |
| **Hammock JSON** | A group exported from Hammock |

Hammock previews the parsed endpoints, environments, variables and warnings.
Untick endpoints you do not want, then import into a new group or an existing
group. When an imported endpoint has the same method and URL as one already in
the target, choose **Merge variants**, **Replace** or **Skip** per conflict.

For a cURL command you can also tick **Capture real response** to fetch the
real response and use it as the mock, and **Match the request body** when a
body condition should distinguish requests. Importing from a URL requires
permission for that host.

**Export:** group menu → **Export group** downloads `hammock-<group>.json`
with that group's endpoints, variants, variables and environments. Import it
to share or restore mocks. Export groups before uninstalling the extension or
removing it from Chrome: uninstalling deletes Hammock's stored mocks.

## Test a request

Click the flask icon **Test a request** in the top bar. Enter the **Page
URL** (it defaults to the selected group's first site; this decides which
groups apply), method, request URL, headers and body. Hammock shows which
group, endpoint and variant would answer, the reason and condition trace, and
the rendered response. Nothing is sent to a server. If no endpoint matches,
it lists the nearest candidates and tells you when no endpoint with that
method applies to the page.

Use it to debug mismatched URLs, disabled endpoints, site scoping and
conditional variants before touching your app.

![Hammock Test a request screen with a matched endpoint and variant](../branding/guides/test-request.png)

## AI agents (MCP)

Hammock optionally exposes your mocks to local AI agents (Claude Code, Codex,
Cursor, VS Code, opencode and other MCP clients). Agent access is **off by
default** and works only while Chrome or Edge with Hammock is open.

1. Run the local server (Node 22). From a Hammock checkout, run `pnpm build`
   and then `pnpm mcp`; or download `hammock-mcp.mjs` from the
   [download page](https://usehammock.netlify.app/download/#mcp) and run
   `node hammock-mcp.mjs`. It listens on `127.0.0.1:17345` by default.
2. In Hammock, click **Agent** in the top bar and turn on **Allow agents to
   connect**. The dialog shows the connection status and MCP URL
   (`http://127.0.0.1:17345/mcp`) with a copy button.
3. Add that URL to your MCP client as an HTTP server. For Claude Code:
   `claude mcp add --transport http hammock http://127.0.0.1:17345/mcp`.
   Other clients take the same URL; exact configs for Codex, Cursor, VS Code
   and opencode are in the
   [README](https://github.com/surdarmaputra/hammock-browser-extension#client-config).

Agents can list and edit groups, endpoints, variants, environments and
variables, turn mocks on or off, and move endpoints. Deletions always require
a preview and your explicit confirmation. An agent cannot grant permission
for a new site: add the site in **Group** → **Sites** yourself, because Chrome
needs your click. The server binds to `127.0.0.1` only; turn agent access off
when you are not using it.

![Hammock Agent access dialog with notes on the switch, status and MCP URL](../branding/guides/agent-access.png)

## Limits and privacy

- Hammock intercepts only page `fetch` and `XMLHttpRequest` calls. It does
  not intercept service-worker requests, page navigations, images, scripts,
  stylesheets, `navigator.sendBeacon`, WebSocket or EventSource.
- `HttpOnly` cookies cannot be read by cookie conditions.
- It does not modify real responses (use **Passthrough** to let them through
  unchanged). There is no JavaScript response function; use templates and
  samples instead.
- Mocks, preferences, hit totals, agent settings and per-tab logs stay on your
  device (`chrome.storage.local` / `chrome.storage.session`). There is no
  account, analytics, telemetry or sync. See the
  [privacy policy](https://usehammock.netlify.app/privacy).
- Sites other than `localhost` and `127.0.0.1` require your permission per
  host. Uninstalling the extension removes its stored data.

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| Request is not mocked and not in the Log | The page's site is not in the selected group. **Group** → **Sites** → add the scheme and host (for example `http://127.0.0.1:5173`), accept the permission prompt if shown, then reload the page. |
| Nothing is mocked on any site | Master switch off, group switch off, or endpoint disabled. Check **Hammock**, the group switch, and the endpoint switch; the badge shows `off` when the master switch is off. |
| Log is empty after opening it | Unmatched requests are captured only while **Log** is open. Open **Log** first, then reload or trigger the request. Also confirm the site is added and the request uses `fetch`/XHR. |
| Request is logged as **Unmatched** | No endpoint matched. Check method (`ANY` matches all), URL origin and query rules, or use **Test a request** to see the nearest candidates. |
| Wrong variant answers | A conditional variant may pass first. Check **Match when** order, then the endpoint's selection mode and active variant. **Test a request** shows the reason and trace. |
| Page keeps loading on a stream mock | The stream is waiting for you or set to stay open. Click **Next line** or **Send the rest and close** in the bar at the bottom of Hammock, or change **Playback** and **After the last line**. |
| Page shows the old response after editing | Reload the page or re-trigger the request; endpoint changes apply to new requests. |
| Extension changes do not apply | Reload the Hammock card in `chrome://extensions`, then reload the page. |
| Imported curl/Postman/OpenAPI mock does not match | Check the resolved URL preview in endpoint detail; imported URLs may include `{{baseUrl}}` or an origin you are not running on. Use a path-only pattern or update **Base URL** / the environment. |
| Agent reports Hammock is not connected | Turn on **Allow agents to connect** in **Agent access**, keep the browser open, and make sure the server's port matches the dialog. The dialog's **Status** shows **Connected** once connected. |
| Toolbar badge shows `off` | The **Hammock** master switch is off. |
| Need to reset counts | Group menu → **Reset counters**. |
| Need every mock gone | Delete the group from the group menu, or uninstall the extension (export groups first). |

## Getting help

- Website: [usehammock.netlify.app](https://usehammock.netlify.app/)
- Install and checksums: [usehammock.netlify.app/download/](https://usehammock.netlify.app/download/)
- Source, issue tracker and full MCP reference:
  [github.com/surdarmaputra/hammock-browser-extension](https://github.com/surdarmaputra/hammock-browser-extension)
- Report a problem: [GitHub issues](https://github.com/surdarmaputra/hammock-browser-extension/issues)
