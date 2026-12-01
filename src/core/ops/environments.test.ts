import { describe, expect, it } from "vitest";

import { createDefaultState } from "../defaults";
import type { Group, HammockState } from "../model";
import {
  addEnvironment,
  deleteEnvironment,
  renameEnvironment,
  setActiveEnvironment,
  setEnvironmentBaseUrl,
  setEnvironmentVariables,
} from "./environments";
import { OpError } from "./errors";
import { BASE_URL_KEY, createGroup } from "./groups";

function stateWithGroup(): { state: HammockState; group: Group } {
  const state = createDefaultState();
  const group = createGroup(state, "Group");
  return { state, group };
}

function expectNotFound(fn: () => unknown, message: string): void {
  expect(fn).toThrowError(OpError);
  expect(fn).toThrowError(message);
}

describe("addEnvironment", () => {
  it("adds an environment with a baseUrl variable and makes it active", () => {
    const { state, group } = stateWithGroup();
    group.updatedAt = 0;

    const environment = addEnvironment(
      state,
      group.id,
      "  Staging  ",
      "  https://staging.example.com  ",
    );

    expect(group.environments).toContain(environment);
    expect(environment.name).toBe("Staging");
    expect(environment.variables).toEqual([
      expect.objectContaining({
        key: BASE_URL_KEY,
        value: "https://staging.example.com",
        enabled: true,
      }),
    ]);
    expect(group.activeEnvironmentId).toBe(environment.id);
    expect(group.updatedAt).toBeGreaterThan(0);
  });

  it("falls back to the environment name and omits a blank baseUrl", () => {
    const { state, group } = stateWithGroup();

    const environment = addEnvironment(state, group.id, "   ", "   ");

    expect(environment.name).toBe("Environment");
    expect(environment.variables).toEqual([]);
  });

  it("throws not_found for an unknown group", () => {
    const { state } = stateWithGroup();

    expectNotFound(
      () => addEnvironment(state, "missing", "Staging", ""),
      "group missing not found",
    );
  });
});

describe("renameEnvironment", () => {
  it("renames the environment and bumps updatedAt", () => {
    const { state, group } = stateWithGroup();
    const environment = group.environments[0]!;
    group.updatedAt = 0;

    renameEnvironment(state, group.id, environment.id, "  Local  ");

    expect(environment.name).toBe("Local");
    expect(group.updatedAt).toBeGreaterThan(0);
  });

  it("ignores a blank name", () => {
    const { state, group } = stateWithGroup();
    const environment = group.environments[0]!;

    renameEnvironment(state, group.id, environment.id, "   ");

    expect(environment.name).toBe("local");
  });

  it("throws not_found for an unknown environment", () => {
    const { state, group } = stateWithGroup();

    expectNotFound(
      () => renameEnvironment(state, group.id, "missing", "Name"),
      "environment missing not found",
    );
  });
});

describe("deleteEnvironment", () => {
  it("falls back to the first environment when the active one is deleted", () => {
    const { state, group } = stateWithGroup();
    const local = group.environments[0]!;
    const staging = addEnvironment(state, group.id, "Staging", "");

    deleteEnvironment(state, group.id, staging.id);

    expect(group.environments).toEqual([local]);
    expect(group.activeEnvironmentId).toBe(local.id);
  });

  it("clears the active environment when the last one is deleted", () => {
    const { state, group } = stateWithGroup();

    deleteEnvironment(state, group.id, group.environments[0]!.id);

    expect(group.environments).toEqual([]);
    expect(group.activeEnvironmentId).toBeNull();
  });

  it("throws not_found for an unknown environment", () => {
    const { state, group } = stateWithGroup();

    expectNotFound(
      () => deleteEnvironment(state, group.id, "missing"),
      "environment missing not found",
    );
  });
});

describe("setActiveEnvironment", () => {
  it("points the group at the environment", () => {
    const { state, group } = stateWithGroup();
    const staging = addEnvironment(state, group.id, "Staging", "");

    setActiveEnvironment(state, group.id, group.environments[0]!.id);

    expect(group.activeEnvironmentId).toBe(group.environments[0]!.id);
    expect(staging.id).not.toBe(group.activeEnvironmentId);
  });

  it("throws not_found for an unknown environment", () => {
    const { state, group } = stateWithGroup();

    expectNotFound(
      () => setActiveEnvironment(state, group.id, "missing"),
      "environment missing not found",
    );
  });
});

describe("setEnvironmentBaseUrl", () => {
  it("updates and enables the existing baseUrl variable", () => {
    const { state, group } = stateWithGroup();
    const environment = group.environments[0]!;
    const variable = environment.variables[0]!;
    variable.enabled = false;

    setEnvironmentBaseUrl(
      state,
      group.id,
      environment.id,
      "  https://api.example.com  ",
    );

    expect(variable.value).toBe("https://api.example.com");
    expect(variable.enabled).toBe(true);
    expect(environment.variables).toEqual([variable]);
  });

  it("removes the baseUrl variable when cleared", () => {
    const { state, group } = stateWithGroup();
    const environment = group.environments[0]!;

    setEnvironmentBaseUrl(state, group.id, environment.id, "   ");

    expect(
      environment.variables.some((variable) => variable.key === BASE_URL_KEY),
    ).toBe(false);
  });

  it("adds a baseUrl variable when none exists", () => {
    const { state, group } = stateWithGroup();
    const environment = group.environments[0]!;
    environment.variables = [];

    setEnvironmentBaseUrl(
      state,
      group.id,
      environment.id,
      "https://api.example.com",
    );

    expect(environment.variables).toEqual([
      expect.objectContaining({
        key: BASE_URL_KEY,
        value: "https://api.example.com",
        enabled: true,
      }),
    ]);
  });

  it("throws not_found for an unknown environment", () => {
    const { state, group } = stateWithGroup();

    expectNotFound(
      () => setEnvironmentBaseUrl(state, group.id, "missing", ""),
      "environment missing not found",
    );
  });
});

describe("setEnvironmentVariables", () => {
  it("keeps the baseUrl variable ahead of the provided variables", () => {
    const { state, group } = stateWithGroup();
    const environment = group.environments[0]!;
    const baseUrl = environment.variables[0]!;

    setEnvironmentVariables(state, group.id, environment.id, [
      { id: "token", key: "token", value: "abc", enabled: true },
      { id: "attempt", key: BASE_URL_KEY, value: "ignored", enabled: true },
    ]);

    expect(environment.variables).toEqual([
      baseUrl,
      { id: "token", key: "token", value: "abc", enabled: true },
    ]);
  });

  it("throws not_found for an unknown environment", () => {
    const { state, group } = stateWithGroup();

    expectNotFound(
      () => setEnvironmentVariables(state, group.id, "missing", []),
      "environment missing not found",
    );
  });
});
