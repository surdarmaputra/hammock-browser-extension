import { describe, expect, it } from "vitest";

import {
  createDefaultState,
  createEndpoint,
  createGroup,
  createVariant,
} from "../defaults";
import type { Environment, HammockState, Variant } from "../model";
import { OpError } from "../ops/errors";
import {
  findEndpoints,
  toEndpointSummary,
  toGroupDetail,
  toGroupSummary,
} from "./views";

function makeState(): HammockState {
  const state = createDefaultState();

  const local = createGroup("Local");
  local.sites = ["http://localhost/*"];
  local.variables = [
    { id: "var-1", key: "apiKey", value: "secret", enabled: true },
  ];
  const environment: Environment = {
    id: "env-local",
    name: "local",
    variables: [],
  };
  local.environments = [environment];
  local.activeEnvironmentId = environment.id;

  const success = createVariant("Success");
  success.conditions = {
    id: "group-conditions",
    op: "and",
    items: [
      {
        id: "condition-page",
        source: "query",
        key: "page",
        operator: "equals",
        value: "1",
        caseSensitive: false,
      },
    ],
  };
  const empty = createVariant("Empty");

  local.endpoints = [
    createEndpoint({
      id: "endpoint-users",
      name: "Get users",
      method: "GET",
      url: "/api/users",
      tags: ["users"],
      selection: "sequence",
      variants: [success, empty],
    }),
    createEndpoint({
      id: "endpoint-delete",
      name: "Delete user",
      enabled: false,
      method: "DELETE",
      url: "/api/users/:id",
    }),
  ];

  const staging = createGroup("Staging");
  staging.enabled = false;
  staging.endpoints = [
    createEndpoint({
      id: "endpoint-health",
      name: "Health check",
      method: "ANY",
      url: "https://staging.example.com/ping",
    }),
  ];

  state.groups = [local, staging];
  return state;
}

describe("toGroupSummary", () => {
  it("counts endpoints and reports the active environment", () => {
    const [local] = makeState().groups;

    expect(toGroupSummary(local!)).toEqual({
      id: local!.id,
      name: "Local",
      enabled: true,
      sites: ["http://localhost/*"],
      activeEnvironment: { id: "env-local", name: "local" },
      endpointCount: 2,
      enabledEndpointCount: 1,
    });
  });

  it("reports a null active environment when the group has none", () => {
    const staging = makeState().groups[1]!;

    expect(toGroupSummary(staging)).toMatchObject({
      name: "Staging",
      enabled: false,
      activeEnvironment: null,
      endpointCount: 1,
      enabledEndpointCount: 1,
    });
  });
});

describe("toGroupDetail", () => {
  it("adds variables, environments and endpoint summaries", () => {
    const [local] = makeState().groups;

    const detail = toGroupDetail(local!);

    expect(detail.variables).toEqual([
      { id: "var-1", key: "apiKey", value: "secret", enabled: true },
    ]);
    expect(detail.environments.map((environment) => environment.id)).toEqual([
      "env-local",
    ]);
    expect(detail.endpoints.map((endpoint) => endpoint.id)).toEqual([
      "endpoint-users",
      "endpoint-delete",
    ]);
    expect(detail.endpointCount).toBe(2);
  });
});

describe("toEndpointSummary", () => {
  it("reports the active variant, selection and variant count", () => {
    const [local] = makeState().groups;
    const [endpoint] = local!.endpoints;

    expect(toEndpointSummary(endpoint!)).toEqual({
      id: "endpoint-users",
      name: "Get users",
      enabled: true,
      method: "GET",
      url: "/api/users",
      urlMatch: "path",
      selection: "sequence",
      tags: ["users"],
      activeVariant: { id: endpoint!.activeVariantId, name: "Success" },
      variantCount: 2,
    });
  });

  it("rejects an endpoint whose active variant is missing", () => {
    const [local] = makeState().groups;
    const broken: Variant = local!.endpoints[0]!.variants[0]!;
    broken.id = "moved";

    expect(() => toEndpointSummary(local!.endpoints[0]!)).toThrowError(OpError);
  });
});

describe("findEndpoints", () => {
  it("matches a case-insensitive substring of the url", () => {
    const ids = findEndpoints(makeState(), { query: "/API/" }).map(
      (endpoint) => endpoint.id,
    );

    expect(ids).toEqual(["endpoint-users", "endpoint-delete"]);
  });

  it("matches a case-insensitive substring of the name", () => {
    const state = makeState();
    const endpoints = findEndpoints(state, { query: "health" });

    expect(endpoints.map((endpoint) => endpoint.id)).toEqual([
      "endpoint-health",
    ]);
    expect(endpoints[0]).toMatchObject({
      groupId: state.groups[1]!.id,
      groupName: "Staging",
    });
  });

  it("combines method, enabled and group filters", () => {
    const state = makeState();

    expect(
      findEndpoints(state, { method: "GET" }).map((endpoint) => endpoint.id),
    ).toEqual(["endpoint-users"]);
    expect(
      findEndpoints(state, { enabled: true }).map((endpoint) => endpoint.id),
    ).toEqual(["endpoint-users", "endpoint-health"]);
    expect(
      findEndpoints(state, {
        groupId: state.groups[1]!.id,
        enabled: false,
      }),
    ).toEqual([]);
  });

  it("throws not_found for an unknown group", () => {
    expect(() =>
      findEndpoints(makeState(), { groupId: "missing" }),
    ).toThrowError("group missing not found");
  });
});
