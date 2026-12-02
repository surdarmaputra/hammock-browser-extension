// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import type { ExtensionBridge } from "../bridge";
import { createHammockServer } from "../server";
import {
  connectExtension,
  sendHello,
  startBridge,
  waitForOpen,
  type TestBridge,
} from "../test-utils";
import { DestructiveToolResultSchema, StatusToolResultSchema } from "./output";

const STATUS = {
  extensionVersion: "9.9.9",
  enabled: true,
  groupCount: 1,
  endpointCount: 0,
  globalVariables: [],
  logLevel: "hits",
};

const GROUP = {
  id: "group-1",
  name: "Local API",
  enabled: true,
  sites: [],
  activeEnvironment: null,
  endpointCount: 0,
  enabledEndpointCount: 0,
  variables: [],
  environments: [],
  endpoints: [],
};

type Answer =
  { ok: true; result: unknown } | { ok: false; code: string; message: string };

interface OpenClient {
  client: Client;
  close: () => Promise<void>;
}

let current: TestBridge | undefined;

afterEach(async () => {
  await current?.cleanup();
  current = undefined;
});

async function openClient(
  bridge: ExtensionBridge,
  port: number,
): Promise<OpenClient> {
  const server = createHammockServer(bridge, { port });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);

  const client = new Client({ name: "hammock-test", version: "1.0.0" });
  await client.connect(clientTransport);

  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

async function startExtension(
  responder: (method: string) => Answer,
): Promise<TestBridge> {
  const bridge = await startBridge();
  const ws = connectExtension(bridge.port);
  await waitForOpen(ws);
  ws.on("message", (data) => {
    const message = JSON.parse(data.toString()) as {
      type?: string;
      id?: string;
      method?: string;
    };
    if (message.type !== "request" || message.id === undefined) return;
    const answer = responder(message.method ?? "");
    ws.send(
      JSON.stringify(
        answer.ok
          ? {
              type: "response",
              id: message.id,
              ok: true,
              result: answer.result,
            }
          : {
              type: "response",
              id: message.id,
              ok: false,
              error: { code: answer.code, message: answer.message },
            },
      ),
    );
  });
  sendHello(ws);
  await vi.waitFor(() => expect(bridge.bridge.connected).toBe(true));
  return bridge;
}

describe("output schemas", () => {
  it("validates get_status while disconnected", async () => {
    current = await startBridge({ connectWaitMs: 20 });
    const { client, close } = await openClient(current.bridge, current.port);

    try {
      const tools = await client.listTools();
      expect(
        tools.tools.find((tool) => tool.name === "get_status"),
      ).toMatchObject({ outputSchema: expect.any(Object) });

      const result = await client.callTool({
        name: "get_status",
        arguments: {},
      });
      expect(result.isError).not.toBe(true);
      expect(
        StatusToolResultSchema.safeParse(result.structuredContent),
      ).toMatchObject({ success: true });
    } finally {
      await close();
    }
  });

  it("validates get_status while connected", async () => {
    current = await startExtension(() => ({ ok: true, result: STATUS }));
    const { client, close } = await openClient(current.bridge, current.port);

    try {
      const result = await client.callTool({
        name: "get_status",
        arguments: {},
      });
      expect(result.isError).not.toBe(true);
      expect(
        StatusToolResultSchema.safeParse(result.structuredContent),
      ).toMatchObject({ success: true });
    } finally {
      await close();
    }
  });

  it("validates both delete outcomes", async () => {
    current = await startExtension((method) => {
      if (method === "get_group") return { ok: true, result: { group: GROUP } };
      return { ok: true, result: { deleted: true } };
    });
    const { client, close } = await openClient(current.bridge, current.port);

    try {
      const tools = await client.listTools();
      expect(
        tools.tools.find((tool) => tool.name === "delete_group"),
      ).toMatchObject({ outputSchema: expect.any(Object) });

      const first = await client.callTool({
        name: "delete_group",
        arguments: { groupId: GROUP.id },
      });
      expect(first.isError).not.toBe(true);
      const required = DestructiveToolResultSchema.safeParse(
        first.structuredContent,
      );
      expect(required).toMatchObject({ success: true });
      if (!required.success) throw required.error;
      expect(required.data.status).toBe("confirmation_required");
      expect(required.data.confirmationToken).toEqual(expect.any(String));

      const second = await client.callTool({
        name: "delete_group",
        arguments: {
          groupId: GROUP.id,
          confirmationToken: required.data.confirmationToken,
        },
      });
      expect(second.isError).not.toBe(true);
      expect(
        DestructiveToolResultSchema.safeParse(second.structuredContent),
      ).toMatchObject({ success: true, data: { status: "deleted" } });
    } finally {
      await close();
    }
  });

  it("still returns a tool error for a missing group", async () => {
    current = await startExtension(() => ({
      ok: false,
      code: "not_found",
      message: "group missing not found",
    }));
    const { client, close } = await openClient(current.bridge, current.port);

    try {
      const result = await client.callTool({
        name: "get_group",
        arguments: { groupId: "missing" },
      });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toBeUndefined();
      expect(result.content).toEqual([
        { type: "text", text: "group missing not found" },
      ]);
    } finally {
      await close();
    }
  });
});
