import { describe, expect, it } from "vitest";
import type { Condition, ConditionGroup } from "./model";
import type { MockRequest, RequestBody } from "./match/resolve";
import { evaluate } from "./conditions";

function condition(
  partial: Partial<Condition> & Pick<Condition, "source" | "operator">,
): Condition {
  return {
    id: `condition-${partial.source}-${partial.operator}`,
    key: "",
    value: "",
    caseSensitive: false,
    ...partial,
  };
}

function group(
  items: ConditionGroup["items"],
  op: ConditionGroup["op"] = "and",
): ConditionGroup {
  return { id: "group", op, items };
}

function request(overrides: Partial<MockRequest> = {}): MockRequest {
  return {
    method: "GET",
    url: "https://app.test/api/items?tag=a&tag=b",
    headers: {},
    cookies: {},
    body: { kind: "none" },
    ...overrides,
  };
}

function jsonBody(value: unknown): RequestBody {
  return { kind: "json", value, raw: JSON.stringify(value) };
}

describe("evaluate sources", () => {
  const cases: Array<{
    name: string;
    condition: Condition;
    req?: Partial<MockRequest>;
    params?: Record<string, string>;
    hitCount?: number;
    pass: boolean;
  }> = [
    {
      name: "method",
      condition: condition({
        source: "method",
        operator: "equals",
        value: "POST",
      }),
      req: { method: "POST" },
      pass: true,
    },
    {
      name: "path-param",
      condition: condition({
        source: "path-param",
        key: "id",
        operator: "equals",
        value: "42",
      }),
      params: { id: "42" },
      pass: true,
    },
    {
      name: "query with a repeated key matches any value",
      condition: condition({
        source: "query",
        key: "tag",
        operator: "equals",
        value: "b",
      }),
      pass: true,
    },
    {
      name: "query not-equals requires every value to differ",
      condition: condition({
        source: "query",
        key: "tag",
        operator: "not-equals",
        value: "a",
      }),
      pass: false,
    },
    {
      name: "header key is lower-cased before lookup",
      condition: condition({
        source: "header",
        key: "X-Tenant",
        operator: "equals",
        value: "Acme",
      }),
      req: { headers: { "x-tenant": "Acme" } },
      pass: true,
    },
    {
      name: "cookie",
      condition: condition({
        source: "cookie",
        key: "session",
        operator: "equals",
        value: "abc",
      }),
      req: { cookies: { session: "abc" } },
      pass: true,
    },
    {
      name: "body-json nested path",
      condition: condition({
        source: "body-json",
        key: "user.email",
        operator: "equals",
        value: "ada@example.com",
      }),
      req: { body: jsonBody({ user: { email: "ada@example.com" } }) },
      pass: true,
    },
    {
      name: "body-json wildcard path",
      condition: condition({
        source: "body-json",
        key: "items[*].id",
        operator: "equals",
        value: "2",
      }),
      req: { body: jsonBody({ items: [{ id: 1 }, { id: 2 }] }) },
      pass: true,
    },
    {
      name: "body-json non-strings compare as JSON text",
      condition: condition({
        source: "body-json",
        key: "active",
        operator: "equals",
        value: "true",
      }),
      req: { body: jsonBody({ active: true }) },
      pass: true,
    },
    {
      name: "body-form repeated field",
      condition: condition({
        source: "body-form",
        key: "tag",
        operator: "equals",
        value: "b",
      }),
      req: { body: { kind: "form", fields: { tag: ["a", "b"] } } },
      pass: true,
    },
    {
      name: "body-text",
      condition: condition({
        source: "body-text",
        operator: "contains",
        value: "world",
      }),
      req: { body: { kind: "text", raw: "hello world" } },
      pass: true,
    },
    {
      name: "hit-count",
      condition: condition({
        source: "hit-count",
        operator: "gte",
        value: "2",
      }),
      hitCount: 2,
      pass: true,
    },
  ];

  it.each(cases)(
    "$name",
    ({ condition: item, req, params, hitCount, pass }) => {
      expect(
        evaluate(group([item]), request(req), params ?? {}, hitCount ?? 0).pass,
      ).toBe(pass);
    },
  );
});

describe("evaluate operators", () => {
  const cases: Array<{
    name: string;
    operator: Condition["operator"];
    value: string;
    caseSensitive?: boolean;
    req?: Partial<MockRequest>;
    pass: boolean;
  }> = [
    { name: "equals", operator: "equals", value: "hello", pass: true },
    { name: "not-equals", operator: "not-equals", value: "other", pass: true },
    { name: "contains", operator: "contains", value: "ell", pass: true },
    {
      name: "not-contains",
      operator: "not-contains",
      value: "xyz",
      pass: true,
    },
    { name: "starts-with", operator: "starts-with", value: "he", pass: true },
    { name: "ends-with", operator: "ends-with", value: "lo", pass: true },
    { name: "regex", operator: "regex", value: "^h.*o$", pass: true },
    { name: "exists", operator: "exists", value: "", pass: true },
    { name: "not-exists", operator: "not-exists", value: "", pass: false },
    { name: "in", operator: "in", value: "a, Hello, c", pass: true },
    {
      name: "case-insensitive by default",
      operator: "equals",
      value: "HELLO",
      pass: true,
    },
    {
      name: "case-sensitive",
      operator: "equals",
      value: "HELLO",
      caseSensitive: true,
      pass: false,
    },
  ];

  it.each(cases)("$name", ({ operator, value, caseSensitive, req, pass }) => {
    const item = condition({
      source: "query",
      key: "q",
      operator,
      value,
      caseSensitive: caseSensitive ?? false,
    });
    expect(
      evaluate(
        group([item]),
        request({
          url: "https://app.test/api/items?q=Hello",
          ...(req ?? {}),
        }),
      ).pass,
    ).toBe(pass);
  });

  const numericCases: Array<{
    name: string;
    operator: Condition["operator"];
    value: string;
    age: unknown;
    pass: boolean;
  }> = [
    { name: "gt", operator: "gt", value: "18", age: 21, pass: true },
    { name: "gte", operator: "gte", value: "21", age: 21, pass: true },
    { name: "lt", operator: "lt", value: "21", age: 20, pass: true },
    { name: "lte", operator: "lte", value: "20", age: 20, pass: true },
    {
      name: "a JSON string is not a number",
      operator: "gt",
      value: "18",
      age: "21",
      pass: false,
    },
  ];

  it.each(numericCases)("numeric $name", ({ operator, value, age, pass }) => {
    expect(
      evaluate(
        group([
          condition({
            source: "body-json",
            key: "age",
            operator,
            value,
          }),
        ]),
        request({ body: jsonBody({ age }) }),
      ).pass,
    ).toBe(pass);
  });

  it("invalid regex fails and explains the pattern", () => {
    const result = evaluate(
      group([
        condition({
          source: "query",
          key: "q",
          operator: "regex",
          value: "[",
        }),
      ]),
      request({ url: "https://app.test/api/items?q=Hello" }),
    );

    expect(result.pass).toBe(false);
    expect(result.trace[0]).toContain("invalid pattern");
  });

  it("numeric operators reject non-numbers", () => {
    const result = evaluate(
      group([
        condition({
          source: "body-json",
          key: "age",
          operator: "gt",
          value: "18",
        }),
      ]),
      request({ body: jsonBody({ age: "twenty" }) }),
    );

    expect(result.pass).toBe(false);
    expect(result.trace[0]).toContain("non-numbers fail");
  });

  it("in splits the templated value on commas", () => {
    const result = evaluate(
      group([
        condition({
          source: "query",
          key: "tag",
          operator: "in",
          value: "{{tags}}",
        }),
      ]),
      request(),
      {},
      0,
      { tags: "x, a" },
    );

    expect(result.pass).toBe(true);
  });
});

describe("evaluate json-schema", () => {
  it("validates the value at a JSON path", () => {
    const item = condition({
      source: "body-json",
      key: "plan",
      operator: "json-schema",
      value: JSON.stringify({ enum: ["premium"] }),
    });

    expect(
      evaluate(group([item]), request({ body: jsonBody({ plan: "premium" }) }))
        .pass,
    ).toBe(true);
    expect(
      evaluate(group([item]), request({ body: jsonBody({ plan: "free" }) }))
        .pass,
    ).toBe(false);
  });

  it("validates the whole body when the key is empty", () => {
    const item = condition({
      source: "body-json",
      key: "",
      operator: "json-schema",
      value: JSON.stringify({
        required: ["plan"],
        properties: { plan: { type: "string" } },
      }),
    });

    expect(
      evaluate(group([item]), request({ body: jsonBody({ plan: "premium" }) }))
        .pass,
    ).toBe(true);
    expect(evaluate(group([item]), request({ body: jsonBody({}) })).pass).toBe(
      false,
    );
  });

  it("invalid schema text fails and explains why", () => {
    const result = evaluate(
      group([
        condition({
          source: "body-json",
          key: "plan",
          operator: "json-schema",
          value: "not json",
        }),
      ]),
      request({ body: jsonBody({ plan: "premium" }) }),
    );

    expect(result.pass).toBe(false);
    expect(result.trace[0]).toContain("invalid schema");
  });
});

describe("evaluate groups", () => {
  it("an empty group passes", () => {
    expect(evaluate(group([]), request()).pass).toBe(true);
  });

  it("nested AND/OR groups", () => {
    const tree = group([
      group(
        [
          condition({
            source: "header",
            key: "x-tenant",
            operator: "equals",
            value: "acme",
          }),
          condition({
            source: "header",
            key: "x-tenant",
            operator: "equals",
            value: "globex",
          }),
        ],
        "or",
      ),
      condition({ source: "cookie", key: "debug", operator: "not-exists" }),
    ]);

    const result = evaluate(
      tree,
      request({ headers: { "x-tenant": "globex" } }),
    );

    expect(result.pass).toBe(true);
    expect(
      result.trace.filter((line) => line.startsWith("pass:")),
    ).toHaveLength(2);
  });

  it("templates condition values with variables before comparing", () => {
    const result = evaluate(
      group([
        condition({
          source: "header",
          key: "x-plan",
          operator: "equals",
          value: "{{plan}}",
        }),
      ]),
      request({ headers: { "x-plan": "premium" } }),
      {},
      0,
      { plan: "premium" },
    );

    expect(result.pass).toBe(true);
  });

  it("hit-count sees 0 before the first request", () => {
    const item = condition({
      source: "hit-count",
      operator: "gte",
      value: "1",
    });

    expect(evaluate(group([item]), request()).pass).toBe(false);
    expect(evaluate(group([item]), request(), {}, 1).pass).toBe(true);
  });
});
