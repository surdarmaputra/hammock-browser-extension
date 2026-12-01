import { describe, expect, it } from "vitest";
import { createVariant } from "./defaults";
import {
  EndpointSchema,
  HammockStateSchema,
  type Endpoint,
  type Variable,
} from "./model";

function endpoint(overrides: Partial<Endpoint> = {}): Endpoint {
  const variant = createVariant("Default");
  return {
    id: "endpoint",
    name: "",
    enabled: true,
    method: "GET",
    url: "/api/ping",
    urlMatch: "path",
    tags: [],
    selection: "active",
    activeVariantId: variant.id,
    variants: [variant],
    ...overrides,
  };
}

function variable(key: string): Variable {
  return { id: key, key, value: "", enabled: true };
}

describe("EndpointSchema", () => {
  it("accepts a valid endpoint", () => {
    expect(EndpointSchema.safeParse(endpoint()).success).toBe(true);
  });

  it("rejects a dangling activeVariantId", () => {
    const result = EndpointSchema.safeParse(
      endpoint({ activeVariantId: "missing" }),
    );

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(
        result.error.issues.map((issue) => issue.path.join(".")),
      ).toContain("activeVariantId");
    }
  });

  it("rejects empty variants", () => {
    expect(EndpointSchema.safeParse(endpoint({ variants: [] })).success).toBe(
      false,
    );
  });

  it("accepts nested condition groups", () => {
    const cond = {
      id: "condition",
      source: "query",
      key: "page",
      operator: "equals",
      value: "1",
      caseSensitive: false,
    } as const;
    const variant = endpoint().variants[0]!;
    const parsed = EndpointSchema.safeParse(
      endpoint({
        activeVariantId: variant.id,
        variants: [
          {
            ...variant,
            conditions: {
              id: "outer",
              op: "and",
              items: [{ id: "inner", op: "or", items: [cond] }],
            },
          },
        ],
      }),
    );

    expect(parsed.success).toBe(true);
  });
});

describe("HammockStateSchema", () => {
  it("rejects duplicate variable keys in one scope", () => {
    const result = HammockStateSchema.safeParse({
      schemaVersion: 1,
      settings: { enabled: true, logLevel: "hits" },
      globalVariables: [variable("token"), variable("token")],
      groups: [],
    });

    expect(result.success).toBe(false);
  });

  it("allows the same variable key in different scopes", () => {
    const result = HammockStateSchema.safeParse({
      schemaVersion: 1,
      settings: { enabled: true, logLevel: "hits" },
      globalVariables: [variable("token")],
      groups: [
        {
          id: "group",
          name: "Payments",
          enabled: true,
          sites: [],
          variables: [variable("token")],
          environments: [
            { id: "env", name: "staging", variables: [variable("token")] },
          ],
          activeEnvironmentId: null,
          endpoints: [],
          createdAt: 0,
          updatedAt: 0,
        },
      ],
    });

    expect(result.success).toBe(true);
  });
});
