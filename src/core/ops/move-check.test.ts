import { describe, expect, it } from "vitest";

import { createDefaultState, createEndpoint, createVariant } from "../defaults";
import type { Endpoint, Group, HammockState } from "../model";
import { addEndpoint } from "./endpoints";
import { createGroup } from "./groups";
import { checkMove } from "./move-check";

function moveSetup(): {
  state: HammockState;
  source: Group;
  target: Group;
} {
  const state = createDefaultState();
  const source = createGroup(state, "Source");
  const target = createGroup(state, "Target");
  return { state, source, target };
}

function addMoved(
  state: HammockState,
  group: Group,
  endpoint: Partial<Endpoint> = {},
): Endpoint {
  return addEndpoint(
    state,
    group.id,
    createEndpoint({ variants: [createVariant("Default")], ...endpoint }),
  );
}

function mockResponse(endpoint: Endpoint) {
  const response = endpoint.variants[0]?.response;
  if (!response || response.kind !== "mock") {
    throw new Error("test endpoint needs a mock variant");
  }
  return response;
}

describe("checkMove", () => {
  it("reports duplicates by method, url and urlMatch", () => {
    const { state, source, target } = moveSetup();
    addMoved(state, target, { method: "GET", url: "/users", urlMatch: "path" });
    addMoved(state, target, {
      method: "GET",
      url: "/^/items",
      urlMatch: "regex",
    });
    const moved = addMoved(state, source, {
      method: "GET",
      url: "/users",
      urlMatch: "path",
    });
    const sameUrlOtherMatch = addMoved(state, source, {
      method: "GET",
      url: "/^/items",
      urlMatch: "path",
    });
    const otherMethod = addMoved(state, source, {
      method: "POST",
      url: "/users",
      urlMatch: "path",
    });

    const check = checkMove(state, source.id, [moved.id], target.id);

    expect(check.duplicates).toEqual([{ method: "GET", url: "/users" }]);
    expect(
      checkMove(
        state,
        source.id,
        [sameUrlOtherMatch.id, otherMethod.id],
        target.id,
      ).duplicates,
    ).toEqual([]);
  });

  it("reports variables missing from globals, group and every environment", () => {
    const { state, source, target } = moveSetup();
    state.globalVariables = [
      { id: "g", key: "globalKey", value: "1", enabled: true },
    ];
    target.variables = [
      { id: "t", key: "groupKey", value: "1", enabled: true },
    ];
    target.environments = [
      {
        id: "inactive",
        name: "staging",
        variables: [
          { id: "e", key: "envKey", value: "1", enabled: true },
          { id: "off", key: "disabledKey", value: "1", enabled: false },
        ],
      },
    ];
    target.activeEnvironmentId = null;

    const moved = addMoved(state, source, {
      method: "POST",
      url: "/users/{{globalKey}}/{{groupKey}}/{{envKey}}/{{missing}}",
    });
    const response = mockResponse(moved);
    response.headers = [
      {
        id: "h1",
        key: "X-{{disabledKey}}",
        value: "{{headerMissing}}",
        enabled: true,
      },
      { id: "h2", key: "X-Off", value: "{{offHeader}}", enabled: false },
    ];
    response.body = {
      type: "json",
      content:
        '{"token":"{{token}}","at":"{{$timestamp}}","q":"{{request.query.q}}","global":"{{globalKey}}"}',
    };

    const check = checkMove(state, source.id, [moved.id], target.id);

    expect(check.missingVariables).toEqual([
      "disabledKey",
      "headerMissing",
      "missing",
      "token",
    ]);
  });

  it("sorts and deduplicates missing variables, including header keys", () => {
    const { state, source, target } = moveSetup();
    const moved = addMoved(state, source, { url: "/{{zeta}}/{{alpha}}" });
    const response = mockResponse(moved);
    response.headers = [
      { id: "h1", key: "X-{{zeta}}", value: "{{alpha}}", enabled: true },
      { id: "h2", key: "X-{{beta}}", value: "", enabled: true },
    ];

    const check = checkMove(state, source.id, [moved.id], target.id);

    expect(check.missingVariables).toEqual(["alpha", "beta", "zeta"]);
  });

  it("returns nothing when the move is clean", () => {
    const { state, source, target } = moveSetup();
    target.variables = [
      { id: "v", key: "baseUrl", value: "http://localhost", enabled: true },
    ];
    const moved = addMoved(state, source, {
      method: "GET",
      url: "{{baseUrl}}/users",
    });

    expect(checkMove(state, source.id, [moved.id], target.id)).toEqual({
      duplicates: [],
      missingVariables: [],
    });
  });
});
