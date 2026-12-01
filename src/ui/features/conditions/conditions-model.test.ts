import { describe, expect, it } from "vitest";

import type { Endpoint } from "@/core/model";
import {
  createCondition,
  createConditionGroup,
  hasConditionLeaf,
  hidesValue,
  needsKey,
  operatorsFor,
  showsCaseSensitivity,
  sourceOptionsFor,
  usesCodeEditor,
  withOperator,
  withSource,
} from "./conditions-model";
import type { ConditionSource } from "./conditions-model";

describe("condition operators", () => {
  it("limits hit count to numeric comparisons", () => {
    expect(operatorsFor("hit-count")).toEqual([
      "equals",
      "not-equals",
      "gt",
      "gte",
      "lt",
      "lte",
    ]);
  });

  it("offers json-schema only for body-json", () => {
    expect(operatorsFor("body-json")).toContain("json-schema");
    expect(operatorsFor("body-text")).not.toContain("json-schema");
    expect(operatorsFor("query")).not.toContain("json-schema");
  });

  it("keeps exists operators value-free", () => {
    expect(hidesValue("exists")).toBe(true);
    expect(hidesValue("not-exists")).toBe(true);
    expect(hidesValue("equals")).toBe(false);
    expect(usesCodeEditor("json-schema")).toBe(true);
  });

  it("shows case sensitivity only for text comparisons", () => {
    expect(showsCaseSensitivity("query", "contains")).toBe(true);
    expect(showsCaseSensitivity("query", "exists")).toBe(false);
    expect(showsCaseSensitivity("hit-count", "equals")).toBe(false);
    expect(showsCaseSensitivity("body-json", "gt")).toBe(false);
  });
});

describe("condition edits", () => {
  it("drops the key for sources without one", () => {
    const condition = { ...createCondition("query"), key: "page" };
    const next = withSource(condition, "hit-count");
    expect(next.key).toBe("");
    expect(needsKey("hit-count")).toBe(false);
    expect(needsKey("query")).toBe(true);
  });

  it("falls back to a valid operator when the source changes", () => {
    const condition = withOperator(createCondition("query"), "contains");
    const next = withSource(condition, "hit-count");
    expect(next.operator).toBe("equals");
  });

  it("seeds a json-schema value and keeps an existing one", () => {
    const empty = withOperator(createCondition("body-json"), "json-schema");
    expect(empty.value).toBe("{}");
    const filled = withOperator(
      { ...empty, value: '{"type":"object"}' },
      "json-schema",
    );
    expect(filled.value).toBe('{"type":"object"}');
  });

  it("marks the tree only when a leaf condition exists", () => {
    const group = createConditionGroup();
    expect(hasConditionLeaf(null)).toBe(false);
    expect(hasConditionLeaf(group)).toBe(false);
    expect(
      hasConditionLeaf({ ...group, items: [createConditionGroup()] }),
    ).toBe(false);
    expect(
      hasConditionLeaf({
        ...group,
        items: [createConditionGroup(), createCondition()],
      }),
    ).toBe(true);
  });
});

describe("source options", () => {
  const BODY_SOURCES: ConditionSource[] = [
    "body-json",
    "body-form",
    "body-text",
  ];
  const METHODS: readonly Endpoint["method"][] = [
    "GET",
    "POST",
    "PUT",
    "PATCH",
    "DELETE",
    "HEAD",
    "OPTIONS",
    "ANY",
  ];

  function values(
    method: Endpoint["method"],
    current?: ConditionSource,
  ): readonly ConditionSource[] {
    return sourceOptionsFor(method, current).map((option) => option.value);
  }

  it("drops query and path param for every method", () => {
    for (const method of METHODS) {
      expect(values(method)).not.toContain("query");
      expect(values(method)).not.toContain("path-param");
    }
  });

  it("offers body sources only to methods that send a body", () => {
    expect(values("GET")).not.toEqual(expect.arrayContaining(BODY_SOURCES));
    expect(values("HEAD")).not.toEqual(expect.arrayContaining(BODY_SOURCES));
    expect(values("POST")).toEqual(expect.arrayContaining(BODY_SOURCES));
    expect(values("ANY")).toEqual(expect.arrayContaining(BODY_SOURCES));
  });

  it("appends a current source that the method hides", () => {
    expect(values("GET", "query")).toContain("query");
    expect(values("GET", "body-json")).toContain("body-json");
    expect(
      values("POST", "header").filter((value) => value === "header"),
    ).toHaveLength(1);
  });
});
