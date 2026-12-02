import type { BrowserContext, Page, Worker } from "@playwright/test";
import { expect, test } from "./fixtures";
import { connectMcp, enableAgentAccess, startMcpServer } from "./mcp-helpers";

// The evaluate callbacks below run inside the extension service worker, where
// the `chrome` global exists at runtime; this is their compile-time shape.
declare const chrome: {
  scripting: {
    getRegisteredContentScripts(): Promise<
      { id: string; matches?: string[] }[]
    >;
  };
};

interface FetchPayload {
  status: number;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

interface GroupPayload {
  id: string;
  name: string;
  sites: string[];
  activeEnvironment: { id: string; name: string } | null;
  endpointCount: number;
}

interface EndpointPayload {
  id: string;
  enabled: boolean;
  method: string;
  url: string;
  activeVariant: { id: string; name: string };
  variantCount: number;
}

const MOCKED_PATH = "/api/agent-check";

function workerFor(context: BrowserContext): Worker {
  const worker = context.serviceWorkers()[0];
  if (!worker) throw new Error("extension service worker is not running");
  return worker;
}

async function registeredSites(context: BrowserContext): Promise<string[]> {
  return workerFor(context).evaluate(async () => {
    const scripts = await chrome.scripting.getRegisteredContentScripts();
    return scripts
      .filter((script) => script.id.startsWith("hammock-"))
      .flatMap((script) => script.matches ?? []);
  });
}

async function fetchNow(page: Page, path: string): Promise<FetchPayload> {
  return page.evaluate((requestPath) => {
    const pageWindow = window as unknown as {
      fetchNow(path?: string): Promise<FetchPayload>;
    };
    return pageWindow.fetchNow(requestPath);
  }, path);
}

test.setTimeout(90_000);

test("write tools create mocks, toggle them and add conditional variants", async ({
  context,
}) => {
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

    const created = await client.callTool({
      name: "create_group",
      arguments: {
        name: "Agent mocks",
        sites: ["http://localhost:4317"],
      },
    });
    expect(created.isError).not.toBe(true);
    const createdGroup = created.structuredContent as {
      groupId: string;
      sitesNeedingPermission: string[];
      group: GroupPayload;
    };
    expect(createdGroup.sitesNeedingPermission).toEqual([]);
    expect(createdGroup.group).toMatchObject({
      name: "Agent mocks",
      sites: ["http://localhost/*"],
      endpointCount: 0,
    });
    const { groupId } = createdGroup;

    const invalid = await client.callTool({
      name: "create_group",
      arguments: { name: "Invalid", sites: ["ftp://example.com"] },
    });
    expect(invalid.isError).toBe(true);
    expect(invalid.content?.[0]).toMatchObject({
      type: "text",
      text: expect.stringContaining("invalid site"),
    });

    const createdEndpoint = await client.callTool({
      name: "create_endpoint",
      arguments: {
        groupId,
        name: "Agent check",
        method: "GET",
        url: MOCKED_PATH,
        response: {
          kind: "mock",
          status: 201,
          headers: [{ key: "x-agent", value: "yes" }],
          body: { type: "json", content: '{"mocked":"agent"}' },
        },
      },
    });
    expect(createdEndpoint.isError).not.toBe(true);
    const endpointResult = createdEndpoint.structuredContent as {
      endpointId: string;
      variantId: string;
      endpoint: EndpointPayload;
    };
    expect(endpointResult.endpoint).toMatchObject({
      name: "Agent check",
      enabled: true,
      method: "GET",
      url: MOCKED_PATH,
      variantCount: 1,
    });
    const { endpointId, variantId } = endpointResult;

    await expect
      .poll(() => registeredSites(context))
      .toContain("http://localhost/*");

    const page = await context.newPage();
    await page.goto("/fetch.html");

    const mocked = await fetchNow(page, MOCKED_PATH);
    expect(mocked).toMatchObject({
      status: 201,
      body: { mocked: "agent" },
    });
    expect(mocked.headers["x-agent"]).toBe("yes");

    const disabled = await client.callTool({
      name: "set_enabled",
      arguments: {
        target: { kind: "endpoint", groupId, endpointId },
        enabled: false,
      },
    });
    expect(disabled.isError).not.toBe(true);
    expect(
      (disabled.structuredContent as { endpoint: EndpointPayload }).endpoint
        .enabled,
    ).toBe(false);

    await expect
      .poll(async () => (await fetchNow(page, MOCKED_PATH)).body)
      .toEqual({ real: true, method: "GET", path: MOCKED_PATH });

    await client.callTool({
      name: "set_enabled",
      arguments: {
        target: { kind: "endpoint", groupId, endpointId },
        enabled: true,
      },
    });
    await expect
      .poll(async () => (await fetchNow(page, MOCKED_PATH)).body)
      .toEqual({ mocked: "agent" });

    const createdVariant = await client.callTool({
      name: "create_variant",
      arguments: {
        groupId,
        endpointId,
        name: "Special",
        conditions: {
          op: "and",
          items: [
            {
              source: "query",
              key: "special",
              operator: "equals",
              value: "yes",
            },
          ],
        },
        response: {
          kind: "mock",
          body: { type: "json", content: '{"variant":"draft"}' },
        },
      },
    });
    expect(createdVariant.isError).not.toBe(true);
    const specialVariantId = (
      createdVariant.structuredContent as { variantId: string }
    ).variantId;

    const updatedVariant = await client.callTool({
      name: "update_variant",
      arguments: {
        groupId,
        endpointId,
        variantId: specialVariantId,
        response: {
          kind: "mock",
          body: { type: "json", content: '{"variant":"special"}' },
        },
      },
    });
    expect(updatedVariant.isError).not.toBe(true);
    expect(
      (updatedVariant.structuredContent as { endpoint: EndpointPayload })
        .endpoint.variantCount,
    ).toBe(2);

    await expect
      .poll(
        async () => (await fetchNow(page, `${MOCKED_PATH}?special=yes`)).body,
      )
      .toEqual({ variant: "special" });
    expect((await fetchNow(page, MOCKED_PATH)).body).toEqual({
      mocked: "agent",
    });

    const updatedGroup = await client.callTool({
      name: "update_group",
      arguments: {
        groupId,
        addSites: ["https://example.com"],
      },
    });
    expect(updatedGroup.isError).not.toBe(true);
    const groupUpdate = updatedGroup.structuredContent as {
      sitesNeedingPermission: string[];
      group: GroupPayload;
    };
    expect(groupUpdate.group.sites).toEqual([
      "http://localhost/*",
      "https://example.com/*",
    ]);
    expect(groupUpdate.sitesNeedingPermission).toEqual([
      "https://example.com/*",
    ]);

    const environment = await client.callTool({
      name: "create_environment",
      arguments: {
        groupId,
        name: "staging",
        baseUrl: "https://staging.example.com",
      },
    });
    expect(environment.isError).not.toBe(true);
    const environmentResult = environment.structuredContent as {
      environmentId: string;
      group: GroupPayload;
    };
    expect(environmentResult.group.activeEnvironment).toMatchObject({
      id: environmentResult.environmentId,
      name: "staging",
    });

    const variable = await client.callTool({
      name: "set_variable",
      arguments: {
        scope: {
          kind: "environment",
          groupId,
          environmentId: environmentResult.environmentId,
        },
        key: "token",
        value: "abc",
      },
    });
    expect(variable.isError).not.toBe(true);
    expect(
      (
        variable.structuredContent as {
          variable: { key: string; value: string; enabled: boolean };
        }
      ).variable,
    ).toMatchObject({ key: "token", value: "abc", enabled: true });

    const active = await client.callTool({
      name: "set_active_variant",
      arguments: { groupId, endpointId, variantId },
    });
    expect(active.isError).not.toBe(true);
    expect(
      (active.structuredContent as { endpoint: EndpointPayload }).endpoint
        .activeVariant.id,
    ).toBe(variantId);
  } finally {
    await client.close();
    await server.stop();
  }
});

test("move_endpoints moves endpoints between groups in one call", async ({
  context,
}) => {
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

    const source = await client.callTool({
      name: "create_group",
      arguments: { name: "Source" },
    });
    expect(source.isError).not.toBe(true);
    const sourceGroupId = (source.structuredContent as { groupId: string })
      .groupId;

    const target = await client.callTool({
      name: "create_group",
      arguments: { name: "Target" },
    });
    expect(target.isError).not.toBe(true);
    const targetGroupId = (target.structuredContent as { groupId: string })
      .groupId;

    const endpointIds: string[] = [];
    for (const url of ["/api/move-one", "/api/move-two"]) {
      const created = await client.callTool({
        name: "create_endpoint",
        arguments: { groupId: sourceGroupId, method: "GET", url },
      });
      expect(created.isError).not.toBe(true);
      endpointIds.push(
        (created.structuredContent as { endpointId: string }).endpointId,
      );
    }

    const moved = await client.callTool({
      name: "move_endpoints",
      arguments: {
        sourceGroupId,
        endpointIds,
        targetGroupId,
      },
    });
    expect(moved.isError).not.toBe(true);
    const moveResult = moved.structuredContent as {
      moved: EndpointPayload[];
      duplicates: { method: string; url: string }[];
      missingVariables: string[];
    };
    expect(moveResult.moved.map((endpoint) => endpoint.id)).toEqual(
      endpointIds,
    );
    expect(moveResult.duplicates).toEqual([]);
    expect(moveResult.missingVariables).toEqual([]);

    const sourceAfter = await client.callTool({
      name: "get_group",
      arguments: { groupId: sourceGroupId },
    });
    expect(sourceAfter.isError).not.toBe(true);
    const sourceGroup = sourceAfter.structuredContent as {
      group: GroupPayload & { endpoints: EndpointPayload[] };
    };
    expect(sourceGroup.group.endpointCount).toBe(0);
    expect(sourceGroup.group.endpoints).toEqual([]);

    const targetAfter = await client.callTool({
      name: "get_group",
      arguments: { groupId: targetGroupId },
    });
    expect(targetAfter.isError).not.toBe(true);
    const targetGroup = targetAfter.structuredContent as {
      group: GroupPayload & { endpoints: EndpointPayload[] };
    };
    expect(targetGroup.group.endpointCount).toBe(2);
    expect(
      targetGroup.group.endpoints.map((endpoint) => ({
        id: endpoint.id,
        url: endpoint.url,
        variantCount: endpoint.variantCount,
      })),
    ).toEqual([
      { id: endpointIds[0], url: "/api/move-one", variantCount: 1 },
      { id: endpointIds[1], url: "/api/move-two", variantCount: 1 },
    ]);

    const unknown = await client.callTool({
      name: "move_endpoints",
      arguments: {
        sourceGroupId,
        endpointIds: ["missing-endpoint"],
        targetGroupId,
      },
    });
    expect(unknown.isError).toBe(true);
    expect(unknown.content?.[0]).toMatchObject({
      type: "text",
      text: expect.stringContaining("missing-endpoint"),
    });

    const untouched = await client.callTool({
      name: "get_group",
      arguments: { groupId: targetGroupId },
    });
    expect(untouched.isError).not.toBe(true);
    expect(
      (untouched.structuredContent as { group: GroupPayload }).group
        .endpointCount,
    ).toBe(2);
  } finally {
    await client.close();
    await server.stop();
  }
});
