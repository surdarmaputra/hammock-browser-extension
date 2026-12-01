import { describe, expect, test } from "vitest";

import type { CompiledEndpoint, CompiledRuleset } from "@/core/compile";
import type { MockRequest } from "@/core/match/resolve";
import type { Variant } from "@/core/model";
import { nearestCandidates, requestBodyFromText } from "./test-request-model";

const variant: Variant = {
  id: "variant",
  name: "Default",
  conditions: null,
  response: {
    kind: "mock",
    status: 200,
    statusText: "",
    headers: [],
    body: { type: "empty" },
    delay: { mode: "none" },
  },
};

function endpoint(
  method: CompiledEndpoint["method"],
  path: string,
  name: string,
): CompiledEndpoint {
  return {
    groupId: "group",
    groupName: "Group",
    endpointId: name,
    endpointName: name,
    method,
    matcher: {
      kind: "path",
      origin: null,
      segments: path.split("/").filter(Boolean),
      query: null,
    },
    selection: "active",
    activeVariantId: variant.id,
    variants: [variant],
    variables: {},
  };
}

function ruleset(endpoints: CompiledEndpoint[]): CompiledRuleset {
  return { enabled: true, logLevel: "hits", endpoints, issues: [] };
}

const request: MockRequest = {
  method: "POST",
  url: "http://localhost/api/plan/two",
  headers: {},
  cookies: {},
  body: { kind: "none" },
};

describe("nearestCandidates", () => {
  test("keeps same-method endpoints and ranks by shared literal prefix", () => {
    const candidates = nearestCandidates(
      ruleset([
        endpoint("GET", "/api/users", "get-users"),
        endpoint("POST", "/api/plan/one", "plan-one"),
        endpoint("POST", "/api/plan/two/three", "plan-deep"),
        endpoint("POST", "/other", "other"),
        endpoint("POST", "/api/users/xyz", "users-xyz"),
      ]),
      request,
    );

    expect(candidates.map((candidate) => candidate.endpointName)).toEqual([
      "plan-deep",
      "plan-one",
      "users-xyz",
    ]);
    expect(candidates[0]?.sharedSegments).toBe(3);
    expect(candidates[1]?.sharedSegments).toBe(2);
    expect(candidates[2]?.sharedSegments).toBe(1);
  });

  test("counts only literals before the first param or glob", () => {
    const candidates = nearestCandidates(
      ruleset([
        endpoint("POST", "/api/:id/two", "param"),
        endpoint("POST", "/api/*/two", "glob"),
      ]),
      request,
    );

    expect(candidates.map((candidate) => candidate.sharedSegments)).toEqual([
      1, 1,
    ]);
  });
});

describe("requestBodyFromText", () => {
  test("parses JSON when the content type says JSON", () => {
    expect(
      requestBodyFromText('{"plan":"premium"}', {
        "content-type": "application/json; charset=utf-8",
      }),
    ).toEqual({
      kind: "json",
      value: { plan: "premium" },
      raw: '{"plan":"premium"}',
    });
  });

  test("falls back to text when the JSON body is invalid", () => {
    expect(
      requestBodyFromText("{", { "content-type": "application/json" }),
    ).toEqual({ kind: "text", raw: "{" });
  });

  test("parses repeated urlencoded fields", () => {
    expect(
      requestBodyFromText("tag=a&tag=b&q=1", {
        "content-type": "application/x-www-form-urlencoded",
      }),
    ).toEqual({
      kind: "form",
      fields: { tag: ["a", "b"], q: "1" },
    });
  });

  test("keeps other bodies as text", () => {
    expect(requestBodyFromText("hello", {})).toEqual({
      kind: "text",
      raw: "hello",
    });
  });
});
