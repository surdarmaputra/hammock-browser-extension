# Hammock architecture

How a page request reaches Hammock, how the extension stores and compiles
mocks, and how a local MCP server exposes them to an AI agent. The contracts
behind every box and arrow are in `docs/SPEC.md`.

## System overview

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

- **Web page (tab).** `src/entrypoints/interceptor.content.ts` runs in the MAIN
  world and installs `src/runtime/interceptor/`; `src/entrypoints/bridge.content.ts`
  runs in the ISOLATED world and starts `src/runtime/bridge/` (SPEC §2.2).
- **Service worker.** `src/entrypoints/background.ts` registers the content
  scripts, counts hits, paints the badge and keeps the request log; the agent
  client lives in `src/runtime/agent/` (SPEC §2.3, §8, §12.3).
- **Side panel / dashboard.** `src/ui/` with the `src/entrypoints/sidepanel/`
  and `src/entrypoints/dashboard/` shells; writes go through `src/core/ops/`.
- **Core.** `src/core/` holds the model, ops, compile, match/resolve,
  conditions, templating and importers, with no `chrome.*`, DOM or React
  (SPEC §3-§6, §9).
- **Storage.** `src/storage/state-repo.ts`, `hits-repo.ts` and `agent-repo.ts`
  own the keys in SPEC §2.5.
- **hammock-mcp.** `mcp/src/main.ts` serves `/mcp` over HTTP or `--stdio`;
  `mcp/src/bridge.ts` owns WebSocket `/extension`; `mcp/src/confirm.ts` holds
  single-use confirmation tokens (SPEC §12.1-§12.2).
- **AI agent and Real API server** are external. Agent traffic is MCP
  (SPEC §12); passthrough traffic uses the page's original `fetch`/XHR
  (SPEC §7.1-§7.2).
- **Edge labels.** `ruleset`, `hit`, `request` and `hammock-tab` are the
  contracts in `src/runtime/messages.ts` (SPEC §2.4); `state-repo` is the only
  write path to `hammock:state` (SPEC §2.5).

## Mocked request sequence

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

- **Page load.** `src/runtime/bridge/index.ts` calls `loadState` from
  `src/storage/state-repo.ts` and `compileRuleset` from `src/core/compile.ts`,
  then posts the result (SPEC §2.2, §4.4).
- **Ready gate.** `src/runtime/interceptor/ready.ts` holds early requests for
  at most 1000 ms, then passes them through with one warning (SPEC §7.3).
- **Resolution.** `resolveRequest` in `src/core/match/resolve.ts` applies URL
  and method matching, specificity and conditions to pick a variant
  (SPEC §4.1, §4.3, §4.5, §6).
- **Mock response.** `src/runtime/interceptor/respond.ts` waits the delay,
  renders with `src/core/template.ts` and builds the `Response` (SPEC §7.1).
- **NDJSON streams.** `src/runtime/interceptor/stream.ts` sends the lines and
  takes pause, step and drop actions from the stream bar in
  `src/ui/features/streams/`, relayed by the background (SPEC §7.4).
- **Passthrough and failures.** `src/runtime/interceptor/fetch.ts` and
  `xhr.ts` call the original implementation or emit the failure variant
  (SPEC §7.1-§7.2).
- **Hit and request events.** `src/runtime/interceptor/log.ts` posts them;
  `src/runtime/bridge/` forwards them over the `hammock-tab` port
  (SPEC §2.4, §8.3).
- **Counters, badge and log.** `src/entrypoints/background.ts` and
  `src/storage/hits-repo.ts` persist totals and paint the badge (SPEC §8.1-§8.3).
- **State changes.** UI writes (`src/ui/app/store.ts` through `src/core/ops/`
  and `src/storage/state-repo.ts`) and agent writes (`src/runtime/agent/`)
  fire `chrome.storage.onChanged`, so the bridge recompiles (SPEC §2.2).
