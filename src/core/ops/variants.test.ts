import { describe, expect, it } from "vitest";

import { createDefaultState, createEndpoint, createVariant } from "../defaults";
import type {
  ConditionGroup,
  Endpoint,
  Group,
  HammockState,
  Variant,
  VariantResponse,
} from "../model";
import { OpError } from "./errors";
import { createGroup } from "./groups";
import {
  addVariant,
  deleteVariant,
  duplicateVariant,
  patchVariant,
  renameVariant,
  setActiveVariant,
} from "./variants";

function stateWithEndpoint(variantCount = 1): {
  state: HammockState;
  group: Group;
  endpoint: Endpoint;
} {
  const state = createDefaultState();
  const group = createGroup(state, "Group");
  const variants = Array.from({ length: variantCount }, (_, index) =>
    createVariant(`Variant ${index + 1}`),
  );
  const endpoint = createEndpoint({
    variants,
    activeVariantId: variants[0]!.id,
  });
  group.endpoints.push(endpoint);
  return { state, group, endpoint };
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

type MockResponse = Extract<VariantResponse, { kind: "mock" }>;

function response(): MockResponse {
  return {
    kind: "mock",
    status: 201,
    statusText: "Created",
    headers: [{ id: "header", key: "X-Test", value: "1", enabled: true }],
    body: { type: "json", content: '{"ok":true}' },
    delay: { mode: "fixed", ms: 50 },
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

describe("addVariant", () => {
  it("appends a trimmed variant and bumps updatedAt", () => {
    const { state, group, endpoint } = stateWithEndpoint(1);
    group.updatedAt = 0;

    const variant = addVariant(state, group.id, endpoint.id, "  Success  ");

    expect(endpoint.variants).toContain(variant);
    expect(variant.name).toBe("Success");
    expect(group.updatedAt).toBeGreaterThan(0);
  });

  it("falls back to the default variant name", () => {
    const { state, group, endpoint } = stateWithEndpoint(1);

    expect(addVariant(state, group.id, endpoint.id, "   ").name).toBe(
      "Variant",
    );
  });

  it("throws not_found for an unknown endpoint", () => {
    const { state, group } = stateWithEndpoint(1);

    expectNotFound(
      () => addVariant(state, group.id, "missing", "Name"),
      "endpoint missing not found",
    );
  });
});

describe("renameVariant", () => {
  it("renames the variant and bumps updatedAt", () => {
    const { state, group, endpoint } = stateWithEndpoint(1);
    const variant = endpoint.variants[0]!;
    group.updatedAt = 0;

    const renamed = renameVariant(
      state,
      group.id,
      endpoint.id,
      variant.id,
      "  Success  ",
    );

    expect(renamed).toBe(variant);
    expect(variant.name).toBe("Success");
    expect(group.updatedAt).toBeGreaterThan(0);
  });

  it("ignores a blank name", () => {
    const { state, group, endpoint } = stateWithEndpoint(1);
    const variant = endpoint.variants[0]!;
    group.updatedAt = 0;

    renameVariant(state, group.id, endpoint.id, variant.id, "   ");

    expect(variant.name).toBe("Variant 1");
    expect(group.updatedAt).toBe(0);
  });

  it("throws not_found for an unknown variant", () => {
    const { state, group, endpoint } = stateWithEndpoint(1);

    expectNotFound(
      () => renameVariant(state, group.id, endpoint.id, "missing", "Name"),
      "variant missing not found",
    );
  });
});

describe("duplicateVariant", () => {
  it("inserts a copy after the source with fresh ids", () => {
    const { state, group, endpoint } = stateWithEndpoint(2);
    const source = endpoint.variants[0]!;
    const second = endpoint.variants[1]!;
    const sourceResponse = response();
    source.conditions = conditions();
    source.response = sourceResponse;
    group.updatedAt = 0;

    const copy = duplicateVariant(state, group.id, endpoint.id, source.id);

    expect(endpoint.variants).toEqual([source, copy, second]);
    expect(copy).not.toBe(source);
    expect(copy.id).not.toBe(source.id);
    expect(copy.name).toBe("Variant 1 copy");
    expect(copy.response).toEqual({
      ...sourceResponse,
      headers: [{ ...sourceResponse.headers[0], id: expect.any(String) }],
    });

    const sourceIds = new Set(collectIds(source));
    const copyIds = collectIds(copy);
    expect(copyIds).toHaveLength(sourceIds.size);
    copyIds.forEach((id) => expect(sourceIds.has(id)).toBe(false));
    expect(group.updatedAt).toBeGreaterThan(0);
  });

  it("throws not_found for an unknown variant", () => {
    const { state, group, endpoint } = stateWithEndpoint(1);

    expectNotFound(
      () => duplicateVariant(state, group.id, endpoint.id, "missing"),
      "variant missing not found",
    );
  });
});

describe("deleteVariant", () => {
  it("rejects deleting the last variant", () => {
    const { state, group, endpoint } = stateWithEndpoint(1);
    const variant = endpoint.variants[0]!;
    group.updatedAt = 0;

    expect(() =>
      deleteVariant(state, group.id, endpoint.id, variant.id),
    ).toThrowError(OpError);
    expect(() =>
      deleteVariant(state, group.id, endpoint.id, variant.id),
    ).toThrowError("an endpoint needs at least one variant");
    expect(endpoint.variants).toEqual([variant]);
    expect(group.updatedAt).toBe(0);
  });

  it("re-points activeVariantId when the active variant is deleted", () => {
    const { state, group, endpoint } = stateWithEndpoint(3);
    const active = endpoint.variants[1]!;
    endpoint.activeVariantId = active.id;
    group.updatedAt = 0;

    deleteVariant(state, group.id, endpoint.id, active.id);

    expect(endpoint.variants).toHaveLength(2);
    expect(endpoint.activeVariantId).toBe(endpoint.variants[0]!.id);
    expect(group.updatedAt).toBeGreaterThan(0);
  });

  it("keeps activeVariantId when another variant is deleted", () => {
    const { state, group, endpoint } = stateWithEndpoint(2);
    const active = endpoint.variants[0]!;

    deleteVariant(state, group.id, endpoint.id, endpoint.variants[1]!.id);

    expect(endpoint.activeVariantId).toBe(active.id);
    expect(endpoint.variants).toEqual([active]);
  });

  it("throws not_found for an unknown variant", () => {
    const { state, group, endpoint } = stateWithEndpoint(2);

    expectNotFound(
      () => deleteVariant(state, group.id, endpoint.id, "missing"),
      "variant missing not found",
    );
  });
});

describe("setActiveVariant", () => {
  it("sets the active variant and bumps updatedAt", () => {
    const { state, group, endpoint } = stateWithEndpoint(2);
    const target = endpoint.variants[1]!;
    group.updatedAt = 0;

    setActiveVariant(state, group.id, endpoint.id, target.id);

    expect(endpoint.activeVariantId).toBe(target.id);
    expect(group.updatedAt).toBeGreaterThan(0);
  });

  it("throws not_found for an unknown variant", () => {
    const { state, group, endpoint } = stateWithEndpoint(1);

    expectNotFound(
      () => setActiveVariant(state, group.id, endpoint.id, "missing"),
      "variant missing not found",
    );
  });
});

describe("patchVariant", () => {
  it("replaces the response and conditions and bumps updatedAt", () => {
    const { state, group, endpoint } = stateWithEndpoint(1);
    const variant = endpoint.variants[0]!;
    const nextConditions = conditions();
    const nextResponse = response();
    group.updatedAt = 0;

    const patched = patchVariant(state, group.id, endpoint.id, variant.id, {
      name: "Success",
      conditions: nextConditions,
      response: nextResponse,
    });

    expect(patched).toBe(variant);
    expect(variant.name).toBe("Success");
    expect(variant.conditions).toBe(nextConditions);
    expect(variant.response).toBe(nextResponse);
    expect(group.updatedAt).toBeGreaterThan(0);
  });

  it("clears conditions with an explicit null", () => {
    const { state, group, endpoint } = stateWithEndpoint(1);
    const variant: Variant = endpoint.variants[0]!;
    variant.conditions = conditions();

    patchVariant(state, group.id, endpoint.id, variant.id, {
      conditions: null,
    });

    expect(variant.conditions).toBeNull();
  });

  it("keeps fields the patch omits", () => {
    const { state, group, endpoint } = stateWithEndpoint(1);
    const variant = endpoint.variants[0]!;
    variant.conditions = conditions();

    patchVariant(state, group.id, endpoint.id, variant.id, {
      response: response(),
    });

    expect(variant.name).toBe("Variant 1");
    expect(variant.conditions).toEqual(conditions());
  });

  it("throws not_found for an unknown variant", () => {
    const { state, group, endpoint } = stateWithEndpoint(1);

    expectNotFound(
      () => patchVariant(state, group.id, endpoint.id, "missing", {}),
      "variant missing not found",
    );
  });
});
