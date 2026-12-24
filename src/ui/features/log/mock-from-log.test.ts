import { expect, it } from "vitest";

import type { RequestLogEntry } from "@/runtime/messages";
import { bodyFor } from "./mock-from-log";

function entry(patch: Partial<RequestLogEntry>): RequestLogEntry {
  return {
    id: "1",
    at: 0,
    method: "GET",
    url: "http://localhost/api",
    requestHeaders: {},
    requestBody: null,
    outcome: "unmatched",
    groupId: null,
    endpointId: null,
    variantId: null,
    status: 200,
    responseHeaders: { "content-type": "application/x-ndjson" },
    responseBody: '{"a":1}\n{"a":2}\n{"a":3}\n',
    durationMs: 5,
    ...patch,
  };
}

it("replays a captured NDJSON response with its recorded gaps", () => {
  expect(bodyFor(entry({ lineOffsetsMs: [10, 10, 450] }))).toMatchObject({
    type: "ndjson",
    lines: [
      { text: '{"a":1}', delayMs: 10 },
      { text: '{"a":2}', delayMs: 0 },
      { text: '{"a":3}', delayMs: 440 },
    ],
  });
});

it("uses the default delay without recorded timing", () => {
  const body = bodyFor(
    entry({ responseHeaders: { "content-type": "application/json" } }),
  );
  expect(body).toMatchObject({
    type: "ndjson",
    lines: [{ delayMs: null }, { delayMs: null }, { delayMs: null }],
  });
});

it("keeps a plain JSON response as JSON", () => {
  const json = entry({
    responseHeaders: { "content-type": "application/json" },
    responseBody: '{\n  "a": 1\n}',
  });
  expect(bodyFor(json).type).toBe("json");
});
