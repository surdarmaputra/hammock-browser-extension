import type { Client } from "@modelcontextprotocol/client";
import type { BrowserContext } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  connectMcp,
  disableAgentAccess,
  enableAgentAccess,
  freePort,
  startMcpServer,
} from "./mcp-helpers";

// Evaluated in the extension service worker, where `chrome` exists at runtime.
declare const chrome: {
  storage: { local: { set(items: Record<string, unknown>): Promise<void> } };
};

const STATE = {
  schemaVersion: 1,
  settings: { enabled: true, logLevel: "hits" },
  globalVariables: [],
  groups: [
    {
      id: "group-1",
      name: "Local",
      enabled: true,
      sites: ["http://localhost/*"],
      variables: [],
      environments: [],
      activeEnvironmentId: null,
      endpoints: [],
      createdAt: 1,
      updatedAt: 1,
    },
  ],
};

test.setTimeout(90_000);

async function seed(context: BrowserContext): Promise<void> {
  const worker = context.serviceWorkers()[0];
  if (!worker) throw new Error("extension service worker is not running");
  await worker.evaluate(async (state) => {
    await chrome.storage.local.set({ "hammock:state": state });
  }, STATE);
}

async function getStatus(client: Client): Promise<Record<string, unknown>> {
  const result = await client.callTool({
    name: "get_status",
    arguments: {},
  });
  expect(result.isError).not.toBe(true);
  return result.structuredContent as Record<string, unknown>;
}

test("extension connects to hammock-mcp when agent access is enabled", async ({
  context,
}) => {
  await seed(context);
  const server = await startMcpServer();
  const client = await connectMcp(server.url);

  try {
    await enableAgentAccess(context, server.port);
    await expect
      .poll(async () => (await getStatus(client)).connected, {
        timeout: 20_000,
      })
      .toBe(true);

    const status = await getStatus(client);
    expect(status).toMatchObject({ connected: true, port: server.port });
    expect(status.extension).toMatchObject({
      enabled: true,
      groupCount: 1,
      endpointCount: 0,
    });

    await disableAgentAccess(context, server.port);
    await expect
      .poll(async () => (await getStatus(client)).connected, {
        timeout: 30_000,
      })
      .toBe(false);
  } finally {
    await client.close();
    await server.stop();
  }
});

test("extension reconnects when the server starts after agent access", async ({
  context,
}) => {
  await seed(context);
  const port = await freePort();

  // Enabled with nothing listening: the first attempt fails and the client
  // backs off until the server appears.
  await enableAgentAccess(context, port);
  await new Promise((resolve) => setTimeout(resolve, 1_200));

  const server = await startMcpServer(port);
  const client = await connectMcp(server.url);

  try {
    await expect
      .poll(async () => (await getStatus(client)).connected, {
        timeout: 45_000,
      })
      .toBe(true);
  } finally {
    await client.close();
    await server.stop();
  }
});
