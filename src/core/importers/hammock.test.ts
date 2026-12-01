import { describe, expect, it } from "vitest";

import { createEndpoint, createGroup, createVariant } from "@/core/defaults";
import type {
  ConditionGroup,
  Group,
  HammockState,
  VariantResponse,
} from "@/core/model";
import { applyImport } from "./apply";
import {
  HAMMOCK_FORMAT,
  HAMMOCK_VERSION,
  hammockFileName,
  parseHammock,
  serializeHammock,
} from "./hammock";

function normalizeConditions(conditions: ConditionGroup | null): unknown {
  if (!conditions) return null;
  return {
    op: conditions.op,
    items: conditions.items.map((item) =>
      "op" in item
        ? normalizeConditions(item)
        : {
            source: item.source,
            key: item.key,
            operator: item.operator,
            value: item.value,
            caseSensitive: item.caseSensitive,
          },
    ),
  };
}

function normalizeResponse(response: VariantResponse): unknown {
  if (response.kind !== "mock") return response;
  return {
    kind: response.kind,
    status: response.status,
    statusText: response.statusText,
    headers: response.headers.map((header) => ({
      key: header.key,
      value: header.value,
      enabled: header.enabled,
    })),
    body: response.body,
    delay: response.delay,
  };
}

/** Everything a Hammock export round trip must preserve, without IDs. */
function normalizeGroup(group: Group) {
  return {
    name: group.name,
    enabled: group.enabled,
    variables: group.variables.map((variable) => ({
      key: variable.key,
      value: variable.value,
      enabled: variable.enabled,
    })),
    environments: group.environments.map((environment) => ({
      name: environment.name,
      variables: environment.variables.map((variable) => ({
        key: variable.key,
        value: variable.value,
        enabled: variable.enabled,
      })),
    })),
    activeEnvironment:
      group.environments.find(
        (environment) => environment.id === group.activeEnvironmentId,
      )?.name ?? null,
    endpoints: group.endpoints.map((endpoint) => ({
      name: endpoint.name,
      enabled: endpoint.enabled,
      method: endpoint.method,
      url: endpoint.url,
      urlMatch: endpoint.urlMatch,
      tags: endpoint.tags,
      selection: endpoint.selection,
      activeVariant:
        endpoint.variants.find(
          (variant) => variant.id === endpoint.activeVariantId,
        )?.name ?? null,
      variants: endpoint.variants.map((variant) => ({
        name: variant.name,
        conditions: normalizeConditions(variant.conditions),
        response: normalizeResponse(variant.response),
      })),
    })),
  };
}

function richGroup(): Group {
  const group = createGroup("Payments API");
  group.sites = ["http://localhost/*"];
  group.variables = [
    { id: "group-token", key: "token", value: "secret", enabled: true },
  ];

  const local = {
    id: "environment-local",
    name: "local",
    variables: [
      {
        id: "local-base",
        key: "baseUrl",
        value: "http://localhost:3000",
        enabled: true,
      },
    ],
  };
  const staging = {
    id: "environment-staging",
    name: "staging",
    variables: [
      {
        id: "staging-base",
        key: "baseUrl",
        value: "https://staging.acme.dev",
        enabled: true,
      },
    ],
  };
  group.environments = [local, staging];
  group.activeEnvironmentId = local.id;

  const ok = createVariant("Success");
  ok.response = {
    kind: "mock",
    status: 200,
    statusText: "",
    headers: [
      {
        id: "header-content-type",
        key: "content-type",
        value: "application/json",
        enabled: true,
      },
    ],
    body: { type: "json", content: '{"items":[]}' },
    delay: { mode: "fixed", ms: 80 },
  };
  const slow = createVariant("Slow");
  slow.conditions = {
    id: "conditions",
    op: "and",
    items: [
      {
        id: "condition",
        source: "query",
        key: "page",
        operator: "gte",
        value: "2",
        caseSensitive: false,
      },
      {
        id: "nested-group",
        op: "or",
        items: [
          {
            id: "nested-condition",
            source: "header",
            key: "x-slow",
            operator: "exists",
            value: "",
            caseSensitive: false,
          },
        ],
      },
    ],
  };
  slow.response = {
    kind: "passthrough",
    delay: { mode: "range", minMs: 100, maxMs: 300 },
  };

  group.endpoints = [
    createEndpoint({
      name: "List users",
      method: "GET",
      url: "/users",
      tags: ["Users"],
      variants: [ok, slow],
      activeVariantId: slow.id,
    }),
    createEndpoint({
      name: "Create order",
      method: "POST",
      url: "/orders",
      selection: "random",
      variants: [
        {
          ...createVariant("Accepted"),
          response: {
            kind: "failure",
            failure: "timeout",
            delay: { mode: "none" },
          },
        },
      ],
    }),
  ];
  return group;
}

describe("hammock export", () => {
  it("writes the SPEC §9 envelope and a downloadable file name", () => {
    const exportedAt = new Date("2026-01-02T03:04:05.000Z");
    const text = serializeHammock([richGroup()], exportedAt);
    const document = JSON.parse(text) as Record<string, unknown>;

    expect(document.format).toBe(HAMMOCK_FORMAT);
    expect(document.version).toBe(HAMMOCK_VERSION);
    expect(document.exportedAt).toBe("2026-01-02T03:04:05.000Z");
    expect(document.groups).toHaveLength(1);
    expect(text.endsWith("\n")).toBe(true);

    expect(hammockFileName("Payments API")).toBe("hammock-payments-api.json");
    expect(hammockFileName("  ")).toBe("hammock-group.json");
  });

  it("round trips a group through export and import modulo IDs", async () => {
    const group = richGroup();
    const parsed = await parseHammock(serializeHammock([group]));

    expect(parsed.warnings).toEqual([]);
    expect(parsed.groupName).toBe("Payments API");

    const state: HammockState = {
      schemaVersion: 1,
      settings: { enabled: true, logLevel: "hits" },
      globalVariables: [],
      groups: [],
    };
    const imported = applyImport(state, parsed, { kind: "new" }).groups[0]!;

    expect(normalizeGroup(imported)).toEqual(normalizeGroup(group));
    expect(imported.endpoints[0]!.activeVariantId).toBe(
      imported.endpoints[0]!.variants[1]!.id,
    );
  });
});

describe("parseHammock", () => {
  it("warns and imports only the first group when the file holds several", async () => {
    const text = serializeHammock([richGroup(), createGroup("Second")]);
    const parsed = await parseHammock(text);

    expect(parsed.groupName).toBe("Payments API");
    expect(parsed.endpoints).toHaveLength(2);
    expect(parsed.warnings).toEqual([
      'This file contains 2 groups; only "Payments API" is imported.',
    ]);
  });

  it("rejects text that is not JSON", async () => {
    await expect(parseHammock("curl -X GET")).rejects.toThrow(
      "The file is not valid JSON.",
    );
  });

  it("rejects JSON that is not a Hammock export", async () => {
    const postman = JSON.stringify({
      info: { name: "Collection", schema: "v2.1.0" },
      item: [],
    });
    await expect(parseHammock(postman)).rejects.toThrow(
      "The Hammock export is invalid at format",
    );
  });

  it("rejects a Hammock envelope with invalid groups", async () => {
    const invalid = JSON.stringify({
      format: HAMMOCK_FORMAT,
      version: HAMMOCK_VERSION,
      exportedAt: "2026-01-01T00:00:00.000Z",
      groups: [{ name: "Missing everything" }],
    });
    await expect(parseHammock(invalid)).rejects.toThrow(
      "The Hammock export is invalid at groups.0",
    );
  });
});
