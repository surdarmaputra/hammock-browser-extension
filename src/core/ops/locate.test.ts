import { describe, expect, it } from "vitest";

import {
  createDefaultState,
  createEndpoint,
  createGroup,
  createVariant,
} from "../defaults";
import type { Environment, HammockState } from "../model";
import { OpError } from "./errors";
import {
  findEndpoint,
  findEnvironment,
  findGroup,
  findVariant,
} from "./locate";

function makeState(): {
  state: HammockState;
  groupId: string;
  environmentId: string;
  endpointId: string;
  variantId: string;
} {
  const state = createDefaultState();
  const group = createGroup("Group");
  const environment: Environment = {
    id: "environment",
    name: "local",
    variables: [],
  };
  const variant = createVariant("Variant");
  const endpoint = createEndpoint({ variants: [variant] });
  group.environments = [environment];
  group.endpoints = [endpoint];
  state.groups = [group];
  return {
    state,
    groupId: group.id,
    environmentId: environment.id,
    endpointId: endpoint.id,
    variantId: variant.id,
  };
}

function expectNotFound(fn: () => unknown, message: string): void {
  expect(fn).toThrowError(OpError);
  expect(fn).toThrowError(message);
}

describe("findGroup", () => {
  it("returns the matching group", () => {
    const { state, groupId } = makeState();

    expect(findGroup(state, groupId).id).toBe(groupId);
  });

  it("throws not_found for an unknown group", () => {
    const { state } = makeState();

    expectNotFound(
      () => findGroup(state, "missing"),
      "group missing not found",
    );
  });
});

describe("findEnvironment", () => {
  it("returns the group and its environment", () => {
    const { state, groupId, environmentId } = makeState();

    const found = findEnvironment(state, groupId, environmentId);

    expect(found.group.id).toBe(groupId);
    expect(found.environment.id).toBe(environmentId);
  });

  it("throws not_found for an unknown environment", () => {
    const { state, groupId } = makeState();

    expectNotFound(
      () => findEnvironment(state, groupId, "missing"),
      "environment missing not found",
    );
  });
});

describe("findEndpoint", () => {
  it("returns the endpoint and its index", () => {
    const { state, groupId, endpointId } = makeState();

    const found = findEndpoint(state, groupId, endpointId);

    expect(found.endpoint.id).toBe(endpointId);
    expect(found.index).toBe(0);
  });

  it("throws not_found for an unknown endpoint", () => {
    const { state, groupId } = makeState();

    expectNotFound(
      () => findEndpoint(state, groupId, "missing"),
      "endpoint missing not found",
    );
  });
});

describe("findVariant", () => {
  it("returns the variant and its index", () => {
    const { state, groupId, endpointId, variantId } = makeState();

    const found = findVariant(state, groupId, endpointId, variantId);

    expect(found.variant.id).toBe(variantId);
    expect(found.index).toBe(0);
  });

  it("throws not_found for an unknown variant", () => {
    const { state, groupId, endpointId } = makeState();

    expectNotFound(
      () => findVariant(state, groupId, endpointId, "missing"),
      "variant missing not found",
    );
  });
});
