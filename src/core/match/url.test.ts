import { describe, expect, it } from "vitest";
import { matchUrl, normalizeRequestUrl, parsePathPattern } from "./url";

function matchPath(pattern: string, requestUrl: string) {
  return matchUrl(parsePathPattern(pattern), requestUrl);
}

describe("parsePathPattern", () => {
  it("keeps the origin of an absolute pattern", () => {
    expect(parsePathPattern("https://api.acme.dev/users/:id")).toEqual({
      kind: "path",
      origin: "https://api.acme.dev",
      segments: ["users", ":id"],
      query: null,
    });
  });

  it("returns a null origin for a path-only pattern", () => {
    expect(parsePathPattern("/users/:id")).toEqual({
      kind: "path",
      origin: null,
      segments: ["users", ":id"],
      query: null,
    });
  });

  it("parses the pattern query and ignores the hash", () => {
    expect(parsePathPattern("/users/?page=1#top")).toEqual({
      kind: "path",
      origin: null,
      segments: ["users"],
      query: { params: [["page", "1"]], open: false },
    });
  });

  it("throws for an invalid absolute pattern", () => {
    expect(() => parsePathPattern("https://")).toThrow();
  });
});

describe("matchUrl with path patterns", () => {
  it("matches a literal path on any origin", () => {
    expect(matchPath("/users", "http://localhost:3000/users")).toEqual({});
    expect(matchPath("/users", "https://api.acme.dev/users")).toEqual({});
  });

  it("requires an absolute pattern origin to match exactly", () => {
    expect(
      matchPath("https://api.acme.dev/users", "https://api.acme.dev/users"),
    ).toEqual({});
    expect(
      matchPath("https://api.acme.dev/users", "https://staging.acme.dev/users"),
    ).toBeNull();
    expect(
      matchPath("https://api.acme.dev/users", "http://api.acme.dev/users"),
    ).toBeNull();
  });

  it("ignores a trailing slash on either side", () => {
    expect(matchPath("/users/", "https://x.dev/users")).toEqual({});
    expect(matchPath("/users", "https://x.dev/users/")).toEqual({});
  });

  it("ignores the request query and hash when the pattern has no ?", () => {
    expect(matchPath("/users", "https://x.dev/users?page=2#top")).toEqual({});
  });

  it("matches the pattern query exactly when closed", () => {
    expect(matchPath("/users?a=1&b=2", "https://x.dev/users?b=2&a=1")).toEqual(
      {},
    );
    expect(matchPath("/users?a=1", "https://x.dev/users?a=1&b=2")).toBeNull();
    expect(matchPath("/users?a=1", "https://x.dev/users?b=1")).toBeNull();
    expect(matchPath("/users?a=1", "https://x.dev/users")).toBeNull();
  });

  it("allows extra request params when the pattern query ends with *", () => {
    expect(matchPath("/users?a=1*", "https://x.dev/users?a=1&b=2")).toEqual({});
    expect(matchPath("/users?a=1&*", "https://x.dev/users?a=1&b=2")).toEqual(
      {},
    );
    expect(matchPath("/users?a=1&*", "https://x.dev/users?b=2")).toBeNull();
    expect(matchPath("/users?*", "https://x.dev/users?any=1")).toEqual({});
    expect(matchPath("/users?*", "https://x.dev/users")).toEqual({});
  });

  it("compares query pairs as a decoded multiset", () => {
    expect(matchPath("/users?q=a%20b", "https://x.dev/users?q=a+b")).toEqual(
      {},
    );
    expect(matchPath("/users?q=A", "https://x.dev/users?q=a")).toBeNull();
    expect(
      matchPath("/users?tag=a&tag=b", "https://x.dev/users?tag=b&tag=a"),
    ).toEqual({});
    expect(
      matchPath("/users?tag=a", "https://x.dev/users?tag=a&tag=a"),
    ).toBeNull();
  });

  it("matches only a request without query params for an empty ?", () => {
    expect(matchPath("/users?", "https://x.dev/users")).toEqual({});
    expect(matchPath("/users?", "https://x.dev/users?a=1")).toBeNull();
  });

  it("matches a query on an absolute pattern", () => {
    expect(
      matchPath(
        "https://api.acme.dev/users?page=1",
        "https://api.acme.dev/users?page=1",
      ),
    ).toEqual({});
    expect(
      matchPath(
        "https://api.acme.dev/users?page=1",
        "https://staging.acme.dev/users?page=1",
      ),
    ).toBeNull();
  });

  it("compares literal segments case-sensitively", () => {
    expect(matchPath("/Users", "https://x.dev/users")).toBeNull();
  });

  it("captures :param segments as params", () => {
    expect(matchPath("/users/:id", "https://x.dev/users/42")).toEqual({
      id: "42",
    });
    expect(matchPath("/users/:id", "https://x.dev/users")).toBeNull();
    expect(matchPath("/users/:id", "https://x.dev/users/42/posts")).toBeNull();
  });

  it("matches exactly one segment with *", () => {
    expect(matchPath("/files/*/raw", "https://x.dev/files/a/raw")).toEqual({});
    expect(matchPath("/files/*/raw", "https://x.dev/files/a/b/raw")).toBeNull();
    expect(matchPath("/files/*", "https://x.dev/files")).toBeNull();
  });

  it("matches zero or more segments with a trailing **", () => {
    expect(matchPath("/users/**", "https://x.dev/users")).toEqual({});
    expect(matchPath("/users/**", "https://x.dev/users/1/2")).toEqual({});
    expect(matchPath("/**", "https://x.dev")).toEqual({});
    expect(matchPath("/users/**", "https://x.dev/other")).toBeNull();
  });
});

describe("matchUrl with regex patterns", () => {
  it("captures named groups as params", () => {
    const matcher = {
      kind: "regex" as const,
      source: "^https://api\\.acme\\.dev/users/(?<id>\\d+)",
      flags: "",
    };

    expect(
      matchUrl(matcher, "https://api.acme.dev/users/42?expand=posts"),
    ).toEqual({ id: "42" });
  });

  it("tests the full request URL including the query string", () => {
    const matcher = { kind: "regex" as const, source: "\\?page=2$", flags: "" };

    expect(matchUrl(matcher, "https://x.dev/users?page=2")).toEqual({});
    expect(matchUrl(matcher, "https://x.dev/users")).toBeNull();
  });

  it("returns no params when the regex has no named groups", () => {
    const matcher = {
      kind: "regex" as const,
      source: "/users/\\d+",
      flags: "",
    };

    expect(matchUrl(matcher, "https://x.dev/users/7")).toEqual({});
  });
});

describe("normalizeRequestUrl", () => {
  it("resolves a relative input against the page URL", () => {
    expect(normalizeRequestUrl("/api/users", "http://localhost:3000/app")).toBe(
      "http://localhost:3000/api/users",
    );
    expect(
      normalizeRequestUrl("api/users", "http://localhost:3000/app/page"),
    ).toBe("http://localhost:3000/app/api/users");
  });

  it("keeps an absolute input", () => {
    expect(
      normalizeRequestUrl(
        "https://api.acme.dev/users?x=1",
        "http://localhost:3000",
      ),
    ).toBe("https://api.acme.dev/users?x=1");
  });
});
