import { describe, expect, it, vi } from "vitest";
import { compileRuleset } from "../compile";
import {
  createDefaultState,
  createEndpoint,
  createGroup,
  createVariant,
} from "../defaults";
import type { Endpoint, Group, Variable, Variant } from "../model";
import {
  resolveRequest,
  type MockRequest,
  type ResolveContext,
} from "./resolve";

const PAGE_URL = "https://app.test/page";
const SITE = "https://app.test/*";

function compiledFor(
  endpoints: Endpoint[],
  enabled = true,
  variables: Variable[] = [],
) {
  const state = createDefaultState();
  state.settings.enabled = enabled;
  const group: Group = {
    ...createGroup("Group"),
    sites: [SITE],
    endpoints,
    variables,
  };
  state.groups = [group];
  return compileRuleset(state, PAGE_URL);
}

function request(
  url: string,
  overrides: Partial<MockRequest> = {},
): MockRequest {
  return {
    method: "GET",
    url,
    headers: {},
    cookies: {},
    body: { kind: "none" },
    ...overrides,
  };
}

function context(hitCount = 0, random = 0): ResolveContext {
  return { hitCount: () => hitCount, random: () => random };
}

function variant(
  name: string,
  conditions: Variant["conditions"] = null,
): Variant {
  return { ...createVariant(name), conditions };
}

describe("resolveRequest", () => {
  it("returns none while the extension is disabled", () => {
    const ruleset = compiledFor([createEndpoint({ url: "/api/users" })], false);

    expect(
      resolveRequest(ruleset, request("https://app.test/api/users"), context()),
    ).toEqual({ kind: "none" });
  });

  it("returns none when no endpoint matches the method and URL", () => {
    const ruleset = compiledFor([
      createEndpoint({ url: "/api/users", method: "POST" }),
    ]);

    expect(
      resolveRequest(ruleset, request("https://app.test/api/users"), context()),
    ).toEqual({ kind: "none" });
    expect(
      resolveRequest(ruleset, request("https://app.test/api/other"), context()),
    ).toEqual({ kind: "none" });
  });

  it("matches ANY endpoints and upper-cases the request method", () => {
    const endpoint = createEndpoint({ url: "/api/users", method: "ANY" });
    const ruleset = compiledFor([endpoint]);

    expect(
      resolveRequest(
        ruleset,
        request("https://app.test/api/users", { method: "get" }),
        context(),
      ),
    ).toMatchObject({ kind: "variant", endpoint: { endpointId: endpoint.id } });
  });

  it("takes the first sorted endpoint when several match", () => {
    const any = createEndpoint({ url: "/api/users", method: "ANY" });
    const get = createEndpoint({ url: "/api/users", method: "GET" });
    const ruleset = compiledFor([any, get]);

    expect(
      resolveRequest(ruleset, request("https://app.test/api/users"), context()),
    ).toMatchObject({ endpoint: { endpointId: get.id } });
  });

  it("returns path params from a path matcher", () => {
    const endpoint = createEndpoint({ url: "/api/users/:id" });
    const ruleset = compiledFor([endpoint]);

    expect(
      resolveRequest(
        ruleset,
        request("https://app.test/api/users/42?expand=posts"),
        context(),
      ),
    ).toMatchObject({
      kind: "variant",
      variant: { id: endpoint.activeVariantId },
      params: { id: "42" },
      reason: "active variant",
    });
  });

  it("returns named groups from a regex matcher as params", () => {
    const endpoint = createEndpoint({
      url: "^https://app\\.test/api/users/(?<id>\\d+)",
      urlMatch: "regex",
    });
    const ruleset = compiledFor([endpoint]);

    expect(
      resolveRequest(
        ruleset,
        request("https://app.test/api/users/7?x=1"),
        context(),
      ),
    ).toMatchObject({ params: { id: "7" } });
  });

  it("picks the active variant by activeVariantId", () => {
    const first = variant("First");
    const second = variant("Second");
    const endpoint = createEndpoint({
      url: "/api/users",
      variants: [first, second],
      activeVariantId: second.id,
    });
    const ruleset = compiledFor([endpoint]);

    expect(
      resolveRequest(ruleset, request("https://app.test/api/users"), context()),
    ).toMatchObject({
      variant: { id: second.id },
      reason: "active variant",
    });
  });

  it("cycles sequence variants, skipping conditional ones", () => {
    const conditional = variant("Conditional", {
      id: "conditions",
      op: "and",
      items: [
        {
          id: "condition",
          source: "query",
          key: "flag",
          operator: "equals",
          value: "yes",
          caseSensitive: false,
        },
      ],
    });
    const a = variant("A");
    const b = variant("B");
    const endpoint = createEndpoint({
      url: "/api/users",
      selection: "sequence",
      variants: [conditional, a, b],
      activeVariantId: a.id,
    });
    const ruleset = compiledFor([endpoint]);

    const picked = [0, 1, 2, 3].map((hits) => {
      const resolution = resolveRequest(
        ruleset,
        request("https://app.test/api/users"),
        context(hits),
      );
      return resolution.kind === "variant" ? resolution.variant.id : null;
    });

    expect(picked).toEqual([a.id, b.id, a.id, b.id]);
  });

  it("falls back to the active variant when conditional variants fail", () => {
    const conditional = variant("Conditional", {
      id: "conditions",
      op: "or",
      items: [
        {
          id: "condition",
          source: "header",
          key: "x-plan",
          operator: "equals",
          value: "premium",
          caseSensitive: false,
        },
      ],
    });
    const endpoint = createEndpoint({
      url: "/api/users",
      selection: "sequence",
      variants: [conditional],
      activeVariantId: conditional.id,
    });
    const ruleset = compiledFor([endpoint]);

    expect(
      resolveRequest(ruleset, request("https://app.test/api/users"), context()),
    ).toMatchObject({
      variant: { id: conditional.id },
      reason: "active variant",
    });
  });

  it("picks a conditional variant and explains the matching trace", () => {
    const conditional = variant("Premium", {
      id: "conditions",
      op: "and",
      items: [
        {
          id: "condition",
          source: "body-json",
          key: "plan",
          operator: "equals",
          value: "premium",
          caseSensitive: false,
        },
      ],
    });
    const fallback = variant("Free");
    const endpoint = createEndpoint({
      url: "/api/plan",
      variants: [conditional, fallback],
      activeVariantId: fallback.id,
    });
    const ruleset = compiledFor([endpoint]);

    expect(
      resolveRequest(
        ruleset,
        request("https://app.test/api/plan", {
          method: "POST",
          body: {
            kind: "json",
            value: { plan: "premium" },
            raw: '{"plan":"premium"}',
          },
        }),
        context(),
      ),
    ).toMatchObject({
      variant: { id: conditional.id },
      reason: 'conditions matched: body-json "plan" equals "premium"',
    });
    expect(
      resolveRequest(
        ruleset,
        request("https://app.test/api/plan", {
          method: "POST",
          body: {
            kind: "json",
            value: { plan: "free" },
            raw: '{"plan":"free"}',
          },
        }),
        context(),
      ),
    ).toMatchObject({ variant: { id: fallback.id }, reason: "active variant" });
  });

  it("picks the first passing conditional variant in array order", () => {
    const first = variant("First", {
      id: "conditions-first",
      op: "and",
      items: [
        {
          id: "condition-first",
          source: "header",
          key: "x-plan",
          operator: "equals",
          value: "premium",
          caseSensitive: false,
        },
      ],
    });
    const second = variant("Second", {
      id: "conditions-second",
      op: "and",
      items: [
        {
          id: "condition-second",
          source: "header",
          key: "x-plan",
          operator: "equals",
          value: "premium",
          caseSensitive: false,
        },
      ],
    });
    const endpoint = createEndpoint({
      url: "/api/plan",
      variants: [first, second],
      activeVariantId: second.id,
    });
    const ruleset = compiledFor([endpoint]);

    expect(
      resolveRequest(
        ruleset,
        request("https://app.test/api/plan", {
          headers: { "x-plan": "premium" },
        }),
        context(),
      ),
    ).toMatchObject({ variant: { id: first.id } });
  });

  it("evaluates hit-count against the count before the request", () => {
    const conditional = variant("Repeat", {
      id: "conditions",
      op: "and",
      items: [
        {
          id: "condition",
          source: "hit-count",
          key: "",
          operator: "gte",
          value: "2",
          caseSensitive: false,
        },
      ],
    });
    const fallback = variant("First");
    const endpoint = createEndpoint({
      url: "/api/counter",
      variants: [conditional, fallback],
      activeVariantId: fallback.id,
    });
    const ruleset = compiledFor([endpoint]);
    const req = request("https://app.test/api/counter");

    expect(resolveRequest(ruleset, req, context(0))).toMatchObject({
      variant: { id: fallback.id },
    });
    expect(resolveRequest(ruleset, req, context(1))).toMatchObject({
      variant: { id: fallback.id },
    });
    expect(resolveRequest(ruleset, req, context(2))).toMatchObject({
      variant: { id: conditional.id },
    });
  });

  it("templates condition values with the endpoint variables", () => {
    const conditional = variant("Planned", {
      id: "conditions",
      op: "and",
      items: [
        {
          id: "condition",
          source: "header",
          key: "x-plan",
          operator: "equals",
          value: "{{plan}}",
          caseSensitive: false,
        },
      ],
    });
    const fallback = variant("Fallback");
    const endpoint = createEndpoint({
      url: "/api/plan",
      variants: [conditional, fallback],
      activeVariantId: fallback.id,
    });
    const ruleset = compiledFor([endpoint], true, [
      { id: "variable", key: "plan", value: "premium", enabled: true },
    ]);

    expect(
      resolveRequest(
        ruleset,
        request("https://app.test/api/plan", {
          headers: { "x-plan": "premium" },
        }),
        context(),
      ),
    ).toMatchObject({ variant: { id: conditional.id } });
  });

  it("selects random variants with the injected random source", () => {
    const a = variant("A");
    const b = variant("B");
    const c = variant("C");
    const endpoint = createEndpoint({
      url: "/api/users",
      selection: "random",
      variants: [a, b, c],
      activeVariantId: a.id,
    });
    const ruleset = compiledFor([endpoint]);
    const random = vi.fn(() => 0.99);

    expect(
      resolveRequest(ruleset, request("https://app.test/api/users"), {
        hitCount: () => 0,
        random,
      }),
    ).toMatchObject({
      variant: { id: c.id },
      reason: "random variant 3 of 3",
    });
    expect(random).toHaveBeenCalledTimes(1);
    expect(
      resolveRequest(
        ruleset,
        request("https://app.test/api/users"),
        context(0, 0),
      ),
    ).toMatchObject({ variant: { id: a.id } });
    expect(
      resolveRequest(
        ruleset,
        request("https://app.test/api/users"),
        context(0, 0.5),
      ),
    ).toMatchObject({ variant: { id: b.id } });
  });
});
