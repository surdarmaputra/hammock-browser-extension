// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import type { ExtensionBridge } from "../bridge";
import { createHammockServer } from "../server";
import {
  autoRespond,
  connectExtension,
  sendHello,
  startBridge,
  waitForOpen,
  type TestBridge,
} from "../test-utils";

const STATUS = {
  extensionVersion: "9.9.9",
  enabled: true,
  groupCount: 3,
  endpointCount: 8,
  globalVariables: [],
  logLevel: "hits",
};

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

describe("get_status", () => {
  it("reports disconnected instead of failing when Hammock is absent", async () => {
    current = await startBridge({ connectWaitMs: 20 });
    const { client, close } = await openClient(current.bridge, current.port);

    try {
      const result = await client.callTool({
        name: "get_status",
        arguments: {},
      });
      expect(result.isError).not.toBe(true);

      const data = result.structuredContent as Record<string, unknown>;
      expect(data).toMatchObject({ connected: false, port: current.port });
      expect(typeof data.hint).toBe("string");
      expect(result.content).toEqual([
        { type: "text", text: JSON.stringify(data, null, 2) },
      ]);
    } finally {
      await close();
    }
  });

  it("returns the extension status when Hammock is connected", async () => {
    current = await startBridge();
    const ws = connectExtension(current.port);
    await waitForOpen(ws);
    autoRespond(ws, STATUS);
    sendHello(ws);
    await vi.waitFor(() => expect(current?.bridge.connected).toBe(true));

    const { client, close } = await openClient(current.bridge, current.port);

    try {
      const result = await client.callTool({
        name: "get_status",
        arguments: {},
      });
      expect(result.isError).not.toBe(true);
      expect(result.structuredContent).toEqual({
        connected: true,
        port: current.port,
        extension: STATUS,
      });
    } finally {
      await close();
    }
  });
});
