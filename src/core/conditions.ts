/**
 * Condition engine (SPEC §6): decide whether a request satisfies a variant's
 * condition tree.
 *
 * Pure and never throws: every failure, including an invalid regex or JSON
 * schema, becomes a `fail:` trace line so the test preview can explain it.
 */

import { Validator } from "@cfworker/json-schema";
import type { Condition, ConditionGroup } from "./model";
import type { MockRequest } from "./match/resolve";
import { readJsonPath } from "./json-path";
import { renderTemplate } from "./template";

export interface EvaluationResult {
  pass: boolean;
  /** One line per evaluated item; `matchedTrace` keeps the passing ones. */
  trace: string[];
}

interface RequestValues {
  found: boolean;
  values: unknown[];
}

const PASS_PREFIX = "pass: ";
const FAIL_PREFIX = "fail: ";

const NEGATED: Record<string, true> = {
  "not-equals": true,
  "not-contains": true,
};

/**
 * Evaluate a condition tree against a request (SPEC §6).
 *
 * `hitCount` is the endpoint's hit count before this request, so the first
 * request sees `0`. Condition values are templated with `variables` first.
 */
export function evaluate(
  group: ConditionGroup,
  req: MockRequest,
  params: Record<string, string> = {},
  hitCount = 0,
  variables: Record<string, string> = {},
): EvaluationResult {
  return evaluateGroup(group, req, params, hitCount, variables);
}

/** The clauses that made a passing group pass, without the `pass:` prefix. */
export function matchedTrace(trace: string[]): string[] {
  return trace
    .filter((line) => line.startsWith(PASS_PREFIX))
    .map((line) => line.slice(PASS_PREFIX.length));
}

function evaluateGroup(
  group: ConditionGroup,
  req: MockRequest,
  params: Record<string, string>,
  hitCount: number,
  variables: Record<string, string>,
): EvaluationResult {
  if (group.items.length === 0) {
    return { pass: true, trace: [`${PASS_PREFIX}empty group`] };
  }

  const results = group.items.map((item) =>
    "op" in item
      ? evaluateGroup(item, req, params, hitCount, variables)
      : evaluateCondition(item, req, params, hitCount, variables),
  );
  const pass =
    group.op === "and"
      ? results.every((result) => result.pass)
      : results.some((result) => result.pass);

  return { pass, trace: results.flatMap((result) => result.trace) };
}

function evaluateCondition(
  condition: Condition,
  req: MockRequest,
  params: Record<string, string>,
  hitCount: number,
  variables: Record<string, string>,
): EvaluationResult {
  const expected = renderTemplate(condition.value, variables);
  const described = describe(condition, expected);

  if (condition.operator === "exists" || condition.operator === "not-exists") {
    const found = readValues(condition, req, params, hitCount).found;
    const pass = condition.operator === "exists" ? found : !found;
    return { pass, trace: [line(pass, described)] };
  }

  if (condition.operator === "json-schema") {
    return evaluateSchema(condition, req, params, described, expected);
  }

  const requestValues = readValues(condition, req, params, hitCount);
  if (!requestValues.found || requestValues.values.length === 0) {
    // A negated operator over no values cannot be failed by any value.
    if (NEGATED[condition.operator] === true) {
      return {
        pass: true,
        trace: [`${PASS_PREFIX}${described} (no values)`],
      };
    }
    return { pass: false, trace: [`${FAIL_PREFIX}${described} (missing)`] };
  }

  if (
    condition.operator === "gt" ||
    condition.operator === "gte" ||
    condition.operator === "lt" ||
    condition.operator === "lte"
  ) {
    return evaluateNumeric(
      condition,
      requestValues.values,
      described,
      expected,
    );
  }

  if (condition.operator === "regex") {
    return evaluateRegex(condition, requestValues.values, described, expected);
  }

  const expectedText = normalize(expected, condition.caseSensitive);
  const wanted =
    condition.operator === "in"
      ? expectedText.split(",").map((part) => part.trim())
      : null;

  const outcomes = requestValues.values.map((value) =>
    compareText(condition, asText(value), expectedText, wanted),
  );
  const pass =
    NEGATED[condition.operator] === true
      ? outcomes.every((outcome) => !outcome)
      : outcomes.some((outcome) => outcome);

  return {
    pass,
    trace: [
      line(
        pass,
        described,
        pass ? undefined : `got ${formatValues(requestValues.values)}`,
      ),
    ],
  };
}

function evaluateNumeric(
  condition: Condition,
  values: unknown[],
  described: string,
  expected: string,
): EvaluationResult {
  const expectedNumber = expected.trim() === "" ? null : Number(expected);
  if (expectedNumber === null || !Number.isFinite(expectedNumber)) {
    return {
      pass: false,
      trace: [`${FAIL_PREFIX}${described} (expected value is not a number)`],
    };
  }

  const pass = values.some((value) => {
    const number = asNumber(value);
    if (number === null) return false;
    switch (condition.operator) {
      case "gt":
        return number > expectedNumber;
      case "gte":
        return number >= expectedNumber;
      case "lt":
        return number < expectedNumber;
      case "lte":
        return number <= expectedNumber;
      default:
        return false;
    }
  });

  return {
    pass,
    trace: [
      line(
        pass,
        described,
        pass ? undefined : `got ${formatValues(values)} (non-numbers fail)`,
      ),
    ],
  };
}

function evaluateRegex(
  condition: Condition,
  values: unknown[],
  described: string,
  pattern: string,
): EvaluationResult {
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, condition.caseSensitive ? "" : "i");
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      pass: false,
      trace: [`${FAIL_PREFIX}${described} (invalid pattern: ${detail})`],
    };
  }

  const pass = values.some((value) => regex.test(asText(value)));
  return {
    pass,
    trace: [
      line(pass, described, pass ? undefined : `got ${formatValues(values)}`),
    ],
  };
}

function evaluateSchema(
  condition: Condition,
  req: MockRequest,
  params: Record<string, string>,
  described: string,
  schemaText: string,
): EvaluationResult {
  const target =
    condition.key === ""
      ? req.body.kind === "json"
        ? { found: true, values: [req.body.value] }
        : { found: false, values: [] }
      : readValues(condition, req, params, 0);
  const subject =
    condition.key === "" ? "body" : `body-json "${condition.key}"`;

  if (!target.found || target.values.length === 0) {
    return {
      pass: false,
      trace: [`${FAIL_PREFIX}${subject} json-schema (missing)`],
    };
  }

  const validator = validatorFor(condition, schemaText);
  if ("error" in validator) {
    return {
      pass: false,
      trace: [
        `${FAIL_PREFIX}${described} (invalid schema: ${validator.error})`,
      ],
    };
  }

  const pass = target.values.some(
    (value) => validator.validator.validate(value).valid,
  );
  return {
    pass,
    trace: [
      line(
        pass,
        described,
        pass ? undefined : `got ${formatValues(target.values)}`,
      ),
    ],
  };
}

function validatorFor(
  condition: Condition,
  schemaText: string,
): { validator: Validator } | { error: string } {
  const cached = validatorCache.get(condition);
  if (cached !== undefined && cached.text === schemaText) {
    return cached.result;
  }

  const result = buildValidator(schemaText);
  validatorCache.set(condition, { text: schemaText, result });
  return result;
}

function buildValidator(
  schemaText: string,
): { validator: Validator } | { error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(schemaText);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { error: detail };
  }

  if (
    typeof parsed !== "boolean" &&
    (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
  ) {
    return { error: "schema must be a JSON object or boolean" };
  }

  try {
    return { validator: new Validator(parsed) };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { error: detail };
  }
}

const validatorCache = new WeakMap<
  Condition,
  { text: string; result: { validator: Validator } | { error: string } }
>();

function readValues(
  condition: Condition,
  req: MockRequest,
  params: Record<string, string>,
  hitCount: number,
): RequestValues {
  switch (condition.source) {
    case "method":
      return { found: true, values: [req.method] };
    case "path-param":
      return hasOwn(params, condition.key)
        ? { found: true, values: [params[condition.key]] }
        : { found: false, values: [] };
    case "query": {
      const values = new URL(req.url).searchParams.getAll(condition.key);
      return { found: values.length > 0, values };
    }
    case "header": {
      const key = condition.key.toLowerCase();
      return hasOwn(req.headers, key)
        ? { found: true, values: [req.headers[key]] }
        : { found: false, values: [] };
    }
    case "cookie":
      return hasOwn(req.cookies, condition.key)
        ? { found: true, values: [req.cookies[condition.key]] }
        : { found: false, values: [] };
    case "body-json":
      return req.body.kind === "json"
        ? readJsonPath(req.body.value, condition.key)
        : { found: false, values: [] };
    case "body-form": {
      if (req.body.kind !== "form" || !hasOwn(req.body.fields, condition.key)) {
        return { found: false, values: [] };
      }
      const fields = req.body.fields[condition.key];
      return {
        found: true,
        values: Array.isArray(fields) ? fields : [fields],
      };
    }
    case "body-text":
      if (req.body.kind === "text") {
        return { found: true, values: [req.body.raw] };
      }
      if (req.body.kind === "json") {
        return { found: true, values: [req.body.raw] };
      }
      return { found: false, values: [] };
    case "hit-count":
      return { found: true, values: [hitCount] };
  }
}

function compareText(
  condition: Condition,
  actual: string,
  expected: string,
  inList: string[] | null,
): boolean {
  const value = normalize(actual, condition.caseSensitive);
  switch (condition.operator) {
    case "equals":
    case "not-equals":
      return value === expected;
    case "contains":
    case "not-contains":
      return value.includes(expected);
    case "starts-with":
      return value.startsWith(expected);
    case "ends-with":
      return value.endsWith(expected);
    case "in":
      return (inList ?? []).includes(value);
    default:
      return false;
  }
}

function normalize(text: string, caseSensitive: boolean): string {
  return caseSensitive ? text : text.toLowerCase();
}

/** Non-string values compare as their JSON text (SPEC §6.2). */
function asText(value: unknown): string {
  if (typeof value === "string") return value;
  const text = JSON.stringify(value);
  return text === undefined ? String(value) : text;
}

/** Numbers compare numerically; any non-number fails (SPEC §6.2). */
function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function formatValues(values: unknown[]): string {
  return values
    .map((value) => {
      const text = asText(value);
      return typeof value === "string" ? JSON.stringify(text) : text;
    })
    .join(", ");
}

function describe(condition: Condition, expected: string): string {
  const subject =
    condition.key === ""
      ? condition.source
      : `${condition.source} "${condition.key}"`;
  if (
    condition.operator === "exists" ||
    condition.operator === "not-exists" ||
    condition.operator === "json-schema"
  ) {
    return `${subject} ${condition.operator}`;
  }
  return `${subject} ${condition.operator} ${JSON.stringify(expected)}`;
}

function line(pass: boolean, text: string, detail?: string): string {
  const prefix = pass ? PASS_PREFIX : FAIL_PREFIX;
  return detail === undefined
    ? `${prefix}${text}`
    : `${prefix}${text} (${detail})`;
}

function hasOwn(object: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}
