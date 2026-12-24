---
name: Hammock
status: v1 spec
scope: Chrome and Edge (Manifest V3), REST over fetch and XMLHttpRequest, local only
---

# Hammock: product and technical spec

Hammock is a browser extension that answers a page's REST API requests with
mocked responses. It runs entirely in the browser. There is no backend, no
account and no sync.

This file is the single source of truth for contracts shared across issues.
Briefs cite sections by number (for example "SPEC §4.2"). When an
implementation has to deviate, update this file in the same PR.

## 1. Scope

### 1.1 In v1

- Groups (one per project or app) scoped to sites, each with environments and
  variables. `baseUrl` is an environment variable.
- Endpoints (method + URL pattern), each with several variants, a per-endpoint
  on/off toggle and an active-variant switcher.
- Variant responses: mock, passthrough (real network) or failure (network
  error, timeout, abort).
- NDJSON stream mocks: line by line with delays, live pause and step, and a
  choice of how the stream ends.
- Conditions on variants: method, path params, query, headers, cookies, request
  body (JSON path, form, raw text) and hit count, combined with nested AND/OR.
- Variables in three scopes (global, group, environment), built-in dynamic
  values and references to the incoming request.
- Hit counters, toolbar badge, hit flash in the UI, structured logs in the
  page's DevTools console.
- Import from cURL, Postman Collection v2.1 (plus Postman environments),
  OpenAPI 3.x / Swagger 2.0, HAR, and Hammock's own JSON. Export to Hammock
  JSON.
- Request log of the current tab with "Mock this".
- Test-a-request preview inside the extension.

### 1.2 Not in v1

Firefox, GraphQL operation matching, modifying real responses, JavaScript
response functions, team sync, the `chrome.debugger` high-fidelity mode,
WebSocket and server-sent events, a DevTools panel (v1 ships as a local
unpacked build, see README "Install locally").

### 1.3 Known limits (document in README)

Only page `fetch` and `XMLHttpRequest` are intercepted. Requests from service
workers, navigations, `<img>`/`<script>`/`<link>` loads, `navigator.sendBeacon`,
WebSocket and EventSource pass through untouched. `HttpOnly` cookies are not
visible to cookie conditions.

## 2. Architecture

### 2.1 Stack

| Concern | Choice |
|---|---|
| Package manager | pnpm |
| Extension framework | WXT (Vite), `srcDir: "src"` |
| UI | React 19, TypeScript strict, Tailwind CSS v4 with tokens from `DESIGN.md` |
| Headless components | Radix UI primitives (`radix-ui`), styled in-repo. No shadcn/ui default theme. |
| Icons | `lucide-react` |
| Code editor | CodeMirror 6 (`@uiw/react-codemirror`, `@codemirror/lang-json`) |
| Validation | `zod` v4 |
| IDs | `nanoid` |
| UI state | `zustand` store hydrated from storage (SPEC §2.5) |
| Routing | `wouter` with hash location |
| Unit tests | Vitest (+ `@testing-library/react` only for real UI behavior) |
| E2E | Playwright with Chromium loading the built extension |

### 2.2 Runtime contexts

```
src/entrypoints/
  background.ts               service worker: script registration, hit counters, badge, request log
  interceptor.content.ts      MAIN world, document_start, allFrames, registration: "runtime"
  bridge.content.ts           ISOLATED world, document_start, allFrames, registration: "runtime"
  sidepanel/                  main workspace (React)
  dashboard/                  same app as sidepanel, full-tab layout (React)
```

Data flow:

1. UI pages call pure operations in `src/core/ops/` (through the store),
   which persist through `src/storage/state-repo.ts` (`chrome.storage.local`).
2. The **bridge** reads state at `document_start`, compiles a ruleset for
   `location.href` with `compileRuleset` (SPEC §4.4), and posts it to the
   interceptor. It recompiles and re-posts on `chrome.storage.onChanged`.
   The background is not on this path: no service-worker wake-up latency.
3. The **interceptor** replaces `window.fetch` and `window.XMLHttpRequest`
   synchronously at `document_start`, resolves each request against the latest
   ruleset (SPEC §4.5) and answers or passes through.
4. The interceptor posts `hit` and `request` events to the bridge, which
   forwards them to the background over a `chrome.runtime` port.
5. The background updates counters (SPEC §8), the badge and the request log.

Diagrams: `docs/ARCHITECTURE.md`

### 2.3 Script registration and permissions

- Manifest permissions: `storage`, `unlimitedStorage`, `scripting`,
  `sidePanel`, `alarms` (agent reconnect, SPEC §12.3).
- `host_permissions`: `http://localhost/*`, `http://127.0.0.1/*`,
  `https://localhost/*`, `https://127.0.0.1/*` (match patterns ignore ports,
  so every local dev server works with no prompt).
- `optional_host_permissions`: `<all_urls>`. Adding any other site to a group
  calls `chrome.permissions.request({ origins: [pattern] })` from the click
  handler (user gesture required).
- The background calls `chrome.scripting.registerContentScripts` for both
  content scripts with `matches` = the union of `sites` of enabled groups that
  are covered by granted permissions, `runAt: "document_start"`,
  `allFrames: true`, `persistAcrossSessions: true`. It re-syncs on
  `runtime.onInstalled`, `runtime.onStartup`, state changes touching group
  `sites`/`enabled`, and `permissions.onAdded`/`onRemoved`. Script ids:
  `hammock-interceptor`, `hammock-bridge`.
- When `settings.enabled` is false the bridge posts an empty ruleset; scripts
  stay registered so re-enabling needs no reload.

### 2.4 Messaging contracts (`src/runtime/messages.ts`)

Page <-> bridge uses `window.postMessage(msg, location.origin)` where every
message has `source: "hammock"`. Receivers ignore events where
`event.source !== window` or `msg.source !== "hammock"`.

```ts
type PageMessage =
  | { source: "hammock"; type: "ruleset"; ruleset: CompiledRuleset }      // bridge -> interceptor
  | { source: "hammock"; type: "hit"; hit: HitEvent }                      // interceptor -> bridge
  | { source: "hammock"; type: "request"; entry: RequestLogEntry }         // interceptor -> bridge
  | { source: "hammock"; type: "log-active"; active: boolean }             // bridge -> interceptor
  | { source: "hammock"; type: "stream"; stream: OpenStream }              // interceptor -> bridge (§7.4)
  | { source: "hammock"; type: "stream-end"; id: string }                  // interceptor -> bridge
  | { source: "hammock"; type: "stream-control"; id: string; action: StreamAction }; // bridge -> interceptor

// bridge -> background over chrome.runtime.connect({ name: "hammock-tab" })
type PortMessage =
  | { type: "hit"; hit: HitEvent }
  | { type: "request"; entry: RequestLogEntry }
  | { type: "stream"; stream: OpenStream }
  | { type: "stream-end"; id: string };

// background -> bridge over the same port
type BackgroundPortMessage =
  | { type: "log"; active: boolean }
  | { type: "stream-control"; id: string; action: StreamAction };

// Hammock UI -> background (chrome.runtime.sendMessage)
type LogControlMessage =
  | { type: "hammock:log-watch"; tabId: number; active: boolean }
  | { type: "hammock:log-clear"; tabId: number };
type StreamControlMessage =
  { type: "hammock:stream-control"; tabId: number; id: string; action: StreamAction };

interface HitEvent {
  groupId: string; endpointId: string; variantId: string;
  method: string; url: string; status: number | null;   // null for failure variants
  durationMs: number; at: number;                       // epoch ms
}
```

`RequestLogEntry` is defined in SPEC §8.3.

### 2.5 Storage layout

| Area | Key | Value | Writer |
|---|---|---|---|
| `local` | `hammock:state` | `HammockState` (SPEC §3) | UI via `updateState` |
| `local` | `hammock:hits` | `HitTotals` (SPEC §8.1) | background |
| `session` | `hammock:tab-hits:<tabId>` | `HitTotals` for that tab since last navigation | background |
| `session` | `hammock:log:<tabId>` | `RequestLogEntry[]`, newest last, max 200 | background |
| `session` | `hammock:streams` | open NDJSON mocks of all tabs (SPEC §7.4) | background |
| `session` | `hammock:ui:selected-group` | selected group id | UI |
| `local` | `hammock:agent` | `AgentSettings` (SPEC §12.3) | UI |
| `session` | `hammock:agent:status` | `AgentStatus` (SPEC §12.3) | background agent client |

`src/storage/state-repo.ts` exports:

```ts
loadState(): Promise<HammockState>                         // runs migrate(); returns defaults when empty
loadStateWithRecovery(): Promise<{ state: HammockState; recovered: boolean }>  // loadState plus the migration outcome, for the recovery notice
updateState(fn: (draft: HammockState) => void): Promise<HammockState>  // read, apply (immer-style via structuredClone), validate, write
subscribeState(cb: (s: HammockState) => void): () => void  // chrome.storage.onChanged
```

## 3. Data model (`src/core/model.ts`)

Every type has a matching zod schema (`HammockStateSchema`, ...). Types are
`z.infer` of the schemas. IDs are `nanoid()` strings.

```ts
type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";

interface HammockState {
  schemaVersion: 1;
  settings: { enabled: boolean; logLevel: "off" | "hits" | "verbose" };
  globalVariables: Variable[];
  groups: Group[];
}

interface Variable { id: string; key: string; value: string; enabled: boolean }

interface Group {
  id: string;
  name: string;
  enabled: boolean;
  sites: string[];                  // Chrome match patterns, e.g. "http://localhost/*", "https://staging.acme.dev/*"
  variables: Variable[];
  environments: Environment[];
  activeEnvironmentId: string | null;
  endpoints: Endpoint[];            // array order breaks specificity ties (SPEC §4.3)
  createdAt: number;
  updatedAt: number;
}

interface Environment { id: string; name: string; variables: Variable[] }

interface Endpoint {
  id: string;
  name: string;                     // optional label, "" allowed
  enabled: boolean;
  method: HttpMethod | "ANY";
  url: string;                      // pattern, SPEC §4.1
  urlMatch: "path" | "regex";
  tags: string[];                   // Postman folders / OpenAPI tags
  selection: "active" | "sequence" | "random";
  activeVariantId: string;          // must reference a variant in `variants`
  variants: Variant[];              // at least one
}

interface Variant {
  id: string;
  name: string;
  conditions: ConditionGroup | null;   // SPEC §6
  response: VariantResponse;
}

type VariantResponse =
  | { kind: "mock"; status: number; statusText: string; headers: Header[]; body: Body; delay: Delay }
  | { kind: "passthrough"; delay: Delay }
  | { kind: "failure"; failure: "network-error" | "timeout" | "abort"; delay: Delay };

interface Header { id: string; key: string; value: string; enabled: boolean }

type Body =
  | { type: "json" | "text" | "html" | "xml"; content: string }   // content may contain {{templates}}
  | { type: "binary"; base64: string; mimeType: string; fileName: string }
  | { type: "ndjson";                                                // §3.2
      lines: { text: string; delayMs: number | null }[];             // null = interval
      interval: Delay; playback: "auto" | "manual"; end: "close" | "error" | "open" }
  | { type: "empty" };

type Delay =
  | { mode: "none" }
  | { mode: "fixed"; ms: number }
  | { mode: "range"; minMs: number; maxMs: number };
```

Defaults (`src/core/defaults.ts`): `createGroup(name)`, `createEndpoint(partial)`,
`createVariant(name)` return valid objects. A new variant is
`{ kind: "mock", status: 200, statusText: "", headers: [], body: { type: "json", content: "{}" }, delay: { mode: "none" } }`.

`statusText: ""` means "use the standard reason phrase for `status`".
If no enabled `content-type` header exists, the runtime sets one from
`body.type`: json `application/json`, text `text/plain`, html `text/html`,
xml `application/xml`, binary `mimeType`, ndjson `application/x-ndjson`.

### 3.1 Migration (`src/core/migrate.ts`)

`migrate(raw: unknown): { state: HammockState; recovered: boolean }`.
Empty storage returns the default state. A known older `schemaVersion` is
upgraded step by step. Data that fails validation is copied to
`hammock:state:corrupt-<epochMs>` by the repo, the default state is returned
with `recovered: true`, and the UI shows a one-line notice. Never drop data
silently.

### 3.2 NDJSON bodies (`src/core/ndjson.ts`)

An `ndjson` body is a list of lines that Hammock sends one at a time. Only
`lines[].text` is required; the schema fills `delayMs: null`,
`interval: { mode: "fixed", ms: 300 }`, `playback: "auto"` and `end: "close"`.
A line may contain `{{templates}}`. Blank lines are never stored.

Text counts as NDJSON when the content type says so (`x-ndjson`, `jsonl`,
`stream+json` and similar) or when it has at least two lines that are each a
JSON object or array. The same check is used by "Mock this", HAR, cURL and
Postman imports, the new endpoint dialog and the body editor.

This type was added without a `schemaVersion` change: existing data stays
valid. A Hammock version from before it cannot read a state or an export that
contains an `ndjson` body.

## 4. Matching and resolution

### 4.1 URL patterns (`src/core/match/url.ts`)

`urlMatch: "path"`:

- The pattern is templated first (SPEC §5, variables only, no request refs).
- Absolute pattern (`https://api.acme.dev/users/:id`, `{{baseUrl}}/users/:id`):
  origin must match exactly, then the path is matched.
- Path-only pattern (`/users/:id`): matches any origin.
- Path tokens: `:name` matches one segment and captures it as a path param;
  `*` matches one segment; `**` matches zero or more segments (only as the last
  token). Literal segments compare case-sensitively. A trailing slash is
  ignored on both sides.
- A `?` starts a query pattern; no `?` means the request query is ignored, so
  existing patterns keep matching as before. The hash is always ignored.
- Query pairs are decoded with `URLSearchParams` and compared as a multiset, so
  order is irrelevant and `a%20b`, `a+b` and `a b` are equal. Keys and values
  are case-sensitive; repeated keys are allowed.
- Closed query (`?level=PROVINCE`, `?`): the request query must hold exactly
  those pairs. An extra or missing pair fails the match; `?` matches only
  requests without query params.
- A trailing `*` (`?level=PROVINCE*`, `?level=PROVINCE&*`) opens the pattern:
  every pattern pair must be present and extra request pairs are allowed.
  `?*` accepts any query.
- The query never produces path params, and `{{var}}` templating applies to the
  whole pattern, query included.

`urlMatch: "regex"`: `new RegExp(pattern)` tested against the full request URL
(including query). Named groups become path params.

### 4.2 Request normalisation

The interceptor resolves every request URL against `location.href` before
matching (`new URL(input, location.href)`), so `fetch("/api/users")` and
`fetch("http://localhost:3000/api/users")` match the same patterns. Methods
are upper-cased.

### 4.3 Specificity

When several enabled endpoints match, the winner is the highest specificity,
then the earlier group (state order), then the earlier endpoint in its group.

Specificity score, compared lexicographically:

1. method: exact method beats `ANY`
2. pattern kind: absolute path > path-only > regex
3. number of literal segments (more wins)
4. number of `:param`/`*` segments (fewer wins)
5. `**` present (absent wins)
6. number of pattern query pairs (more wins; no query counts as 0)
7. closed query (a pattern without `?` counts as open)

### 4.4 Compiled ruleset (`src/core/compile.ts`)

```ts
compileRuleset(state: HammockState, pageUrl: string): CompiledRuleset

interface CompiledRuleset {
  enabled: boolean;                  // settings.enabled
  logLevel: "off" | "hits" | "verbose";
  endpoints: CompiledEndpoint[];     // sorted by SPEC §4.3, highest first
  issues: { groupId: string; endpointId: string; message: string }[];  // e.g. invalid regex; shown by the UI
}

interface CompiledEndpoint {
  groupId: string; groupName: string;
  endpointId: string; endpointName: string;
  method: HttpMethod | "ANY";
  matcher:
    | { kind: "path"; origin: string | null; segments: string[];
        // decoded pattern query, null when the pattern has no `?`
        query: { params: [string, string][]; open: boolean } | null }
    | { kind: "regex"; source: string; flags: string };
  selection: Endpoint["selection"];
  activeVariantId: string;
  variants: Variant[];
  variables: Record<string, string>; // merged global < group < active environment, enabled only
}
```

Only enabled groups whose `sites` match `pageUrl` and their enabled endpoints
are included. The ruleset must survive `structuredClone` (no RegExp or
functions). Endpoints with an invalid regex are left out and listed in
`issues`; nothing throws at runtime.

### 4.5 Resolution (`src/core/match/resolve.ts`)

```ts
resolveRequest(ruleset: CompiledRuleset, req: MockRequest, ctx: { hitCount(endpointId: string): number; random(): number }): Resolution

interface MockRequest {                         // not RequestInfo: that name is a DOM global
  method: string; url: string;                  // absolute, normalised (SPEC §4.2)
  headers: Record<string, string>;              // lower-cased keys
  cookies: Record<string, string>;              // document.cookie
  body: RequestBody;
}
type RequestBody =
  | { kind: "none" }
  | { kind: "json"; value: unknown; raw: string }
  | { kind: "form"; fields: Record<string, string | string[]> }   // FormData and x-www-form-urlencoded
  | { kind: "text"; raw: string }
  | { kind: "binary" };

type Resolution =
  | { kind: "none" }                                                              // no endpoint matched: real network
  | { kind: "variant"; endpoint: CompiledEndpoint; variant: Variant; params: Record<string, string>; reason: string };
```

Steps:

1. If `ruleset.enabled` is false, return `none`.
2. Take the first endpoint (already sorted) whose method and URL match.
   None: return `none`.
3. Check variants that have non-null `conditions` in array order; the first
   whose conditions pass (SPEC §6) wins.
4. Otherwise use `selection`:
   - `active`: the variant with `activeVariantId`.
   - `sequence`: unconditional variants in order, index `hitCount % n`.
   - `random`: unconditional variants, index `floor(random() * n)`.
   - If `sequence`/`random` has no unconditional variant, fall back to `active`.
5. `reason` is a short human string used by logs and the test preview, e.g.
   `conditions matched: body.type = "premium"` or `active variant`.

`hitCount` is the number of resolved hits for the endpoint in the current page
lifetime (the interceptor keeps it; resets on reload). A `passthrough` variant
is a resolution like any other: it counts as a hit and the runtime sends the
request to the real network.

## 5. Variables and templating (`src/core/template.ts`)

Syntax: `{{name}}`, whitespace inside braces allowed.

Resolution order (first found wins):

1. request references: `{{request.method}}`, `{{request.url}}`,
   `{{request.path}}`, `{{request.params.<name>}}`, `{{request.query.<name>}}`,
   `{{request.headers.<lower-case-name>}}`, `{{request.cookies.<name>}}`,
   `{{request.body}}` (raw), `{{request.body.<json.path>}}` (SPEC §6.2 paths;
   for form bodies, the field name)
2. built-ins: `{{$uuid}}`, `{{$timestamp}}` (epoch ms), `{{$isoDate}}`,
   `{{$randomInt}}` (0..1000), `{{$randomInt <min> <max>}}`,
   `{{$randomFloat}}`, `{{$randomBoolean}}`, `{{$randomItem a,b,c}}`
3. environment variables, then group variables, then global variables
   (already merged into `CompiledEndpoint.variables`).

Substitution is textual. Objects and arrays are inserted as JSON; strings are
inserted raw (so `"{{request.body.name}}"` stays a JSON string and
`{{request.body.count}}` without quotes inserts a number). Unknown names are
left unchanged and reported in verbose logs. URLs (SPEC §4.1) are templated at
compile time with variables only. Headers and bodies of `mock` responses are
templated per request.

## 6. Conditions (`src/core/conditions.ts`)

### 6.1 Shape

```ts
interface ConditionGroup { id: string; op: "and" | "or"; items: Array<Condition | ConditionGroup> }

interface Condition {
  id: string;
  source: "method" | "path-param" | "query" | "header" | "cookie" | "body-json" | "body-form" | "body-text" | "hit-count";
  key: string;                // param/query/header/cookie/form name, JSON path for body-json; "" for method, body-text, hit-count
  operator: "equals" | "not-equals" | "contains" | "not-contains" | "starts-with" | "ends-with"
          | "regex" | "exists" | "not-exists" | "gt" | "gte" | "lt" | "lte" | "in" | "json-schema";
  value: string;              // templated with variables before comparison; "in" = comma-separated list; json-schema = JSON text
  caseSensitive: boolean;     // string operators only
}
```

An empty group passes. `evaluate(group, req, params, hitCount)` returns
`{ pass: boolean; trace: string[] }`; the trace feeds `reason` and the test
preview. The engine still evaluates `query` and `path-param` conditions, so
stored and imported ones keep working, but the variant editor does not offer
those sources: the URL pattern matches the query (SPEC §4.1). It also offers
`body-json`, `body-form` and `body-text` only for methods other than `GET` and
`HEAD`. A stored condition whose source the method hides stays visible so it
can be changed or removed.

### 6.2 Semantics

- `header` keys compare lower-cased. Repeated query keys: the condition passes
  if any value passes (`not-*` operators: if no value fails).
- `body-json` paths: `user.email`, `items[0].id`, `items[*].id` (any element).
  A missing path is "not exists". Non-string values are compared as their JSON
  text, except `gt/gte/lt/lte` which compare numbers (non-numbers fail).
- `json-schema` validates the value at `key` (or the whole body when `key` is
  "") against the schema. Use a small validator that is CSP-safe (no
  `new Function`): `@cfworker/json-schema`.
- `hit-count` compares the endpoint's hit count before this request
  (first request sees 0).
- `regex` invalid pattern: the condition fails and the trace says why.

## 7. Responses and runtime fidelity (`src/runtime/interceptor/`)

### 7.1 fetch

- `mock`: wait for the delay, render templates, return
  `new Response(body, { status, statusText, headers })`, then define
  `url` (request URL), `redirected: false` and `type: "basic"` on the instance
  with `Object.defineProperty`. Status 204, 205 and 304 get a null body.
- `passthrough`: wait for the delay, then call the original `fetch`.
- `failure`: `network-error` rejects with `new TypeError("Failed to fetch")`;
  `timeout` never settles unless aborted; `abort` rejects with
  `new DOMException("The user aborted a request.", "AbortError")`.
- `AbortSignal` (from `init.signal` or a `Request`) aborts pending delays and
  rejects with the signal's reason (`AbortError` DOMException by default).
- Request bodies are read without consuming the caller's `Request`
  (`request.clone()`).
- The patched `fetch` keeps `name` and `length` of the original and
  `toString()` returns the native string, so libraries that sniff it work.

### 7.2 XMLHttpRequest

The patched class extends the original. For matched requests it never opens a
real connection and emulates, in order: `readystatechange` (2),
`readystatechange` (3), `progress`, `readystatechange` (4), `load` (or
`error`/`timeout`/`abort`), `loadend`, preceded by the matching `upload`
events when a body was sent. It supports `responseType` `""`,
`"text"`, `"json"`, `"arraybuffer"`, `"blob"`, `"document"`, plus
`getResponseHeader`, `getAllResponseHeaders`, `responseURL`, `timeout`,
`withCredentials`, `abort()` and `overrideMimeType`. `failure: "timeout"`
fires `timeout` only when `xhr.timeout > 0`; otherwise it stays pending like
fetch. Unmatched and passthrough requests use the real implementation
untouched (same `open`/`send` arguments, same listeners).

### 7.3 Ready gate

Requests made before the first ruleset arrives wait for it, up to 1000 ms.
After that they pass through and a single `console.warn` explains why.

### 7.4 NDJSON streams (`src/runtime/interceptor/stream.ts`)

After the variant delay the response starts (status and headers), then each
line is sent as its own chunk, ending in `\n`, after `delayMs` or `interval`.
Templates render when the line is sent. `playback: "manual"` holds every line
until the user sends it. After the last line `end` applies:

- `close`: the response completes.
- `error`: the connection drops. `reader.read()` rejects with
  `TypeError("network error")` once the page has read the lines already sent;
  XHR fires `error`.
- `open`: nothing more happens until the page aborts or the user ends it.

Aborting (`AbortSignal`, `reader.cancel()`, `xhr.abort()`, `xhr.timeout`)
stops the stream. XHR stays in `readyState` 3 and fires `readystatechange` and
`progress` per line, with the partial text in `responseText`. The hit is
counted when the response starts; the log entry is written when the stream
ends, or when a stream that stays open has sent its last line.

While a stream is open the interceptor posts `stream` with
`{ id, endpointId, method, url, sent, total, paused }`, and `stream-end` when
it is over. The background keeps the open streams of all tabs in
`session:hammock:streams` and drops a document's streams when its port
disconnects. The stream bar (§10) sends `hammock:stream-control` with `pause`,
`resume`, `next`, `finish` (send the rest, then close) or `drop`; the
background forwards it to the tab and the bridge to the page.

## 8. Hits, badge and logs

### 8.1 Counters

```ts
interface HitTotals {
  endpoints: Record<string, { count: number; lastHitAt: number; variants: Record<string, number> }>;
}
```

The background keeps lifetime totals in `local:hammock:hits` and per-tab
totals in `session:hammock:tab-hits:<tabId>`. Per-tab totals reset when the
top frame starts loading a new document (`tabs.onUpdated` with
`status: "loading"`). Writes are batched (at most one write per key per
250 ms). UI subscribes with `chrome.storage.onChanged`. Deleting an endpoint
deletes its totals. A "Reset counters" action clears both.

### 8.2 Badge

Badge text is the per-tab mocked hit count (`""` when 0, `"999+"` above 999),
background colour is the `accent` token. When `settings.enabled` is false the
badge shows `off` in the muted colour for every tab.

### 8.3 Console logs and request log

Console (in the page, from the interceptor), controlled by `logLevel`:

- `hits`: one `console.groupCollapsed` per mocked request:
  `%cHammock%c GET /api/users/42 -> 200 Empty list 120ms`
  (styled label in the accent colour; no emoji). Inside: group and endpoint
  names, variant, `reason`, request (method, URL, headers, body) and response
  (status, headers, body).
- `verbose`: also `console.debug` lines for passthrough variants and unmatched
  requests, and warnings for unknown template names.
- `off`: nothing.

Request log (`session:hammock:log:<tabId>`, newest last, max 200):

```ts
interface RequestLogEntry {
  id: string; at: number; method: string; url: string;
  requestHeaders: Record<string, string>; requestBody: string | null;     // text bodies only, truncated to 64 KB
  outcome: "mocked" | "passthrough" | "unmatched";
  groupId: string | null; endpointId: string | null; variantId: string | null;
  status: number | null; responseHeaders: Record<string, string>;
  responseBody: string | null;                                             // text bodies only, truncated to 1 MB
  lineOffsetsMs?: number[];                                                // real NDJSON read by fetch: ms from headers to each line
  durationMs: number;
}
```

Real responses (`passthrough`, `unmatched`) are read from a `clone()` so the
page is unaffected. `at` is when the request started. The Log view resolves
its tab from `?tab=<id>` or the active tab of its window, reads
`session:hammock:log:<tabId>` and subscribes to `chrome.storage.onChanged`.
While it is mounted it sends `hammock:log-watch` to the background, which
forwards `{ type: "log", active }` over every `hammock-tab` port; the bridge
relays that as `log-active`. Unmatched requests are captured only while that
flag is set, so idle tabs pay nothing for traffic Hammock does not mock. The
background drops the key when the tab closes; "Clear" sends
`hammock:log-clear`. Mocked and passthrough entries are always captured. A
write that exceeds the session storage quota keeps the newest half of the
entries and retries.

"Mock this" turns an NDJSON response into an `ndjson` body whose line delays
replay `lineOffsetsMs`; responses read by XHR have no offsets and use the
default interval.

"Mock this" builds the endpoint URL from the logged request including its
query: `{{baseUrl}}/path?query` when the request origin is the group's active
environment, otherwise `origin/path?query`. The mock therefore matches exactly
the logged request under the URL-pattern rules (SPEC §4.1).

## 9. Import and export (`src/core/importers/`)

Every importer is a pure function returning:

```ts
interface ImportResult {
  groupName: string;                  // suggested
  endpoints: Endpoint[];
  environments: Environment[];
  variables: Variable[];              // group scope
  warnings: string[];                 // human readable, shown in the preview
}
```

The import dialog (`src/ui/features/import/`) shows a preview: endpoints with
checkboxes, environments and variables, warnings. Target: a new group or an
existing one. An endpoint conflicts when the target group has the same method
and URL; per conflict the user picks `merge` (append variants, skip same-name
ones), `replace` or `skip`.

| Importer | Input | Mapping |
|---|---|---|
| `curl.ts` | pasted text (bash "Copy as cURL" from Chrome/Firefox, multi-line with `\`) | `-X`, `-H`, `-d`/`--data`/`--data-raw`/`--data-binary`/`--data-urlencode`, `-G`, `-u`, `-b`, `--url`, `--compressed` ignored. Origin becomes `{{baseUrl}}` with an environment holding it. Request body suggests a `body-json` condition (off by default). One variant `200 OK` with empty JSON body. |
| `postman.ts` | Collection v2.1 JSON; Environment JSON | Folders -> `tags`. Requests -> endpoints (`:var` path segments kept, `{{var}}` kept). Saved examples (`item.response[]`) -> variants (name, code, headers, body, body type from `_postman_previewlanguage` or content-type). Requests without examples get one `200` variant. Collection `variable[]` -> group variables. Environment file -> one environment. |
| `openapi.ts` | OpenAPI 3.0/3.1 or Swagger 2.0, JSON or YAML, file or URL | Parse with `yaml`, upgrade and dereference with `@scalar/openapi-parser`. Each operation -> endpoint (`{id}` -> `:id`, name = `summary` or `operationId`, tags kept). Each response code x named example -> variant; no example -> body from schema via `openapi-sampler`; `default` response -> `500`. `servers[]` -> environments with `baseUrl` (server variables substituted with defaults). |
| `har.ts` | HAR 1.2 JSON | XHR/fetch entries (`_resourceType` xhr/fetch, or JSON/text content type) -> endpoints grouped by method + path; each distinct status/body -> variant. |
| `hammock.ts` | `{ format: "hammock", version: 1, exportedAt, groups: Group[] }` | Validated with zod; IDs regenerated on import to avoid clashes. Export writes the same shape for the selected groups. |

The file picker accepts the format each importer declares: `.json` for
Hammock and Postman, `.har`/`.json` for HAR, and `.yaml`/`.yml`/`.json` for
OpenAPI / Swagger.

## 10. UI surfaces

Visual rules live in `DESIGN.md`. Structure:

- **Side panel** (`sidepanel/`, primary, ~360-500 px wide): opened by the
  toolbar icon. Header with the master switch first, then the group switcher
  and its on/off switch, environment switcher, test-request button, agent
  access button with a live connection dot, and a visible **Guide** link to
  the website user guide. The group switcher lists each
  group with its on/off state (off groups are muted; every row ends with On or
  Off), and separates creating a group from actions on the selected group.
  Views: Mocks
  (endpoint list -> endpoint detail), Log, Variables, Group settings. Endpoint
  detail reads top-down: name, method + URL row with enabled/regex options,
  variant tabs with the selection hint, then per variant: delay, match when,
  response.
- **Bulk endpoint actions**: the Mocks list's "Select" button turns rows into
  a checkbox selection. "Move to group…" appends the selected endpoints, in
  their current order, to the end of another group; ids, variants and
  conditions are kept. The dialog warns when the target already has the same
  method and URL pattern, or when a moved endpoint uses variables the target
  scopes do not define. "Enable"/"Disable" writes the same state to every
  selected endpoint in one save; the button names the action that changes the
  current selection, so a mixed selection enables. "Delete" asks for
  confirmation, then removes the selected endpoints and their variants in one
  save. Enable/disable keeps the selection; moving or deleting ends it.
- **Agent access** (dialog from the agent button in the side panel header):
  turns the `hammock-mcp` connection on or off, sets its port (1024-65535,
  validated inline), shows the live connection state and the MCP URL
  (`http://127.0.0.1:<port>/mcp`) with a copy button. The button's dot shows
  connected, waiting, or off without opening the dialog.
- **Dashboard** (`dashboard/`, full tab): the same views in a two-pane layout
  (list left, detail right) for bulk editing and imports. Opened from the side
  panel menu.
- **Stream bar** (footer of both layouts, only while a stream is open): one row
  per open NDJSON mock in any tab, with its progress and "Next line",
  play/pause, "Send the rest and close" and "Drop connection". The request
  opens its endpoint.
- **Test a request**: a form (method, URL, headers, body) that runs
  `compileRuleset` + `resolveRequest` + templating in the UI and shows the
  matched group, endpoint, variant, `reason`, condition trace and rendered
  response, or "No endpoint matches" with the nearest candidates.

Create dialogs prefill working defaults so one confirm is enough: group name
"Untitled group", environment name "Environment N" plus the active
environment's `baseUrl`, and variant name "Variant N". The endpoint dialog
asks for the URL (query included; query params must match exactly, a trailing
`*` allows others), method (`GET` by default), status (`200` by default) and a
JSON body (`{}` by default; NDJSON becomes a stream), and creates one variant from them with path
matching. Delay, match rules and more variants are set on the detail screen.
Names are labels and may be left empty (the default applies); only an endpoint
URL is required.

Every list row that represents an endpoint shows: enabled switch, method,
URL pattern (resolved preview on hover), per-tab hit count, and a variant
select when the endpoint has two or more variants (a single variant shows its
name as text). A hit briefly tints the row (DESIGN.md "Hit flash").

## 11. Testing strategy

- `src/core/**`: Vitest unit tests for matcher, specificity, resolver,
  conditions, templating, migration and every importer (fixtures in
  `src/core/importers/__fixtures__/`).
- Runtime: Playwright E2E against a fixture server (`e2e/server.ts`,
  `http://localhost:4317`) that serves test pages and real `/api/*` endpoints.
  Tests seed `chrome.storage.local` through the extension service worker
  (`serviceWorker.evaluate`) and assert what the page receives.
- UI: Playwright E2E for user flows. Component tests only for logic that is
  not covered by E2E.
- No snapshot tests of markup.

## 12. Agent access (MCP)

### 12.1 Architecture

`hammock-mcp` is a Node 22 process bundled from `mcp/` to
`.output/mcp/hammock-mcp.mjs`. `pnpm mcp` runs it. It serves MCP over HTTP
(`POST http://127.0.0.1:17345/mcp`, the default mode, shared by several
agents) and over stdio (`--stdio`, `serveStdio`, for clients that spawn a
process). Both transports share one `ExtensionBridge`.

State stays in the extension. The server holds no mock data: every tool call
becomes a request to the extension, which executes it against
`chrome.storage.local` through `src/core/ops` (later stages) or answers from
its own state.

```
agent ──MCP (HTTP /mcp or stdio)──▶ hammock-mcp ──WebSocket /extension──▶ extension
                                    127.0.0.1:17345                        (client)
```

- Bind address is `127.0.0.1` only. `/mcp` sits behind the SDK's localhost
  Host and Origin guards (DNS-rebinding protection); `/extension` rejects any
  Origin that does not start with `chrome-extension://`.
- Agent access is off by default (settings in the extension); the bridge waits
  `connectWaitMs` (5 s) for a hello before a call reports `not_connected`.
- At most one extension connection is active. A new hello replaces the old
  socket, which is closed with code `4000`.
- `get_status` is annotated `readOnlyHint: true`. It returns
  `{ connected: true, port, extension: StatusResult }` or
  `{ connected: false, port, hint }`; a disconnected browser is a normal
  result, not a tool error.
- The read and write tools in §12.4 and the delete tools in §12.5 are
  registered alongside it. Every tool name equals its method name in
  `src/core/agent/methods.ts`, except `get_status`, which calls the `status`
  method.

`StatusResult` is defined in `src/core/agent/methods.ts` as
`{ extensionVersion: string; enabled: boolean; groupCount: number;
endpointCount: number; globalVariables: Variable[]; logLevel: "off" | "hits"
| "verbose" }`.

Diagrams: `docs/ARCHITECTURE.md`

### 12.2 Bridge protocol

WebSocket text frames carry JSON. `AGENT_PROTOCOL_VERSION = 1`. Schemas live
in `src/core/agent/protocol.ts` and are shared by the server and the
extension.

Extension → server:

```ts
type ExtensionMessage =
  | { type: "hello"; protocolVersion: 1; extensionVersion: string }
  | { type: "ping" }
  | { type: "response"; id: string; ok: true; result: unknown }
  | {
      type: "response";
      id: string;
      ok: false;
      error: { code: AgentErrorCode; message: string };
    };
```

Server → extension:

```ts
type ServerMessage =
  | { type: "pong" }
  | { type: "request"; id: string; method: string; params: unknown };
```

Rules:

- The first frame MUST be `hello` with the matching protocol version within
  5 s. A timeout, a malformed frame or a different version closes the socket
  with `4001`; `ping` before `hello` does the same.
- `ping` is answered with `pong`.
- Requests are correlated by `id` (UUID) and answered with `response`. A call
  fails `timeout` when no response arrives within its timeout (10 s by
  default). A socket close rejects every pending call with `not_connected`.
- `ok: false` maps to `BridgeError(error.code, error.message)`. A successful
  `result` is validated with `agentMethods[method].result`; an invalid payload
  becomes `invalid`.
- Error codes: `not_found`, `invalid`, `unknown_method`, `internal`,
  `not_connected`, `timeout`.


### 12.3 Extension client

The service worker is the WebSocket client; it dials
`ws://127.0.0.1:<port>/extension` (default port 17345) when the user enables
Agent access. Settings live in `chrome.storage.local` under `hammock:agent`
as `{ enabled: boolean; port: number }`; agent access is off by default.

`src/runtime/agent/client.ts`:

- On enable, connect and write `connecting` to `hammock:agent:status`
  (`chrome.storage.session`), then `connected` once the socket opens. `off`
  is written when the user disables access. Status is
  `{ state: "off" | "connecting" | "connected"; port: number;
  updatedAt: number; error?: string }` for the UI.
- On open, send `hello` with `AGENT_PROTOCOL_VERSION` and the manifest
  version; then send `ping` every 20 s while the socket is open. WebSocket
  activity keeps the MV3 worker alive (Chrome 116+).
- A `request` frame is dispatched with `dispatchAgentRequest(method, params)`
  and answered with a `response` frame carrying the same `id`.
- Failed connects and unexpected closes retry with backoff 1 s, 2 s, 5 s,
  10 s, then 30 s (cap). While retrying, the background keeps the
  `hammock-agent-reconnect` alarm (`periodInMinutes: 0.5`) so a suspended
  worker wakes and dials again; the alarm is cleared once connected or
  disabled. A settings change closes the current socket and reconnects
  immediately.
- The client never throws out of the worker: failed connects are an expected
  state while no server runs.

`src/runtime/agent/dispatch.ts` validates the method and params against
`src/core/agent/methods.ts` and merges handler maps from
`src/runtime/agent/handlers/`. Errors map by code: an unknown method is
`unknown_method`, invalid params are `invalid` with the zod message, a thrown
`OpError` keeps its code, and any other throw is `internal`. Read handlers
answer `status` from `loadState()` and `chrome.runtime.getManifest().version`.

### 12.4 Tools

#### Read

Read tools never mutate state. Each tool name equals its extension method in
`src/core/agent/methods.ts`; the tool `inputSchema` is the method's `params`
schema, so one zod schema serves the MCP server and the bridge. All are
annotated `readOnlyHint: true`. Each tool also declares an `outputSchema` —
the method's `result`, or `mcp/src/tools/output.ts` `StatusToolResultSchema`
for `get_status` — so `tools/list` advertises the return type and the SDK
validates successful `structuredContent` against it. The pure projections live
in `src/core/agent/views.ts`; handlers load `loadState()` and apply them.

- `list_groups` `{}` → `{ groups: GroupSummary[] }`.
- `get_group` `{ groupId }` → `{ group: GroupSummary & { variables,
  environments, endpoints: EndpointSummary[] } }`.
- `get_endpoint` `{ groupId, endpointId }` → `{ endpoint: Endpoint }`, the
  stored shape: match fields plus every variant with its `conditions` and
  `response`.
- `find_endpoints` `{ query?, method?, groupId?, enabled? }` →
  `{ endpoints: (EndpointSummary & { groupId, groupName })[] }`. `query` is a
  case-insensitive substring of `url` or `name`; filters combine with AND.

```ts
type GroupSummary = {
  id: string; name: string; enabled: boolean; sites: string[];
  activeEnvironment: { id: string; name: string } | null;
  endpointCount: number; enabledEndpointCount: number;
};
type EndpointSummary = {
  id: string; name: string; enabled: boolean; method: EndpointMethod;
  url: string; urlMatch: "path" | "regex";
  selection: "active" | "sequence" | "random"; tags: string[];
  activeVariant: { id: string; name: string }; variantCount: number;
};
```

An unknown group or endpoint id throws `OpError("not_found")`, which dispatch
maps to the `not_found` error code; the MCP tool returns a tool error whose
text names the missing id. Hit counters and request logs are out of scope.

#### Write

Write tools mutate state through `src/runtime/agent/handlers/write.ts`, which
calls `updateState((draft) => op(draft, ...))` with the pure ops from
`src/core/ops`. Every successful call returns the updated entity summary
(`GroupSummary`, `EndpointSummary` or the stored `Variable`) so the agent does
not need a second read. A zod failure from `updateState` maps to `invalid`;
`OpError` keeps `not_found` or `invalid`. All are annotated
`readOnlyHint: false, destructiveHint: false`. Delete tools are specified in §12.5.

| Tool | Params | Result |
|---|---|---|
| `set_enabled` | `{ target, enabled }` | `{ enabled, group?, endpoint? }` |
| `create_group` | `{ name, sites? }` | `{ groupId, sitesNeedingPermission, group }` |
| `update_group` | `{ groupId, name?, addSites?, removeSites? }` | `{ sitesNeedingPermission, group }` |
| `create_endpoint` | `{ groupId, name?, method, url, urlMatch?, response? }` | `{ endpointId, variantId, endpoint }` |
| `update_endpoint` | `{ groupId, endpointId, name?, method?, url?, urlMatch?, selection?, tags? }` | `{ endpoint }` |
| `move_endpoints` | `{ sourceGroupId, endpointIds, targetGroupId }` | `{ moved, duplicates, missingVariables }` |
| `create_variant` | `{ groupId, endpointId, name, conditions?, response?, activate? }` | `{ variantId, endpoint }` |
| `update_variant` | `{ groupId, endpointId, variantId, name?, conditions?, response? }` | `{ variantId, endpoint }` |
| `set_active_variant` | `{ groupId, endpointId, variantId }` | `{ endpoint }` |
| `create_environment` | `{ groupId, name, baseUrl? }` | `{ environmentId, group }` |
| `update_environment` | `{ groupId, environmentId, name?, baseUrl? }` | `{ environmentId, group }` |
| `set_active_environment` | `{ groupId, environmentId }` | `{ group }` |
| `set_variable` | `{ scope, key, value, enabled? }` | `{ variable, group? }` |

`target` is `{ kind: "global" }`, `{ kind: "group", groupId }` or
`{ kind: "endpoint", groupId, endpointId }`. `scope` is the
`VariableScopeSchema` union: global, group or environment.

Site inputs accept URLs or hostnames and are normalised with `toMatchPattern`
(`src/core/match/site-pattern`); an unusable site fails the call with
`invalid`. A site that the browser cannot inject into yet appears in
`sitesNeedingPermission`: `browser.permissions.contains` returns false, and
the agent cannot grant it because Chrome requires a user gesture. The tool
result tells the agent to ask the user to add that site in Hammock's group
settings. `create_group` starts from the default `http://localhost/*` site
only when `sites` is omitted; when supplied it replaces the defaults.

Agent inputs omit stored ids and fill defaults (`src/core/agent/inputs.ts`).
`toConditionGroup` and `toVariantResponse` assign `nanoid()` ids to every
condition, nested condition group and response header. `caseSensitive`
defaults to false, headers default to enabled, and a mock response defaults
to `status: 200`, `statusText: ""`, no headers, a JSON `"{}"` body and
`delay: { mode: "none" }`.

```ts
type HeaderInput = { key: string; value: string; enabled?: boolean };
type ConditionInput = Omit<Condition, "id"> & { caseSensitive?: boolean };
type ConditionGroupInput = {
  op: "and" | "or";
  items: (ConditionInput | ConditionGroupInput)[];
};
type VariantResponseInput =
  | { kind: "mock"; status?: number; statusText?: string;
      headers?: HeaderInput[]; body?: Body; delay?: Delay }
  | { kind: "passthrough"; delay?: Delay }
  | { kind: "failure"; failure: "network-error" | "timeout" | "abort";
      delay?: Delay };
```

`update_variant` replaces only the parts it is given, via `patchVariant`;
`conditions: null` makes the variant an unconditional fallback. Conditional
variants still win when their conditions match (SPEC §4.5), so
`set_active_variant` only changes the fallback used by `active` selection.

`move_endpoints` moves endpoints between two different groups in one write.
Ids, variants and hit counters are preserved, and the moved endpoints are
appended to the end of the target group, where array order breaks specificity
ties (§4.3); the check runs before any write. `duplicates` lists moved
endpoints whose method, url and urlMatch already exist in the target — the
existing target endpoint keeps matching first — and `missingVariables` lists
the `{{key}}` placeholders the target scopes do not define, sorted.

### 12.5 Tools: delete and confirmation

Deleting is the only destructive operation: `delete_group`, `delete_endpoint`,
`delete_variant`, `delete_environment` and `delete_variable`. The extension
methods carry no confirmation state; they execute immediately against
`updateState` and the ops in `src/core/ops/*` (`deleteGroup`,
`deleteEndpoint`, `deleteVariant`, `deleteEnvironment`, `deleteVariable`).
Hit totals of deleted endpoints are pruned by the background's `applyState`
→ `pruneHitTotals`.

The MCP server enforces a two-step handshake before any delete method runs.

- `mcp/src/confirm.ts` holds `ConfirmationStore`. A token is
  `crypto.randomUUID()`, expires 5 minutes after issue, works once, and is
  bound to the tool name plus its arguments. Arguments are canonicalised as
  JSON with sorted keys at every depth and `confirmationToken` removed, so
  key order and the carrier field never affect a match. One store per process
  serves every HTTP session and the stdio transport.
- A call without a token, or with a token that fails `consume`, calls no
  delete method. It builds a preview with read methods: `get_group` for a
  group's name and endpoint count, `get_endpoint` for an endpoint's method,
  URL and variant count, and the group or endpoint read for a variant,
  environment or variable name. Then it returns
  `{ status: "confirmation_required", action, preview, confirmationToken,
  expiresAt }`. The text is: "Nothing was deleted. Show the user: <preview>.
  Ask them to confirm. Only if they explicitly agree, call <tool> again with
  the same arguments and confirmationToken." A rejected token appends "The
  previous token was invalid or expired."
- A missing group, endpoint, variant, environment or variable during the
  preview is a normal tool error; no token is issued.
- A matching token calls the delete method and returns
  `{ status: "deleted", action, preview }`, where `preview` is what was
  checked immediately before the delete.

Every delete tool takes the method's params plus
`confirmationToken?: string`, has `inputSchema` derived from the same schema,
and is annotated `destructiveHint: true, idempotentHint: false` (and
`readOnlyHint: false`). Each declares `DestructiveToolResultSchema` from
`mcp/src/tools/output.ts` as its `outputSchema`, covering both the
`confirmation_required` and `deleted` shapes. Its description starts "Deletes …
Requires the user's explicit confirmation." There is no bypass flag or
environment variable.
