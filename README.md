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

## Limits

Hammock intercepts the page's `fetch` and `XMLHttpRequest`. It does not see
requests made by service workers, page navigations, images, scripts,
`sendBeacon`, WebSocket or EventSource, and cookie conditions cannot read
`HttpOnly` cookies.
