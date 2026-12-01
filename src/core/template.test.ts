import { describe, expect, it } from "vitest";
import { renderRequestTemplate, renderTemplate } from "./template";
import type { MockRequest } from "./match/resolve";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function request(overrides: Partial<MockRequest> = {}): MockRequest {
  return {
    method: "POST",
    url: "http://localhost:4317/api/users/7?tab=profile&tag=a&tag=b",
    headers: { "content-type": "application/json", "x-token": "t-1" },
    cookies: { session: "abc" },
    body: {
      kind: "json",
      raw: '{"name":"Ana","count":42,"profile":{"email":"a@b"},"items":[{"id":1},{"id":2}]}',
      value: {
        name: "Ana",
        count: 42,
        profile: { email: "a@b" },
        items: [{ id: 1 }, { id: 2 }],
      },
    },
    ...overrides,
  };
}

function context(
  overrides: Partial<Parameters<typeof renderRequestTemplate>[1]> = {},
) {
  return {
    variables: { baseUrl: "https://api.acme.dev" },
    request: request(),
    params: { id: "7" },
    now: 1700000000000,
    random: () => 0,
    ...overrides,
  };
}

describe("renderTemplate (variables only)", () => {
  it("replaces a known variable", () => {
    expect(
      renderTemplate("{{baseUrl}}/users", {
        baseUrl: "https://api.acme.dev",
      }),
    ).toBe("https://api.acme.dev/users");
  });

  it("allows whitespace inside the braces", () => {
    expect(renderTemplate("{{ baseUrl }}", { baseUrl: "x" })).toBe("x");
  });

  it("replaces every occurrence", () => {
    expect(renderTemplate("{{a}}-{{a}}", { a: "1" })).toBe("1-1");
  });

  it("leaves unknown names unchanged", () => {
    expect(
      renderTemplate("{{baseUrl}}/{{request.method}}", { baseUrl: "x" }),
    ).toBe("x/{{request.method}}");
  });

  it("does not expand built-ins, which only exist at request time", () => {
    expect(renderTemplate("{{$uuid}}", {})).toBe("{{$uuid}}");
  });

  it("inserts an empty value verbatim", () => {
    expect(renderTemplate("[{{empty}}]", { empty: "" })).toBe("[]");
  });

  it("returns text without placeholders unchanged", () => {
    expect(renderTemplate("/users", {})).toBe("/users");
  });
});

describe("renderRequestTemplate request references", () => {
  it("resolves method, url and path", () => {
    const result = renderRequestTemplate(
      "{{request.method}} {{request.url}} {{request.path}}",
      context(),
    );
    expect(result.text).toBe(
      "POST http://localhost:4317/api/users/7?tab=profile&tag=a&tag=b /api/users/7",
    );
    expect(result.unknown).toEqual([]);
  });

  it("resolves path parameters", () => {
    expect(renderRequestTemplate("{{request.params.id}}", context()).text).toBe(
      "7",
    );
  });

  it("resolves the first value of a repeated query key", () => {
    expect(renderRequestTemplate("{{request.query.tag}}", context()).text).toBe(
      "a",
    );
  });

  it("resolves lower-cased header and cookie names", () => {
    const result = renderRequestTemplate(
      "{{request.headers.x-token}} {{request.headers.X-Token}} {{request.cookies.session}}",
      context(),
    );
    expect(result.text).toBe("t-1 t-1 abc");
  });

  it("inserts the raw body", () => {
    const configured = request();
    const raw = configured.body.kind === "json" ? configured.body.raw : "";
    expect(
      renderRequestTemplate(
        "{{request.body}}",
        context({ request: configured }),
      ).text,
    ).toBe(raw);
  });

  it("inserts JSON path values raw or as JSON", () => {
    const result = renderRequestTemplate(
      '{"name":"{{request.body.name}}","count":{{request.body.count}},"profile":{{request.body.profile}}}',
      context(),
    );
    expect(result.text).toBe(
      '{"name":"Ana","count":42,"profile":{"email":"a@b"}}',
    );
  });

  it("inserts a wildcard as a JSON array", () => {
    expect(
      renderRequestTemplate("{{request.body.items[*].id}}", context()).text,
    ).toBe("[1,2]");
  });

  it("leaves a missing body path unchanged and reports it", () => {
    const result = renderRequestTemplate("{{request.body.phone}}", context());
    expect(result.text).toBe("{{request.body.phone}}");
    expect(result.unknown).toEqual(["request.body.phone"]);
  });

  it("reads form fields through the same path syntax", () => {
    const result = renderRequestTemplate(
      '{"phone":"{{request.body.phone}}","tags":{{request.body.tags}}}',
      context({
        request: request({
          body: {
            kind: "form",
            fields: { phone: "555-0100", tags: ["a", "b"] },
          },
        }),
      }),
    );
    expect(result.text).toBe('{"phone":"555-0100","tags":["a","b"]}');
  });

  it("does not read JSON paths from other bodies", () => {
    const result = renderRequestTemplate(
      "{{request.body.name}}",
      context({ request: request({ body: { kind: "text", raw: "hello" } }) }),
    );
    expect(result.text).toBe("{{request.body.name}}");
  });

  it("renders an empty raw body for none and binary", () => {
    expect(
      renderRequestTemplate(
        "[{{request.body}}]",
        context({ request: request({ body: { kind: "none" } }) }),
      ).text,
    ).toBe("[]");
  });

  it("renders form bodies as urlencoded raw text", () => {
    expect(
      renderRequestTemplate(
        "{{request.body}}",
        context({
          request: request({
            body: { kind: "form", fields: { a: "1", b: ["2", "3"] } },
          }),
        }),
      ).text,
    ).toBe("a=1&b=2&b=3");
  });
});

describe("renderRequestTemplate built-ins", () => {
  it("generates an UUID", () => {
    expect(renderRequestTemplate("{{$uuid}}", context()).text).toMatch(UUID);
  });

  it("generates the timestamp and ISO date from the same instant", () => {
    expect(
      renderRequestTemplate("{{$timestamp}} {{$isoDate}}", context()).text,
    ).toBe("1700000000000 2023-11-14T22:13:20.000Z");
  });

  it("bounds $randomInt to 0..1000 by default", () => {
    expect(
      renderRequestTemplate("{{$randomInt}}", context({ random: () => 0 }))
        .text,
    ).toBe("0");
    expect(
      renderRequestTemplate(
        "{{$randomInt}}",
        context({ random: () => 0.999999 }),
      ).text,
    ).toBe("1000");
  });

  it("bounds $randomInt to the given min and max", () => {
    expect(
      renderRequestTemplate("{{$randomInt 5 10}}", context({ random: () => 0 }))
        .text,
    ).toBe("5");
    expect(
      renderRequestTemplate(
        "{{$randomInt 5 10}}",
        context({ random: () => 0.999999 }),
      ).text,
    ).toBe("10");
    expect(
      renderRequestTemplate(
        "{{$randomInt 5 10}}",
        context({ random: () => 0.5 }),
      ).text,
    ).toBe("8");
  });

  it("generates a random float", () => {
    expect(
      renderRequestTemplate("{{$randomFloat}}", context({ random: () => 0.25 }))
        .text,
    ).toBe("0.25");
  });

  it("generates a random boolean from the random source", () => {
    expect(
      renderRequestTemplate(
        "{{$randomBoolean}}",
        context({ random: () => 0.1 }),
      ).text,
    ).toBe("true");
    expect(
      renderRequestTemplate(
        "{{$randomBoolean}}",
        context({ random: () => 0.9 }),
      ).text,
    ).toBe("false");
  });

  it("picks a random item, trimming and ignoring empty entries", () => {
    const variables = context({ random: () => 0 });
    expect(
      renderRequestTemplate("{{$randomItem a, b , c}}", variables).text,
    ).toBe("a");
    expect(
      renderRequestTemplate(
        "{{$randomItem a, b , c}}",
        context({ random: () => 0.99 }),
      ).text,
    ).toBe("c");
  });

  it("leaves malformed built-ins unchanged and reports them", () => {
    const result = renderRequestTemplate(
      "{{$randomInt 5}} {{$nope}}",
      context(),
    );
    expect(result.text).toBe("{{$randomInt 5}} {{$nope}}");
    expect(result.unknown).toEqual(["$randomInt 5", "$nope"]);
  });
});

describe("renderRequestTemplate precedence", () => {
  it("prefers request references over built-ins and variables", () => {
    const result = renderRequestTemplate(
      "{{request.method}} {{$uuid}}",
      context({
        variables: { "request.method": "VAR", $uuid: "VAR" },
        random: () => 0,
      }),
    );
    expect(result.text).not.toContain("VAR");
    expect(result.text.startsWith("POST ")).toBe(true);
    expect(result.text.slice(5)).toMatch(UUID);
  });

  it("falls back to variables when nothing else matches", () => {
    expect(renderRequestTemplate("{{baseUrl}}/users", context()).text).toBe(
      "https://api.acme.dev/users",
    );
  });
});

describe("renderRequestTemplate unknown names", () => {
  it("keeps unknown names and reports each once", () => {
    const result = renderRequestTemplate(
      "{{nope}} {{nope}} {{other}}",
      context(),
    );
    expect(result.text).toBe("{{nope}} {{nope}} {{other}}");
    expect(result.unknown).toEqual(["nope", "other"]);
  });

  it("returns text without placeholders unchanged", () => {
    expect(renderRequestTemplate("/users", context())).toEqual({
      text: "/users",
      unknown: [],
    });
  });
});
