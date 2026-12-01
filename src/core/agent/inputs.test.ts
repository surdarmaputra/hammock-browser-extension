import { describe, expect, it } from "vitest";

import {
  ConditionGroupInputSchema,
  VariantResponseInputSchema,
  toConditionGroup,
  toVariantResponse,
} from "./inputs";

interface TreeNode {
  id?: string;
  op?: string;
  items?: TreeNode[];
}

function collectIds(node: TreeNode, ids: string[] = []): string[] {
  if (node.id !== undefined) ids.push(node.id);
  node.items?.forEach((item) => collectIds(item, ids));
  return ids;
}

describe("VariantResponseInputSchema", () => {
  it("fills the mock defaults an agent may omit", () => {
    const parsed = VariantResponseInputSchema.parse({ kind: "mock" });

    expect(parsed).toEqual({
      kind: "mock",
      status: 200,
      statusText: "",
      headers: [],
      body: { type: "json", content: "{}" },
      delay: { mode: "none" },
    });
  });

  it("defaults the delay of passthrough and failure responses", () => {
    expect(
      VariantResponseInputSchema.parse({ kind: "passthrough" }),
    ).toMatchObject({ kind: "passthrough", delay: { mode: "none" } });
    expect(
      VariantResponseInputSchema.parse({
        kind: "failure",
        failure: "timeout",
      }),
    ).toMatchObject({
      kind: "failure",
      failure: "timeout",
      delay: { mode: "none" },
    });
  });
});

describe("toVariantResponse", () => {
  it("assigns ids to headers and defaults them to enabled", () => {
    const parsed = VariantResponseInputSchema.parse({
      kind: "mock",
      headers: [{ key: "x-agent", value: "hammock" }],
    });

    const response = toVariantResponse(parsed);

    expect(response.kind).toBe("mock");
    if (response.kind !== "mock") return;
    expect(response.headers).toEqual([
      {
        id: expect.any(String),
        key: "x-agent",
        value: "hammock",
        enabled: true,
      },
    ]);
  });
});

describe("toConditionGroup", () => {
  it("assigns fresh ids to nested groups and conditions", () => {
    const parsed = ConditionGroupInputSchema.parse({
      op: "and",
      items: [
        {
          source: "query",
          key: "page",
          operator: "equals",
          value: "1",
        },
        {
          op: "or",
          items: [
            {
              source: "header",
              key: "x-tier",
              operator: "exists",
              value: "",
            },
          ],
        },
      ],
    });

    const conditions = toConditionGroup(parsed);
    const ids = collectIds(conditions);

    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    expect(ids).not.toContain(undefined);
    expect(conditions.items[0]).toMatchObject({ caseSensitive: false });
  });
});
