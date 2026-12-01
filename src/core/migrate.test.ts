import { describe, expect, it } from "vitest";
import { createDefaultState, createEndpoint, createGroup } from "./defaults";
import { migrate } from "./migrate";

function validState() {
  const state = createDefaultState();
  const group = createGroup("Payments");
  group.endpoints.push(createEndpoint({ url: "/api/pay", method: "GET" }));
  state.groups.push(group);
  return state;
}

describe("migrate", () => {
  it("returns defaults for empty storage", () => {
    expect(migrate(undefined)).toEqual({
      state: createDefaultState(),
      recovered: false,
    });
    expect(migrate(null)).toEqual({
      state: createDefaultState(),
      recovered: false,
    });
  });

  it("returns a valid stored state unchanged", () => {
    const state = validState();

    expect(migrate(state)).toEqual({ state, recovered: false });
  });

  it("recovers from data that fails validation", () => {
    const corrupt = {
      schemaVersion: 1,
      settings: { enabled: "yes", logLevel: "hits" },
      globalVariables: [],
      groups: [],
    };

    expect(migrate(corrupt)).toEqual({
      state: createDefaultState(),
      recovered: true,
    });
  });

  it("recovers from an unknown schema version", () => {
    expect(migrate({ ...validState(), schemaVersion: 2 })).toEqual({
      state: createDefaultState(),
      recovered: true,
    });
  });

  it("recovers from a state with a dangling activeVariantId", () => {
    const state = validState();
    state.groups[0]!.endpoints[0]!.activeVariantId = "missing";

    expect(migrate(state)).toEqual({
      state: createDefaultState(),
      recovered: true,
    });
  });
});
