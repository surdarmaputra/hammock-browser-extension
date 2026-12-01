import { describe, expect, it } from "vitest";

import { createDefaultState } from "../defaults";
import type { Group, HammockState, Variable } from "../model";
import { OpError } from "./errors";
import { createGroup } from "./groups";
import {
  deleteVariable,
  setVariables,
  upsertVariable,
  type VariableScope,
} from "./variables";

function stateWithGroup(): { state: HammockState; group: Group } {
  const state = createDefaultState();
  const group = createGroup(state, "Group");
  return { state, group };
}

function expectNotFound(fn: () => unknown, message: string): void {
  expect(fn).toThrowError(OpError);
  expect(fn).toThrowError(message);
}

describe("setVariables", () => {
  it("replaces global variables with copies", () => {
    const { state } = stateWithGroup();
    const variables: Variable[] = [
      { id: "one", key: "token", value: "abc", enabled: true },
    ];

    setVariables(state, { kind: "global" }, variables);

    expect(state.globalVariables).toEqual(variables);
    expect(state.globalVariables[0]).not.toBe(variables[0]);
  });

  it("replaces group variables and bumps updatedAt", () => {
    const { state, group } = stateWithGroup();
    group.updatedAt = 0;

    setVariables(state, { kind: "group", groupId: group.id }, [
      { id: "one", key: "token", value: "abc", enabled: true },
    ]);

    expect(group.variables).toEqual([
      { id: "one", key: "token", value: "abc", enabled: true },
    ]);
    expect(group.updatedAt).toBeGreaterThan(0);
  });

  it("replaces environment variables and bumps updatedAt", () => {
    const { state, group } = stateWithGroup();
    const environment = group.environments[0]!;
    group.updatedAt = 0;

    setVariables(
      state,
      { kind: "environment", groupId: group.id, environmentId: environment.id },
      [{ id: "one", key: "token", value: "abc", enabled: true }],
    );

    expect(environment.variables).toEqual([
      { id: "one", key: "token", value: "abc", enabled: true },
    ]);
    expect(group.updatedAt).toBeGreaterThan(0);
  });

  it("throws not_found for an unknown scope owner", () => {
    const { state } = stateWithGroup();
    const missingGroup: VariableScope = { kind: "group", groupId: "missing" };

    expectNotFound(
      () => setVariables(state, missingGroup, []),
      "group missing not found",
    );
    expectNotFound(
      () =>
        setVariables(
          state,
          { kind: "environment", groupId: "missing", environmentId: "env" },
          [],
        ),
      "group missing not found",
    );
  });
});

describe("upsertVariable", () => {
  it("appends a new variable with an id and enabled default", () => {
    const { state } = stateWithGroup();

    const variable = upsertVariable(
      state,
      { kind: "global" },
      {
        key: "token",
        value: "abc",
      },
    );

    expect(variable.id).not.toBe("");
    expect(variable.enabled).toBe(true);
    expect(state.globalVariables).toEqual([variable]);
  });

  it("updates an existing key in place without duplicating it", () => {
    const { state, group } = stateWithGroup();
    const existing: Variable = {
      id: "existing",
      key: "token",
      value: "before",
      enabled: true,
    };
    group.variables = [existing];
    group.updatedAt = 0;

    const variable = upsertVariable(
      state,
      { kind: "group", groupId: group.id },
      { key: "token", value: "after", enabled: false },
    );

    expect(variable).toBe(existing);
    expect(group.variables).toEqual([
      { id: "existing", key: "token", value: "after", enabled: false },
    ]);
    expect(group.updatedAt).toBeGreaterThan(0);
  });

  it("keeps the first match when the stored scope has duplicate keys", () => {
    const { state } = stateWithGroup();
    state.globalVariables = [
      { id: "first", key: "token", value: "one", enabled: true },
      { id: "second", key: "token", value: "two", enabled: true },
    ];

    upsertVariable(
      state,
      { kind: "global" },
      {
        key: "token",
        value: "three",
      },
    );

    expect(state.globalVariables).toHaveLength(2);
    expect(state.globalVariables.map((variable) => variable.value)).toEqual([
      "three",
      "two",
    ]);
  });

  it("throws not_found for an unknown environment", () => {
    const { state, group } = stateWithGroup();

    expectNotFound(
      () =>
        upsertVariable(
          state,
          {
            kind: "environment",
            groupId: group.id,
            environmentId: "missing",
          },
          { key: "token", value: "abc" },
        ),
      "environment missing not found",
    );
  });
});

describe("deleteVariable", () => {
  it("removes a variable and bumps updatedAt for group scopes", () => {
    const { state, group } = stateWithGroup();
    group.variables = [
      { id: "keep", key: "keep", value: "1", enabled: true },
      { id: "drop", key: "drop", value: "2", enabled: true },
    ];
    group.updatedAt = 0;

    deleteVariable(state, { kind: "group", groupId: group.id }, "drop");

    expect(group.variables).toEqual([
      { id: "keep", key: "keep", value: "1", enabled: true },
    ]);
    expect(group.updatedAt).toBeGreaterThan(0);
  });

  it("throws not_found when the key is absent", () => {
    const { state } = stateWithGroup();

    expectNotFound(
      () => deleteVariable(state, { kind: "global" }, "missing"),
      "variable missing not found",
    );
  });
});
