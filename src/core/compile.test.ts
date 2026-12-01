import { describe, expect, it } from "vitest";
import { createDefaultState, createEndpoint, createGroup } from "./defaults";
import type {
  Endpoint,
  Environment,
  Group,
  HammockState,
  Variable,
} from "./model";
import { compileRuleset, type CompiledRuleset } from "./compile";

const PAGE_URL = "https://app.test/page";
const SITE = "https://app.test/*";

function groupWith(partial: Partial<Group> = {}): Group {
  return { ...createGroup("Group"), sites: [SITE], ...partial };
}

function stateWith(groups: Group[], enabled = true): HammockState {
  const state = createDefaultState();
  state.settings.enabled = enabled;
  state.groups = groups;
  return state;
}

function variable(key: string, value: string, enabled = true): Variable {
  return { id: key, key, value, enabled };
}

describe("compileRuleset", () => {
  it("compiles an enabled endpoint with a templated path matcher", () => {
    const endpoint = createEndpoint({
      url: "{{baseUrl}}/users/:id",
      method: "GET",
    });
    const group = groupWith({
      variables: [variable("baseUrl", "https://api.acme.dev")],
      endpoints: [endpoint],
    });

    const ruleset = compileRuleset(stateWith([group]), PAGE_URL);

    expect(ruleset.issues).toEqual([]);
    expect(ruleset.endpoints).toHaveLength(1);
    expect(ruleset.endpoints[0]).toMatchObject({
      groupId: group.id,
      groupName: group.name,
      endpointId: endpoint.id,
      endpointName: "",
      method: "GET",
      matcher: {
        kind: "path",
        origin: "https://api.acme.dev",
        segments: ["users", ":id"],
        query: null,
      },
      selection: "active",
      activeVariantId: endpoint.activeVariantId,
    });
  });

  it("propagates the global enabled flag and log level", () => {
    const state = stateWith(
      [groupWith({ endpoints: [createEndpoint({ url: "/x" })] })],
      false,
    );
    state.settings.logLevel = "verbose";

    const ruleset = compileRuleset(state, PAGE_URL);

    expect(ruleset.enabled).toBe(false);
    expect(ruleset.logLevel).toBe("verbose");
  });

  it("skips disabled groups, non-matching sites, empty sites and disabled endpoints", () => {
    const kept = createEndpoint({ url: "/kept" });
    const groups = [
      groupWith({
        enabled: false,
        endpoints: [createEndpoint({ url: "/disabled-group" })],
      }),
      groupWith({
        sites: ["https://other.test/*"],
        endpoints: [createEndpoint({ url: "/other-site" })],
      }),
      groupWith({
        sites: [],
        endpoints: [createEndpoint({ url: "/no-site" })],
      }),
      groupWith({
        endpoints: [
          createEndpoint({ url: "/disabled-endpoint", enabled: false }),
          kept,
        ],
      }),
    ];

    const ruleset = compileRuleset(stateWith(groups), PAGE_URL);

    expect(ruleset.endpoints.map((endpoint) => endpoint.endpointId)).toEqual([
      kept.id,
    ]);
  });

  it("merges global < group < active environment variables, enabled only", () => {
    const activeEnvironment: Environment = {
      id: "env-active",
      name: "Active",
      variables: [
        variable("baseUrl", "https://env.test"),
        variable("envOnly", "e"),
        variable("hiddenEnv", "no", false),
      ],
    };
    const inactiveEnvironment: Environment = {
      id: "env-idle",
      name: "Idle",
      variables: [variable("baseUrl", "https://idle.test")],
    };
    const group = groupWith({
      variables: [
        variable("baseUrl", "https://group.test"),
        variable("groupOnly", "g"),
        variable("hiddenGroup", "no", false),
      ],
      environments: [inactiveEnvironment, activeEnvironment],
      activeEnvironmentId: activeEnvironment.id,
      endpoints: [createEndpoint({ url: "{{baseUrl}}/users" })],
    });
    const state = stateWith([group]);
    state.globalVariables = [
      variable("baseUrl", "https://global.test"),
      variable("globalOnly", "gl"),
      variable("hiddenGlobal", "no", false),
    ];

    const ruleset = compileRuleset(state, PAGE_URL);

    expect(ruleset.endpoints[0]?.variables).toEqual({
      baseUrl: "https://env.test",
      globalOnly: "gl",
      groupOnly: "g",
      envOnly: "e",
    });
    expect(ruleset.endpoints[0]?.matcher).toEqual({
      kind: "path",
      origin: "https://env.test",
      segments: ["users"],
      query: null,
    });
  });

  it("reports an invalid regex as an issue and leaves the endpoint out", () => {
    const broken = createEndpoint({ url: "(", urlMatch: "regex" });
    const valid = createEndpoint({ url: "/ok" });
    const group = groupWith({ endpoints: [broken, valid] });

    const ruleset = compileRuleset(stateWith([group]), PAGE_URL);

    expect(ruleset.endpoints.map((endpoint) => endpoint.endpointId)).toEqual([
      valid.id,
    ]);
    expect(ruleset.issues).toHaveLength(1);
    expect(ruleset.issues[0]).toMatchObject({
      groupId: group.id,
      endpointId: broken.id,
    });
    expect(ruleset.issues[0]?.message).toContain("invalid regex");
  });

  it("reports an invalid absolute URL pattern instead of throwing", () => {
    const broken = createEndpoint({ url: "https://" });
    const group = groupWith({ endpoints: [broken] });

    let ruleset: CompiledRuleset | undefined;
    expect(() => {
      ruleset = compileRuleset(stateWith([group]), PAGE_URL);
    }).not.toThrow();

    expect(ruleset?.endpoints).toEqual([]);
    expect(ruleset?.issues[0]?.endpointId).toBe(broken.id);
    expect(ruleset?.issues[0]?.message).toContain("invalid URL pattern");
  });

  it("survives structuredClone", () => {
    const group = groupWith({
      endpoints: [createEndpoint({ url: "https://app.test/api/:id" })],
    });
    const ruleset = compileRuleset(stateWith([group]), PAGE_URL);

    expect(structuredClone(ruleset)).toEqual(ruleset);
  });
});

describe("specificity order", () => {
  interface SpecificityCase {
    name: string;
    endpoints: Partial<Endpoint>[];
    expected: number[];
  }

  const cases: SpecificityCase[] = [
    {
      name: "an exact method beats ANY",
      endpoints: [{ url: "/api/users" }, { url: "/api/users", method: "GET" }],
      expected: [1, 0],
    },
    {
      name: "absolute beats path-only beats regex",
      endpoints: [
        { url: "^https://app\\.test/api/users$", urlMatch: "regex" },
        { url: "/api/users" },
        { url: "https://app.test/api/users" },
      ],
      expected: [2, 1, 0],
    },
    {
      name: "more literal segments win",
      endpoints: [{ url: "/api/:id" }, { url: "/api/users" }],
      expected: [1, 0],
    },
    {
      name: "fewer param segments win before the ** rule",
      endpoints: [{ url: "/api/*" }, { url: "/api/**" }],
      expected: [1, 0],
    },
    {
      name: "an absent ** wins",
      endpoints: [{ url: "/api/**" }, { url: "/api" }],
      expected: [1, 0],
    },
    {
      name: "a query pattern beats the same path without one",
      endpoints: [{ url: "/api/users?role=admin" }, { url: "/api/users" }],
      expected: [0, 1],
    },
    {
      name: "a query pattern beats the same path without one in any order",
      endpoints: [{ url: "/api/users" }, { url: "/api/users?role=admin" }],
      expected: [1, 0],
    },
    {
      name: "more pattern query pairs win",
      endpoints: [
        { url: "/api/users?role=admin&page=2" },
        { url: "/api/users?role=admin" },
      ],
      expected: [0, 1],
    },
    {
      name: "a closed query beats an open one",
      endpoints: [
        { url: "/api/users?role=admin&*" },
        { url: "/api/users?role=admin" },
      ],
      expected: [1, 0],
    },
  ];

  it.each(cases)("$name", ({ endpoints, expected }) => {
    const built = endpoints.map((partial) => createEndpoint(partial));
    const group = groupWith({ endpoints: built });

    const ruleset = compileRuleset(stateWith([group]), PAGE_URL);

    expect(ruleset.endpoints.map((endpoint) => endpoint.endpointId)).toEqual(
      expected.map((index) => built[index]!.id),
    );
  });

  it("breaks ties by group order, then endpoint order", () => {
    const first = createEndpoint({ url: "/api/users" });
    const second = createEndpoint({ url: "/api/users" });
    const laterGroup = createEndpoint({ url: "/api/users" });

    const ruleset = compileRuleset(
      stateWith([
        groupWith({ endpoints: [first, second] }),
        groupWith({ endpoints: [laterGroup] }),
      ]),
      PAGE_URL,
    );

    expect(ruleset.endpoints.map((endpoint) => endpoint.endpointId)).toEqual([
      first.id,
      second.id,
      laterGroup.id,
    ]);
  });
});
