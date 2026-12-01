import { describe, expect, it } from "vitest";

import { createDefaultState, createEndpoint, createVariant } from "../defaults";
import type { ConditionGroup, Endpoint, Group, HammockState } from "../model";
import {
  addEndpoint,
  deleteEndpoint,
  duplicateEndpoint,
  moveEndpoint,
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
