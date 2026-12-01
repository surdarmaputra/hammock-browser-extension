import type { BrowserContext } from "@playwright/test";
import { expect, test } from "./fixtures";
import { connectMcp, enableAgentAccess, startMcpServer } from "./mcp-helpers";

// Evaluated in the extension service worker, where `chrome` exists at runtime.
declare const chrome: {
  storage: { local: { set(items: Record<string, unknown>): Promise<void> } };
};

const MOCK_RESPONSE = {
  kind: "mock",
  status: 200,
  statusText: "",
  headers: [],
  body: { type: "json", content: '{"users":[]}' },
  delay: { mode: "none" },
};

const STATE = {
  schemaVersion: 1,
  settings: { enabled: true, logLevel: "verbose" },
  globalVariables: [
    { id: "var-global", key: "token", value: "abc", enabled: true },
  ],
  groups: [
    {
      id: "group-local",
      name: "Local API",
      enabled: true,
      sites: ["http://localhost/*"],
      variables: [
        { id: "var-api-key", key: "apiKey", value: "secret", enabled: true },
      ],
      environments: [
        {
          id: "env-local",
          name: "local",
          variables: [
            {
              id: "var-base-url",
              key: "baseUrl",
              value: "http://localhost:4317",
              enabled: true,
            },
          ],
        },
      ],
      activeEnvironmentId: "env-local",
      endpoints: [
        {
          id: "endpoint-users",
          name: "Get users",
          enabled: true,
          method: "GET",
          url: "/api/users",
          urlMatch: "path",
          tags: ["users"],
          selection: "sequence",
          activeVariantId: "variant-success",
          variants: [
            {
              id: "variant-success",
              name: "Success",
              conditions: {
                id: "condition-group",
                op: "and",
                items: [
                  {
                    id: "condition-page",
                    source: "query",
                    key: "page",
                    operator: "equals",
                    value: "1",
                    caseSensitive: false,
                  },
                ],
              },
              response: MOCK_RESPONSE,
            },
            {
              id: "variant-empty",
              name: "Empty",
              conditions: null,
              response: MOCK_RESPONSE,
            },
          ],
        },
        {
          id: "endpoint-delete",
          name: "Delete user",
          enabled: false,
          method: "DELETE",
          url: "/api/users/:id",
          urlMatch: "path",
          tags: [],
          selection: "active",
          activeVariantId: "variant-deleted",
          variants: [
            {
              id: "variant-deleted",
              name: "Deleted",
              conditions: null,
              response: MOCK_RESPONSE,
            },
          ],
        },
      ],
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: "group-staging",
      name: "Staging",
      enabled: false,
      sites: [],
      variables: [],
      environments: [],
      activeEnvironmentId: null,
      endpoints: [
        {
          id: "endpoint-health",
          name: "Health check",
          enabled: true,
          method: "ANY",
          url: "https://staging.example.com/ping",
          urlMatch: "path",
          tags: ["ops"],
          selection: "random",
          activeVariantId: "variant-up",
          variants: [
            {
              id: "variant-up",
              name: "Up",
              conditions: null,
              response: {
                kind: "mock",
                status: 200,
                statusText: "",
                headers: [],
                body: { type: "text", content: "ok" },
                delay: { mode: "none" },
              },
            },
          ],
        },
      ],
      createdAt: 2,
      updatedAt: 2,
    },
  ],
};

test.setTimeout(90_000);

interface GroupSummaryPayload {
  id: string;
  enabled: boolean;
  sites: string[];
  activeEnvironment: { id: string; name: string } | null;
  endpointCount: number;
  enabledEndpointCount: number;
}

interface EndpointSummaryPayload {
  id: string;
  enabled: boolean;
  method: string;
  url: string;
  urlMatch: string;
  selection: string;
  tags: string[];
  activeVariant: { id: string; name: string };
  variantCount: number;
  groupId?: string;
  groupName?: string;
}

interface EndpointPayload {
  id: string;
  method: string;
  url: string;
  urlMatch: string;
  selection: string;
  activeVariantId: string;
  variants: {
    id: string;
    name: string;
    conditions: { op: string; items: { source: string; key: string }[] } | null;
    response: { kind: string; status?: number; body?: { content: string } };
  }[];
}

async function seed(context: BrowserContext): Promise<void> {
  const worker = context.serviceWorkers()[0];
  if (!worker) throw new Error("extension service worker is not running");
  await worker.evaluate(async (state) => {
    await chrome.storage.local.set({ "hammock:state": state });
  }, STATE);
}

test("read tools expose groups, endpoints, their rules and search", async ({
  context,
}) => {
  await seed(context);
  const server = await startMcpServer();
  const client = await connectMcp(server.url);

  try {
    await enableAgentAccess(context, server.port);
    await expect
      .poll(
        async () => {
          const result = await client.callTool({
            name: "get_status",
            arguments: {},
          });
          return (
            (result.structuredContent as { connected?: boolean }).connected ===
            true
          );
        },
        { timeout: 20_000 },
      )
      .toBe(true);

    const groupsResult = await client.callTool({
      name: "list_groups",
      arguments: {},
    });
    expect(groupsResult.isError).not.toBe(true);
    const groups = (
      groupsResult.structuredContent as {
        groups: GroupSummaryPayload[];
      }
    ).groups;
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      id: "group-local",
      name: "Local API",
      enabled: true,
      sites: ["http://localhost/*"],
      activeEnvironment: { id: "env-local", name: "local" },
      endpointCount: 2,
      enabledEndpointCount: 1,
    });
    expect(groups[1]).toMatchObject({
      id: "group-staging",
      name: "Staging",
      enabled: false,
      activeEnvironment: null,
      endpointCount: 1,
      enabledEndpointCount: 1,
    });

    const groupResult = await client.callTool({
      name: "get_group",
      arguments: { groupId: "group-local" },
    });
    expect(groupResult.isError).not.toBe(true);
    const group = (
      groupResult.structuredContent as {
        group: GroupSummaryPayload & {
          variables: { id: string }[];
          environments: { id: string }[];
          endpoints: EndpointSummaryPayload[];
        };
      }
    ).group;
    expect(group).toMatchObject({
      id: "group-local",
      endpointCount: 2,
      activeEnvironment: { id: "env-local", name: "local" },
    });
    expect(group.variables.map((variable) => variable.id)).toEqual([
      "var-api-key",
    ]);
    expect(group.environments.map((environment) => environment.id)).toEqual([
      "env-local",
    ]);
    expect(group.endpoints).toHaveLength(2);
    expect(group.endpoints[0]).toMatchObject({
      id: "endpoint-users",
      enabled: true,
      method: "GET",
      url: "/api/users",
      urlMatch: "path",
      selection: "sequence",
      tags: ["users"],
      activeVariant: { id: "variant-success", name: "Success" },
      variantCount: 2,
    });

    const endpointResult = await client.callTool({
      name: "get_endpoint",
      arguments: { groupId: "group-local", endpointId: "endpoint-users" },
    });
    expect(endpointResult.isError).not.toBe(true);
    const endpoint = (
      endpointResult.structuredContent as { endpoint: EndpointPayload }
    ).endpoint;
    expect(endpoint).toMatchObject({
      id: "endpoint-users",
      method: "GET",
      url: "/api/users",
      urlMatch: "path",
      selection: "sequence",
      activeVariantId: "variant-success",
    });
    expect(endpoint.variants).toHaveLength(2);
    expect(endpoint.variants[0]!.conditions?.items).toEqual([
      expect.objectContaining({ source: "query", key: "page" }),
    ]);
    expect(endpoint.variants[0]!.response).toMatchObject({
      kind: "mock",
      status: 200,
      body: { content: '{"users":[]}' },
    });
    expect(endpoint.variants[1]!.conditions).toBeNull();

    const byName = await client.callTool({
      name: "find_endpoints",
      arguments: { query: "health" },
    });
    expect(byName.isError).not.toBe(true);
    const nameHits = (
      byName.structuredContent as { endpoints: EndpointSummaryPayload[] }
    ).endpoints;
    expect(nameHits).toHaveLength(1);
    expect(nameHits[0]).toMatchObject({
      id: "endpoint-health",
      groupId: "group-staging",
      groupName: "Staging",
      urlMatch: "path",
      selection: "random",
      activeVariant: { id: "variant-up", name: "Up" },
      variantCount: 1,
    });

    const byUrl = await client.callTool({
      name: "find_endpoints",
      arguments: { query: "/API/" },
    });
    expect(
      (
        byUrl.structuredContent as { endpoints: EndpointSummaryPayload[] }
      ).endpoints.map((hit) => hit.id),
    ).toEqual(["endpoint-users", "endpoint-delete"]);

    const filtered = await client.callTool({
      name: "find_endpoints",
      arguments: { method: "GET", groupId: "group-local", enabled: true },
    });
    expect(
      (
        filtered.structuredContent as { endpoints: EndpointSummaryPayload[] }
      ).endpoints.map((hit) => hit.id),
    ).toEqual(["endpoint-users"]);

    const missing = await client.callTool({
      name: "get_endpoint",
      arguments: { groupId: "group-local", endpointId: "missing" },
    });
    expect(missing.isError).toBe(true);
    expect(missing.content?.[0]).toMatchObject({
      type: "text",
      text: expect.stringContaining("not found"),
    });
  } finally {
    await client.close();
    await server.stop();
  }
});
