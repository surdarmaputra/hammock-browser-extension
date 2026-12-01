import { nanoid } from "nanoid";

import type { Condition, ConditionGroup, Endpoint } from "@/core/model";

export type ConditionSource = Condition["source"];
export type ConditionOperator = Condition["operator"];

/** Visual nesting limit: the root group is depth 1. */
export const MAX_GROUP_DEPTH = 3;

const ALL_SOURCE_OPTIONS: ReadonlyArray<{
  value: ConditionSource;
  label: string;
}> = [
  { value: "method", label: "Method" },
  { value: "path-param", label: "Path param" },
  { value: "query", label: "Query" },
  { value: "header", label: "Header" },
  { value: "cookie", label: "Cookie" },
  { value: "body-json", label: "Body JSON" },
  { value: "body-form", label: "Body form" },
  { value: "body-text", label: "Body text" },
  { value: "hit-count", label: "Hit count" },
];

/** Query and path params now live in the URL pattern (SPEC §4.1, §6.1). */
const URL_SOURCES: readonly ConditionSource[] = ["path-param", "query"];

const BODY_SOURCES: readonly ConditionSource[] = [
  "body-json",
  "body-form",
  "body-text",
];

/**
 * Sources the builder offers for a method (SPEC §6.1). `current` is appended
 * when the method hides it, so a stored condition still renders and can be
 * changed or removed instead of disappearing.
 */
export function sourceOptionsFor(
  method: Endpoint["method"],
  current?: ConditionSource,
): ReadonlyArray<{ value: ConditionSource; label: string }> {
  const sendsBody = method !== "GET" && method !== "HEAD";
  const options = ALL_SOURCE_OPTIONS.filter(
    (option) =>
      !URL_SOURCES.includes(option.value) &&
      (sendsBody || !BODY_SOURCES.includes(option.value)),
  );
  if (
    current !== undefined &&
    !options.some((option) => option.value === current)
  ) {
    const legacy = ALL_SOURCE_OPTIONS.find(
      (option) => option.value === current,
    );
    if (legacy) options.push(legacy);
  }
  return options;
}

export const OPERATOR_LABELS: Record<ConditionOperator, string> = {
  equals: "equals",
  "not-equals": "does not equal",
  contains: "contains",
  "not-contains": "does not contain",
  "starts-with": "starts with",
  "ends-with": "ends with",
  regex: "matches regex",
  exists: "exists",
  "not-exists": "does not exist",
  gt: "is greater than",
  gte: "is at least",
  lt: "is less than",
  lte: "is at most",
  in: "is one of",
  "json-schema": "matches JSON schema",
};

const STRING_OPERATORS: readonly ConditionOperator[] = [
  "equals",
  "not-equals",
  "contains",
  "not-contains",
  "starts-with",
  "ends-with",
  "regex",
  "in",
  "exists",
  "not-exists",
];

const NUMERIC_OPERATORS: readonly ConditionOperator[] = [
  "equals",
  "not-equals",
  "gt",
  "gte",
  "lt",
  "lte",
];

/** Operators that compare text and therefore honour `caseSensitive`. */
const CASE_SENSITIVE_OPERATORS: readonly ConditionOperator[] = [
  "equals",
  "not-equals",
  "contains",
  "not-contains",
  "starts-with",
  "ends-with",
  "regex",
  "in",
];

const OPERATORS_BY_SOURCE: Record<
  ConditionSource,
  readonly ConditionOperator[]
> = {
  method: STRING_OPERATORS,
  "path-param": STRING_OPERATORS,
  query: STRING_OPERATORS,
  header: STRING_OPERATORS,
  cookie: STRING_OPERATORS,
  "body-json": [...STRING_OPERATORS, "gt", "gte", "lt", "lte", "json-schema"],
  "body-form": STRING_OPERATORS,
  "body-text": STRING_OPERATORS,
  "hit-count": NUMERIC_OPERATORS,
};

export function operatorsFor(
  source: ConditionSource,
): readonly ConditionOperator[] {
  return OPERATORS_BY_SOURCE[source];
}

/** SPEC §6.1: `key` is empty for method, body-text and hit-count. */
export function needsKey(source: ConditionSource): boolean {
  return (
    source !== "method" && source !== "body-text" && source !== "hit-count"
  );
}

export function hidesValue(operator: ConditionOperator): boolean {
  return operator === "exists" || operator === "not-exists";
}

export function usesCodeEditor(operator: ConditionOperator): boolean {
  return operator === "json-schema";
}

export function showsCaseSensitivity(
  source: ConditionSource,
  operator: ConditionOperator,
): boolean {
  return source !== "hit-count" && CASE_SENSITIVE_OPERATORS.includes(operator);
}

export function keyPlaceholder(source: ConditionSource): string {
  switch (source) {
    case "body-json":
      return "user.email";
    case "header":
      return "Header name";
    case "cookie":
      return "Cookie name";
    case "body-form":
      return "Field name";
    default:
      return "Name";
  }
}

export function valuePlaceholder(
  source: ConditionSource,
  operator: ConditionOperator,
): string {
  if (operator === "in") return "a, b, c";
  if (operator === "regex") return "Pattern";
  if (source === "method") return "GET";
  if (source === "hit-count") return "0";
  if (operator === "json-schema") return "{}";
  return "Value";
}

export function createCondition(source: ConditionSource = "header"): Condition {
  return {
    id: nanoid(),
    source,
    key: "",
    operator: operatorsFor(source)[0]!,
    value: "",
    caseSensitive: false,
  };
}

export function createConditionGroup(): ConditionGroup {
  return { id: nanoid(), op: "and", items: [] };
}

function defaultValue(operator: ConditionOperator, value: string): string {
  if (operator === "json-schema" && !value.trim()) return "{}";
  return value;
}

/** Keep the operator valid for a source; drop the key where SPEC §6.1 has none. */
export function withSource(
  condition: Condition,
  source: ConditionSource,
): Condition {
  const operators = operatorsFor(source);
  const operator = operators.includes(condition.operator)
    ? condition.operator
    : operators[0]!;
  return {
    ...condition,
    source,
    operator,
    key: needsKey(source) ? condition.key : "",
    value: defaultValue(operator, condition.value),
  };
}

export function withOperator(
  condition: Condition,
  operator: ConditionOperator,
): Condition {
  return {
    ...condition,
    operator,
    value: defaultValue(operator, condition.value),
  };
}

export function isConditionGroup(
  item: Condition | ConditionGroup,
): item is ConditionGroup {
  return "op" in item;
}

/** True when at least one leaf condition exists anywhere in the tree. */
export function hasConditionLeaf(conditions: ConditionGroup | null): boolean {
  if (conditions === null) return false;
  return conditions.items.some((item) =>
    isConditionGroup(item) ? hasConditionLeaf(item) : true,
  );
}
