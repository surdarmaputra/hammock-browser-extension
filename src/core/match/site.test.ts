import { describe, expect, it } from "vitest";
import { matchesSitePattern } from "./site";

describe("matchesSitePattern", () => {
  it("matches scheme, host and path glob", () => {
    expect(
      matchesSitePattern("https://example.com/*", "https://example.com/app/x"),
    ).toBe(true);
  });

  it("rejects a different scheme", () => {
    expect(
      matchesSitePattern("https://example.com/*", "http://example.com/app"),
    ).toBe(false);
  });

  it("treats * as http and https only", () => {
    expect(matchesSitePattern("*://example.com/*", "http://example.com/")).toBe(
      true,
    );
    expect(
      matchesSitePattern("*://example.com/*", "https://example.com/"),
    ).toBe(true);
    expect(matchesSitePattern("*://example.com/*", "ftp://example.com/")).toBe(
      false,
    );
  });

  it("matches a *.host prefix and the bare host", () => {
    expect(
      matchesSitePattern("https://*.acme.dev/*", "https://api.acme.dev/x"),
    ).toBe(true);
    expect(
      matchesSitePattern("https://*.acme.dev/*", "https://acme.dev/x"),
    ).toBe(true);
    expect(
      matchesSitePattern("https://*.acme.dev/*", "https://notacme.dev/x"),
    ).toBe(false);
  });

  it("ignores ports on both the pattern and the page URL", () => {
    expect(
      matchesSitePattern("http://localhost/*", "http://localhost:4317/fixture"),
    ).toBe(true);
    expect(
      matchesSitePattern(
        "http://localhost:3000/*",
        "http://localhost:4317/fixture",
      ),
    ).toBe(true);
  });

  it("honours the path glob", () => {
    expect(
      matchesSitePattern(
        "https://example.com/api/*",
        "https://example.com/api/users",
      ),
    ).toBe(true);
    expect(
      matchesSitePattern(
        "https://example.com/api/*",
        "https://example.com/other",
      ),
    ).toBe(false);
    expect(
      matchesSitePattern("https://example.com/app", "https://example.com/app"),
    ).toBe(true);
    expect(
      matchesSitePattern(
        "https://example.com/app",
        "https://example.com/app/sub",
      ),
    ).toBe(false);
  });

  it("matches every host with *://*/*", () => {
    expect(matchesSitePattern("*://*/*", "https://any.example.test/a")).toBe(
      true,
    );
  });

  it("returns false for invalid patterns and URLs", () => {
    expect(
      matchesSitePattern("https://example.com", "https://example.com/"),
    ).toBe(false);
    expect(matchesSitePattern("not a pattern", "https://example.com/")).toBe(
      false,
    );
    expect(matchesSitePattern("https://example.com/*", "not a url")).toBe(
      false,
    );
  });
});
