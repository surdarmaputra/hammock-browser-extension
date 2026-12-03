import { describe, expect, it } from "vitest";

import { createDefaultState, createEndpoint, createVariant } from "../defaults";
import type { ConditionGroup, Endpoint, Group, HammockState } from "../model";
import {
  addEndpoint,
  deleteEndpoint,
  deleteEndpoints,
  duplicateEndpoint,
  moveEndpoint,
  moveEndpoints,
  setEndpointsEnabled,
  updateEndpoint,
} from "./endpoints";
import { OpError } from "./errors";
import { createGroup } from "./groups";

function stateWithGroup(): { state: HammockState; group: Group } {
  const state = createDefaultState();
  const group = createGroup(state, "Group");
  return { state, group };
}

function addTestEndpoint(
  state: HammockState,
  group: Group,
  options: Partial<Endpoint> = {},
): Endpoint {
  return addEndpoint(
    state,
    group.id,
    createEndpoint({
      name: "Endpoint",
      variants: [createVariant("Default")],
      ...options,
    }),
  );
}

function conditions(): ConditionGroup {
  return {
    id: "root",
    op: "and",
    items: [
      {
        id: "leaf",
        source: "query",
        key: "q",
        operator: "equals",
        value: "1",
        caseSensitive: false,
      },
      {
        id: "nested",
        op: "or",
        items: [
          {
            id: "nested-leaf",
            source: "header",
            key: "x-test",
            operator: "exists",
            value: "",
            caseSensitive: false,
          },
        ],
      },
    ],
  };
}

function expectNotFound(fn: () => unknown, message: string): void {
  expect(fn).toThrowError(OpError);
  expect(fn).toThrowError(message);
}

function collectIds(value: unknown, ids: string[] = []): string[] {
  if (Array.isArray(value)) {
    value.forEach((item) => collectIds(item, ids));
    return ids;
  }
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if (key === "id" && typeof item === "string") ids.push(item);
      else collectIds(item, ids);
    }
  }
  return ids;
}

describe("addEndpoint", () => {
  it("appends the endpoint and bumps updatedAt", () => {
    const { state, group } = stateWithGroup();
    group.updatedAt = 0;
    const endpoint = createEndpoint({ name: "Checkout" });

    const added = addEndpoint(state, group.id, endpoint);

    expect(added).toBe(endpoint);
    expect(group.endpoints).toEqual([endpoint]);
    expect(group.updatedAt).toBeGreaterThan(0);
  });

  it("throws not_found for an unknown group", () => {
    const { state } = stateWithGroup();

    expectNotFound(
      () => addEndpoint(state, "missing", createEndpoint()),
      "group missing not found",
    );
  });
});

describe("updateEndpoint", () => {
  it("applies the patch and bumps updatedAt", () => {
    const { state, group } = stateWithGroup();
    const endpoint = addTestEndpoint(state, group, { tags: ["before"] });
    group.updatedAt = 0;

    const updated = updateEndpoint(state, group.id, endpoint.id, {
      name: "After",
      method: "POST",
      url: "/checkout",
      urlMatch: "regex",
      enabled: false,
      selection: "random",
      tags: ["after"],
    });

    expect(updated).toBe(endpoint);
    expect(endpoint).toMatchObject({
      name: "After",
      method: "POST",
      url: "/checkout",
      urlMatch: "regex",
      enabled: false,
      selection: "random",
      tags: ["after"],
    });
    expect(group.updatedAt).toBeGreaterThan(0);
  });

  it("keeps fields the patch omits", () => {
    const { state, group } = stateWithGroup();
    const endpoint = addTestEndpoint(state, group, {
      name: "Before",
      url: "/a",
    });

    updateEndpoint(state, group.id, endpoint.id, { enabled: false });

    expect(endpoint.name).toBe("Before");
    expect(endpoint.url).toBe("/a");
    expect(endpoint.enabled).toBe(false);
  });

  it("throws not_found for an unknown endpoint", () => {
    const { state, group } = stateWithGroup();

    expectNotFound(
      () => updateEndpoint(state, group.id, "missing", { name: "Name" }),
      "endpoint missing not found",
    );
  });
});

describe("duplicateEndpoint", () => {
  it("inserts a copy after the source with fresh ids", () => {
    const { state, group } = stateWithGroup();
    const [first, second] = [
      addTestEndpoint(state, group, { name: "First" }),
      addTestEndpoint(state, group, { name: "Second" }),
    ];
    const secondResponse = {
      kind: "mock" as const,
      status: 200,
      statusText: "",
      headers: [{ id: "header", key: "X-Test", value: "1", enabled: true }],
      body: { type: "json" as const, content: "{}" },
      delay: { mode: "none" as const },
    };
    second.variants = [
      { ...createVariant("One"), conditions: conditions() },
      { ...createVariant("Two"), response: secondResponse },
    ];
    second.activeVariantId = second.variants[1]!.id;
    group.updatedAt = 0;

    const copy = duplicateEndpoint(state, group.id, second.id);

    expect(group.endpoints).toEqual([first, second, copy]);
    expect(copy.id).not.toBe(second.id);
    expect(copy.name).toBe("Second copy");
    expect(copy.tags).not.toBe(second.tags);
    expect(copy.activeVariantId).toBe(copy.variants[1]!.id);
    expect(copy.variants[1]!.id).not.toBe(second.variants[1]!.id);
    expect(copy.variants[1]!.response).toEqual({
      ...secondResponse,
      headers: [{ ...secondResponse.headers[0], id: expect.any(String) }],
    });

    const sourceIds = new Set(collectIds(second));
    const copyIds = collectIds(copy);
    expect(copyIds).toHaveLength(sourceIds.size);
    copyIds.forEach((id) => expect(sourceIds.has(id)).toBe(false));
    expect(group.updatedAt).toBeGreaterThan(0);
  });

  it("throws not_found for an unknown endpoint", () => {
    const { state, group } = stateWithGroup();

    expectNotFound(
      () => duplicateEndpoint(state, group.id, "missing"),
      "endpoint missing not found",
    );
  });
});

describe("deleteEndpoint", () => {
  it("removes the endpoint and bumps updatedAt", () => {
    const { state, group } = stateWithGroup();
    const endpoint = addTestEndpoint(state, group, { name: "Delete me" });
    const kept = addTestEndpoint(state, group, { name: "Keep" });
    group.updatedAt = 0;

    deleteEndpoint(state, group.id, endpoint.id);

    expect(group.endpoints).toEqual([kept]);
    expect(group.updatedAt).toBeGreaterThan(0);
  });

  it("throws not_found for an unknown endpoint", () => {
    const { state, group } = stateWithGroup();

    expectNotFound(
      () => deleteEndpoint(state, group.id, "missing"),
      "endpoint missing not found",
    );
  });
});

describe("moveEndpoint", () => {
  function threeEndpoints(): {
    state: HammockState;
    group: Group;
    endpoints: Endpoint[];
  } {
    const { state, group } = stateWithGroup();
    const endpoints = ["A", "B", "C"].map((name) =>
      addTestEndpoint(state, group, { name }),
    );
    return { state, group, endpoints };
  }

  it("moves an endpoint up", () => {
    const { state, group, endpoints } = threeEndpoints();
    group.updatedAt = 0;

    moveEndpoint(state, group.id, endpoints[1]!.id, "up");

    expect(group.endpoints.map((endpoint) => endpoint.name)).toEqual([
      "B",
      "A",
      "C",
    ]);
    expect(group.updatedAt).toBeGreaterThan(0);
  });

  it("moves an endpoint down", () => {
    const { state, group, endpoints } = threeEndpoints();
    group.updatedAt = 0;

    moveEndpoint(state, group.id, endpoints[1]!.id, "down");

    expect(group.endpoints.map((endpoint) => endpoint.name)).toEqual([
      "A",
      "C",
      "B",
    ]);
    expect(group.updatedAt).toBeGreaterThan(0);
  });

  it("keeps the first endpoint in place when moving up", () => {
    const { state, group, endpoints } = threeEndpoints();
    group.updatedAt = 0;

    moveEndpoint(state, group.id, endpoints[0]!.id, "up");

    expect(group.endpoints.map((endpoint) => endpoint.name)).toEqual([
      "A",
      "B",
      "C",
    ]);
    expect(group.updatedAt).toBe(0);
  });

  it("keeps the last endpoint in place when moving down", () => {
    const { state, group, endpoints } = threeEndpoints();
    group.updatedAt = 0;

    moveEndpoint(state, group.id, endpoints[2]!.id, "down");

    expect(group.endpoints.map((endpoint) => endpoint.name)).toEqual([
      "A",
      "B",
      "C",
    ]);
    expect(group.updatedAt).toBe(0);
  });

  it("throws not_found for an unknown endpoint", () => {
    const { state, group } = threeEndpoints();

    expectNotFound(
      () => moveEndpoint(state, group.id, "missing", "up"),
      "endpoint missing not found",
    );
  });
});

describe("moveEndpoints", () => {
  function twoGroups(): {
    state: HammockState;
    source: Group;
    target: Group;
    endpoints: Endpoint[];
  } {
    const state = createDefaultState();
    const source = createGroup(state, "Source");
    const target = createGroup(state, "Target");
    const endpoints = ["A", "B", "C"].map((name) =>
      addEndpoint(
        state,
        source.id,
        createEndpoint({
          name,
          method: "GET",
          url: `/${name.toLowerCase()}`,
          variants: [createVariant("Default")],
        }),
      ),
    );
    const kept = createEndpoint({ name: "Existing" });
    target.endpoints.push(kept);
    return { state, source, target, endpoints };
  }

  it("moves the selection in source order and keeps its ids", () => {
    const { state, source, target, endpoints } = twoGroups();
    source.updatedAt = 0;
    target.updatedAt = 0;

    const moved = moveEndpoints(
      state,
      source.id,
      [endpoints[2]!.id, endpoints[0]!.id],
      target.id,
    );

    expect(moved).toEqual([endpoints[0], endpoints[2]]);
    expect(moved.map((endpoint) => endpoint.id)).toEqual([
      endpoints[0]!.id,
      endpoints[2]!.id,
    ]);
    expect(source.endpoints).toEqual([endpoints[1]]);
    expect(source.updatedAt).toBeGreaterThan(0);

    expect(target.endpoints).toHaveLength(3);
    expect(target.endpoints.slice(0, 1)).toEqual([
      expect.objectContaining({ name: "Existing" }),
    ]);
    expect(target.endpoints.slice(1)).toEqual([endpoints[0], endpoints[2]]);
    expect(target.updatedAt).toBeGreaterThan(0);
  });

  it("rejects the same source and target group without moving", () => {
    const { state, source } = twoGroups();

    expect(() =>
      moveEndpoints(state, source.id, [source.endpoints[0]!.id], source.id),
    ).toThrowError(OpError);
    expect(() =>
      moveEndpoints(state, source.id, [source.endpoints[0]!.id], source.id),
    ).toThrowError("source and target group are the same");
    expect(source.endpoints).toHaveLength(3);
  });

  it("rejects an empty selection", () => {
    const { state, source, target } = twoGroups();

    expect(() => moveEndpoints(state, source.id, [], target.id)).toThrowError(
      OpError,
    );
    expect(() => moveEndpoints(state, source.id, [], target.id)).toThrowError(
      "select at least one endpoint to move",
    );
    expect(source.endpoints).toHaveLength(3);
    expect(target.endpoints).toHaveLength(1);
  });

  it("rejects an unknown id and moves nothing", () => {
    const { state, source, target, endpoints } = twoGroups();

    expectNotFound(
      () =>
        moveEndpoints(
          state,
          source.id,
          [endpoints[0]!.id, "missing"],
          target.id,
        ),
      "endpoint missing not found",
    );
    expect(source.endpoints).toHaveLength(3);
    expect(target.endpoints).toHaveLength(1);
  });

  it("throws not_found for an unknown group", () => {
    const { state, source, endpoints } = twoGroups();

    expectNotFound(
      () => moveEndpoints(state, source.id, [endpoints[0]!.id], "missing"),
      "group missing not found",
    );
  });
});

describe("setEndpointsEnabled", () => {
  function threeEndpoints(): {
    state: HammockState;
    group: Group;
    endpoints: Endpoint[];
  } {
    const { state, group } = stateWithGroup();
    const endpoints = ["A", "B", "C"].map((name) =>
      addTestEndpoint(state, group, { name }),
    );
    group.updatedAt = 0;
    return { state, group, endpoints };
  }

  it("changes only the selected endpoints and returns them in group order", () => {
    const { state, group, endpoints } = threeEndpoints();

    const changed = setEndpointsEnabled(
      state,
      group.id,
      [endpoints[2]!.id, endpoints[0]!.id],
      false,
    );

    expect(changed).toEqual([endpoints[0], endpoints[2]]);
    expect(group.endpoints.map((endpoint) => endpoint.enabled)).toEqual([
      false,
      true,
      false,
    ]);
    expect(group.updatedAt).toBeGreaterThan(0);
  });

  it("turns every selected endpoint back on", () => {
    const { state, group, endpoints } = threeEndpoints();
    for (const endpoint of endpoints) endpoint.enabled = false;

    setEndpointsEnabled(
      state,
      group.id,
      endpoints.map((endpoint) => endpoint.id),
      true,
    );

    expect(group.endpoints.every((endpoint) => endpoint.enabled)).toBe(true);
  });

  it("rejects an empty selection", () => {
    const { state, group } = threeEndpoints();

    expect(() => setEndpointsEnabled(state, group.id, [], false)).toThrowError(
      OpError,
    );
    expect(() => setEndpointsEnabled(state, group.id, [], false)).toThrowError(
      "select at least one endpoint to disable",
    );
    expect(group.endpoints.every((endpoint) => endpoint.enabled)).toBe(true);
  });

  it("rejects an unknown id before changing anything", () => {
    const { state, group, endpoints } = threeEndpoints();

    expectNotFound(
      () =>
        setEndpointsEnabled(
          state,
          group.id,
          [endpoints[0]!.id, "missing"],
          false,
        ),
      "endpoint missing not found",
    );
    expect(group.endpoints.every((endpoint) => endpoint.enabled)).toBe(true);
  });

  it("throws not_found for an unknown group", () => {
    const { state, endpoints } = threeEndpoints();

    expectNotFound(
      () => setEndpointsEnabled(state, "missing", [endpoints[0]!.id], false),
      "group missing not found",
    );
  });
});

describe("deleteEndpoints", () => {
  function threeEndpoints(): {
    state: HammockState;
    group: Group;
    endpoints: Endpoint[];
  } {
    const { state, group } = stateWithGroup();
    const endpoints = ["A", "B", "C"].map((name) =>
      addTestEndpoint(state, group, { name }),
    );
    group.updatedAt = 0;
    return { state, group, endpoints };
  }

  it("removes the selection and returns it in its previous group order", () => {
    const { state, group, endpoints } = threeEndpoints();

    const removed = deleteEndpoints(state, group.id, [
      endpoints[2]!.id,
      endpoints[0]!.id,
    ]);

    expect(removed).toEqual([endpoints[0], endpoints[2]]);
    expect(group.endpoints).toEqual([endpoints[1]]);
    expect(group.updatedAt).toBeGreaterThan(0);
  });

  it("rejects an empty selection", () => {
    const { state, group } = threeEndpoints();

    expect(() => deleteEndpoints(state, group.id, [])).toThrowError(OpError);
    expect(() => deleteEndpoints(state, group.id, [])).toThrowError(
      "select at least one endpoint to delete",
    );
    expect(group.endpoints).toHaveLength(3);
  });

  it("rejects an unknown id and deletes nothing", () => {
    const { state, group, endpoints } = threeEndpoints();

    expectNotFound(
      () => deleteEndpoints(state, group.id, [endpoints[0]!.id, "missing"]),
      "endpoint missing not found",
    );
    expect(group.endpoints).toHaveLength(3);
  });

  it("throws not_found for an unknown group", () => {
    const { state, endpoints } = threeEndpoints();

    expectNotFound(
      () => deleteEndpoints(state, "missing", [endpoints[0]!.id]),
      "group missing not found",
    );
  });
});
