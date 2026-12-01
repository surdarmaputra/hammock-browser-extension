import { describe, expect, it } from "vitest";

import { createEndpoint, createGroup, createVariant } from "@/core/defaults";
import type {
  ConditionGroup,
  Endpoint,
  Group,
  HammockState,
  Variable,
} from "@/core/model";
import { applyImport } from "./apply";
import { endpointKey, type ImportResult } from "./types";

function stateWith(groups: Group[]): HammockState {
  return {
    schemaVersion: 1,
    settings: { enabled: true, logLevel: "hits" },
    globalVariables: [],
    groups,
  };
}

function importResult(partial: Partial<ImportResult>): ImportResult {
  return {
    groupName: "Imported",
    endpoints: [],
    environments: [],
    variables: [],
    warnings: [],
    ...partial,
  };
}

function variable(id: string, key: string, value: string): Variable {
  return { id, key, value, enabled: true };
}

describe("applyImport into a new group", () => {
  it("regenerates every ID and keeps the active variant and environment", () => {
    const first = createVariant("Default");
    const second = createVariant("Error");
    const condition: ConditionGroup = {
      id: "condition-group",
      op: "and",
      items: [
        {
          id: "condition",
          source: "query",
          key: "page",
          operator: "equals",
          value: "1",
          caseSensitive: false,
        },
      ],
    };
    second.conditions = condition;
    second.response = {
      kind: "mock",
      status: 500,
      statusText: "",
      headers: [{ id: "header", key: "x-debug", value: "1", enabled: true }],
      body: { type: "json", content: '{"error":true}' },
      delay: { mode: "fixed", ms: 120 },
    };
    const importedEndpoint = createEndpoint({
      id: "endpoint",
      name: "List users",
      method: "GET",
      url: "/users",
      variants: [first, second],
      activeVariantId: second.id,
    });
    const result = importResult({
      groupName: "Payments",
      endpoints: [importedEndpoint],
      environments: [
        {
          id: "environment",
          name: "local",
          variables: [variable("environment-variable", "baseUrl", "http://x")],
        },
      ],
      variables: [variable("group-variable", "token", "abc")],
    });
    const state = stateWith([]);
    const snapshot = structuredClone(state);

    const next = applyImport(state, result, { kind: "new" });
    const group = next.groups[0]!;

    expect(group.name).toBe("Payments");
    expect(group.variables).toEqual([
      { id: expect.any(String), key: "token", value: "abc", enabled: true },
    ]);
    expect(group.environments[0]?.variables[0]).toEqual({
      id: expect.any(String),
      key: "baseUrl",
      value: "http://x",
      enabled: true,
    });
    expect(group.activeEnvironmentId).toBe(group.environments[0]!.id);

    const endpoint = group.endpoints[0]!;
    expect(endpoint.variants.map((variant) => variant.name)).toEqual([
      "Default",
      "Error",
    ]);
    expect(endpoint.activeVariantId).toBe(endpoint.variants[1]!.id);
    expect(endpoint.variants[1]!.conditions?.items[0]).toEqual({
      id: expect.any(String),
      source: "query",
      key: "page",
      operator: "equals",
      value: "1",
      caseSensitive: false,
    });

    const originalIds = new Set([
      "endpoint",
      "environment",
      "environment-variable",
      "group-variable",
      first.id,
      second.id,
      condition.id,
      "condition",
      "header",
    ]);
    const importedIds = [
      group.id,
      group.activeEnvironmentId,
      ...group.variables.map((entry) => entry.id),
      ...group.environments.flatMap((environment) => [
        environment.id,
        ...environment.variables.map((entry) => entry.id),
      ]),
      ...group.endpoints.flatMap((entry) => [
        entry.id,
        ...entry.variants.flatMap((variant) => [
          variant.id,
          ...(variant.conditions?.items.map((item) => item.id) ?? []),
          ...(variant.response.kind === "mock"
            ? variant.response.headers.map((header) => header.id)
            : []),
        ]),
      ]),
    ];
    for (const id of importedIds) {
      if (id !== null) expect(originalIds.has(id)).toBe(false);
    }

    expect(state).toEqual(snapshot);
    expect(importedEndpoint.id).toBe("endpoint");
  });

  it("sets no active environment when the file has none", () => {
    const next = applyImport(stateWith([]), importResult({}), { kind: "new" });
    expect(next.groups[0]?.activeEnvironmentId).toBeNull();
    expect(next.groups[0]?.name).toBe("Imported");
  });
});

describe("applyImport into an existing group", () => {
  function targetState(): {
    group: Group;
    existing: Endpoint;
    incoming: Endpoint;
    other: Endpoint;
  } {
    const existingVariant = { ...createVariant("A"), id: "existing-a" };
    const existing = createEndpoint({
      id: "existing",
      method: "GET",
      url: "/users",
      variants: [existingVariant],
    });
    const incomingA = { ...createVariant("A"), id: "incoming-a" };
    const incomingB = { ...createVariant("B"), id: "incoming-b" };
    const incoming = createEndpoint({
      id: "incoming",
      method: "GET",
      url: "/users",
      variants: [incomingA, incomingB],
    });
    const other = createEndpoint({
      id: "other",
      method: "POST",
      url: "/orders",
    });
    const group: Group = {
      ...createGroup("Target"),
      endpoints: [existing, other],
    };
    return { group, existing, incoming, other };
  }

  it("merges variants and skips variants with the same name", () => {
    const { group, incoming, other } = targetState();
    const state = stateWith([group]);

    const next = applyImport(
      state,
      importResult({ endpoints: [incoming] }),
      { kind: "existing", groupId: group.id },
      { [endpointKey(incoming)]: "merge" },
    );

    const endpoints = next.groups[0]!.endpoints;
    expect(endpoints).toHaveLength(2);
    expect(endpoints[0]!.id).toBe("existing");
    expect(endpoints[0]!.variants.map((variant) => variant.name)).toEqual([
      "A",
      "B",
    ]);
    expect(endpoints[0]!.variants[0]!.id).toBe("existing-a");
    expect(endpoints[0]!.variants[1]!.id).not.toBe("incoming-b");
    expect(endpoints[1]).toEqual(other);
  });

  it("replaces the conflicting endpoint with regenerated IDs", () => {
    const { group, incoming, other } = targetState();
    const state = stateWith([group]);

    const next = applyImport(
      state,
      importResult({ endpoints: [incoming] }),
      { kind: "existing", groupId: group.id },
      { [endpointKey(incoming)]: "replace" },
    );

    const endpoint = next.groups[0]!.endpoints[0]!;
    expect(endpoint.id).not.toBe("existing");
    expect(endpoint.id).not.toBe("incoming");
    expect(endpoint.variants.map((variant) => variant.name)).toEqual([
      "A",
      "B",
    ]);
    expect(endpoint.variants.map((variant) => variant.id)).not.toContain(
      "incoming-a",
    );
    expect(
      endpoint.variants.some(
        (variant) => variant.id === endpoint.activeVariantId,
      ),
    ).toBe(true);
    expect(next.groups[0]!.endpoints[1]).toEqual(other);
  });

  it("skips a conflicting endpoint without a decision or with skip", () => {
    const { group, incoming } = targetState();
    const state = stateWith([group]);

    for (const decisions of [
      {},
      { [endpointKey(incoming)]: "skip" as const },
    ]) {
      const next = applyImport(
        state,
        importResult({ endpoints: [incoming] }),
        { kind: "existing", groupId: group.id },
        decisions,
      );
      expect(next.groups[0]!.endpoints).toEqual(group.endpoints);
    }
  });

  it("appends environments by name and variables by key without overwriting", () => {
    const group: Group = {
      ...createGroup("Target"),
      variables: [variable("base", "baseUrl", "old")],
      environments: [
        {
          id: "local-environment",
          name: "local",
          variables: [variable("local-base", "baseUrl", "http://old")],
        },
      ],
      activeEnvironmentId: "local-environment",
    };
    const state = stateWith([group]);
    const result = importResult({
      variables: [
        variable("incoming-base", "baseUrl", "new"),
        variable("incoming-token", "token", "abc"),
      ],
      environments: [
        {
          id: "incoming-local",
          name: "local",
          variables: [variable("incoming-local-base", "baseUrl", "http://new")],
        },
        {
          id: "incoming-staging",
          name: "staging",
          variables: [variable("incoming-staging-base", "baseUrl", "http://s")],
        },
      ],
    });

    const next = applyImport(state, result, {
      kind: "existing",
      groupId: group.id,
    });
    const merged = next.groups[0]!;

    expect(merged.variables.map((entry) => [entry.key, entry.value])).toEqual([
      ["baseUrl", "old"],
      ["token", "abc"],
    ]);
    expect(merged.environments.map((environment) => environment.name)).toEqual([
      "local",
      "staging",
    ]);
    expect(merged.environments[0]!.variables[0]!.value).toBe("http://old");
    expect(merged.environments[1]!.id).not.toBe("incoming-staging");
    expect(merged.activeEnvironmentId).toBe("local-environment");
  });

  it("returns the state unchanged when the target group no longer exists", () => {
    const state = stateWith([createGroup("Target")]);
    expect(
      applyImport(state, importResult({}), {
        kind: "existing",
        groupId: "missing",
      }),
    ).toBe(state);
  });
});
