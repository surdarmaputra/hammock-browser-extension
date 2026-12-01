import { describe, expect, it } from "vitest";

import {
  createCondition,
  createConditionGroup,
  hasConditionLeaf,
  hidesValue,
  needsKey,
  operatorsFor,
  showsCaseSensitivity,
  usesCodeEditor,
  withOperator,
  withSource,
} from "./conditions-model";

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
