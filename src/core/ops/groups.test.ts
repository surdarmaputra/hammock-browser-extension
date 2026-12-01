import { describe, expect, it } from "vitest";

import { createDefaultState, createEndpoint, createVariant } from "../defaults";
import type { ConditionGroup, Group, HammockState } from "../model";
import { OpError } from "./errors";
import {
  BASE_URL_KEY,
  DEFAULT_BASE_URL,
  DEFAULT_GROUP_NAME,
  DEFAULT_SITE,
  addSite,
  createGroup,
  deleteGroup,
  duplicateGroup,
  moveGroup,
  removeSite,
  renameGroup,
  setGroupEnabled,
} from "./groups";

function stateWithGroups(...names: string[]): {
  state: HammockState;
  groups: Group[];
} {
  const state = createDefaultState();
  const groups = names.map((name) => createGroup(state, name));
  return { state, groups };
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

describe("createGroup", () => {
  it("creates the default environment and site", () => {
    const state = createDefaultState();

    const group = createGroup(state, "  Checkout  ");

    expect(state.groups).toEqual([group]);
    expect(group.name).toBe("Checkout");
    expect(group.enabled).toBe(true);
    expect(group.sites).toEqual([DEFAULT_SITE]);
    expect(group.environments).toHaveLength(1);
    expect(group.activeEnvironmentId).toBe(group.environments[0]!.id);
    expect(group.environments[0]!.variables).toEqual([
      expect.objectContaining({
        key: BASE_URL_KEY,
        value: DEFAULT_BASE_URL,
        enabled: true,
      }),
    ]);
  });

  it("falls back to the default name for blank input", () => {
    const state = createDefaultState();

    expect(createGroup(state, "   ").name).toBe(DEFAULT_GROUP_NAME);
  });
});

describe("renameGroup", () => {
  it("renames the group and bumps updatedAt", () => {
    const { state, groups } = stateWithGroups("Before");
    groups[0]!.updatedAt = 0;

    renameGroup(state, groups[0]!.id, "  After  ");

    expect(groups[0]!.name).toBe("After");
    expect(groups[0]!.updatedAt).toBeGreaterThan(0);
  });

  it("ignores a blank name", () => {
    const { state, groups } = stateWithGroups("Before");

    renameGroup(state, groups[0]!.id, "   ");

    expect(groups[0]!.name).toBe("Before");
  });

  it("throws not_found for an unknown group", () => {
    const { state } = stateWithGroups("Group");

    expectNotFound(
      () => renameGroup(state, "missing", "Name"),
      "group missing not found",
    );
  });
});

describe("duplicateGroup", () => {
  it("copies the group with fresh ids and a copy name", () => {
    const { state, groups } = stateWithGroups("Source");
    const source = groups[0]!;
    source.variables = [
      { id: "source-variable", key: "token", value: "abc", enabled: true },
    ];
    const conditions: ConditionGroup = {
      id: "source-root",
      op: "and",
      items: [
        {
          id: "source-condition",
          source: "query",
          key: "q",
          operator: "equals",
          value: "1",
          caseSensitive: false,
        },
        {
          id: "source-nested",
          op: "or",
          items: [
            {
              id: "source-nested-condition",
              source: "header",
              key: "accept",
              operator: "contains",
              value: "json",
              caseSensitive: false,
            },
          ],
        },
      ],
    };
    const variant = createVariant("Only");
    variant.conditions = conditions;
    source.endpoints = [createEndpoint({ variants: [variant] })];

    const copy = duplicateGroup(state, source.id);

    expect(state.groups).toEqual([source, copy]);
    expect(copy.id).not.toBe(source.id);
    expect(copy.name).toBe("Source copy");
    expect(copy.createdAt).toBe(copy.updatedAt);

    const sourceIds = new Set(collectIds(source));
    const copyIds = collectIds(copy);
    expect(copyIds).toHaveLength(sourceIds.size);
    expect(copyIds.some((id) => sourceIds.has(id))).toBe(false);
    expect(copy.activeEnvironmentId).toBe(copy.environments[0]!.id);
    expect(copy.endpoints[0]!.activeVariantId).toBe(
      copy.endpoints[0]!.variants[0]!.id,
    );
  });

  it("throws not_found for an unknown group", () => {
    const { state } = stateWithGroups("Group");

    expectNotFound(
      () => duplicateGroup(state, "missing"),
      "group missing not found",
    );
  });
});

describe("deleteGroup", () => {
  it("removes the group", () => {
    const { state, groups } = stateWithGroups("First", "Second");

    deleteGroup(state, groups[0]!.id);

    expect(state.groups).toEqual([groups[1]]);
  });

  it("throws not_found for an unknown group", () => {
    const { state } = stateWithGroups("Group");

    expectNotFound(
      () => deleteGroup(state, "missing"),
      "group missing not found",
    );
  });
});

describe("moveGroup", () => {
  it("moves a group up", () => {
    const { state, groups } = stateWithGroups("First", "Second", "Third");

    moveGroup(state, groups[2]!.id, "up");

    expect(state.groups.map((group) => group.name)).toEqual([
      "First",
      "Third",
      "Second",
    ]);
  });

  it("does nothing at the top", () => {
    const { state, groups } = stateWithGroups("First", "Second");

    moveGroup(state, groups[0]!.id, "up");

    expect(state.groups.map((group) => group.name)).toEqual([
      "First",
      "Second",
    ]);
  });

  it("does nothing at the bottom", () => {
    const { state, groups } = stateWithGroups("First", "Second");

    moveGroup(state, groups[1]!.id, "down");

    expect(state.groups.map((group) => group.name)).toEqual([
      "First",
      "Second",
    ]);
  });

  it("throws not_found for an unknown group", () => {
    const { state } = stateWithGroups("Group");

    expectNotFound(
      () => moveGroup(state, "missing", "up"),
      "group missing not found",
    );
  });
});

describe("setGroupEnabled", () => {
  it("toggles the group and bumps updatedAt", () => {
    const { state, groups } = stateWithGroups("Group");
    groups[0]!.updatedAt = 0;

    setGroupEnabled(state, groups[0]!.id, false);

    expect(groups[0]!.enabled).toBe(false);
    expect(groups[0]!.updatedAt).toBeGreaterThan(0);
  });
});

describe("site operations", () => {
  it("adds a site once and bumps updatedAt", () => {
    const { state, groups } = stateWithGroups("Group");
    groups[0]!.updatedAt = 0;

    addSite(state, groups[0]!.id, "https://api.example.com/*");
    addSite(state, groups[0]!.id, "https://api.example.com/*");

    expect(groups[0]!.sites).toEqual([
      DEFAULT_SITE,
      "https://api.example.com/*",
    ]);
    expect(groups[0]!.updatedAt).toBeGreaterThan(0);
  });

  it("removes a site", () => {
    const { state, groups } = stateWithGroups("Group");

    removeSite(state, groups[0]!.id, DEFAULT_SITE);

    expect(groups[0]!.sites).toEqual([]);
  });

  it("throws not_found for an unknown group", () => {
    const { state } = stateWithGroups("Group");

    expectNotFound(
      () => addSite(state, "missing", "https://api.example.com/*"),
      "group missing not found",
    );
    expectNotFound(
      () => removeSite(state, "missing", DEFAULT_SITE),
      "group missing not found",
    );
  });
});
