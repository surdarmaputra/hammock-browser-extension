// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { AGENT_PROTOCOL_VERSION } from "@/core/agent/protocol";
import { BridgeError } from "./bridge";
import {
  connectExtension,
  nextMessage,
  sendHello,
  startBridge,
  waitForClose,
  waitForOpen,
  type TestBridge,
} from "./test-utils";

let current: TestBridge | undefined;

afterEach(async () => {
  await current?.cleanup();
  current = undefined;
});

async function start(
  options: Parameters<typeof startBridge>[0] = {},
): Promise<TestBridge> {
  current = await startBridge(options);
  return current;
}

async function connectHello(
  port: number,
  extensionVersion = "1.0.0",
): Promise<WebSocket> {
  const ws = connectExtension(port);
  await waitForOpen(ws);
  sendHello(ws, AGENT_PROTOCOL_VERSION, extensionVersion);
  await vi.waitFor(() => expect(current?.bridge.connected).toBe(true));
  return ws;
}

describe("ExtensionBridge", () => {
  it("rejects an upgrade from a non-extension origin", async () => {
    const { port } = await start();

    const { promise, resolve, reject } = Promise.withResolvers<number>();
    const ws = connectExtension(port, "https://evil.example");
    ws.on("unexpected-response", (_request, response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    });
    ws.on("open", () => reject(new Error("upgrade should have been rejected")));
    ws.on("error", () => undefined);

    await expect(promise).resolves.toBe(403);
    ws.terminate();
  });

  it("closes a socket that does not say hello in time", async () => {
    const { port } = await start({ helloTimeoutMs: 50 });
    const ws = connectExtension(port);
    await waitForOpen(ws);

    const closed = await waitForClose(ws);
    expect(closed.code).toBe(4001);
  });

  it("closes a socket that announces another protocol version", async () => {
    const { port } = await start();
    const ws = connectExtension(port);
    await waitForOpen(ws);
    sendHello(ws, AGENT_PROTOCOL_VERSION + 1);

    const closed = await waitForClose(ws);
    expect(closed.code).toBe(4001);
  });

  it("round-trips a request and validates the result", async () => {
    const { bridge, port } = await start();
    const ws = await connectHello(port);

    const call = bridge.call("status", {});
    const request = await nextMessage(ws);
    expect(request).toMatchObject({
      type: "request",
      method: "status",
      params: {},
    });

    ws.send(
      JSON.stringify({
        type: "response",
        id: request.id,
        ok: true,
        result: {
          extensionVersion: "1.0.0",
          enabled: true,
          groupCount: 2,
          endpointCount: 5,
          globalVariables: [],
          logLevel: "off",
        },
      }),
    );

    await expect(call).resolves.toEqual({
      extensionVersion: "1.0.0",
      enabled: true,
      groupCount: 2,
      endpointCount: 5,
      globalVariables: [],
      logLevel: "off",
    });
  });

  it("fails with not_connected when no extension appears within connectWaitMs", async () => {
    const { bridge, port } = await start({ connectWaitMs: 30 });

    const error = await bridge
      .call("status", {})
      .catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(BridgeError);
    expect((error as BridgeError).code).toBe("not_connected");
    expect((error as BridgeError).message).toContain(`port ${port}`);
  });

  it("times out a request the extension never answers", async () => {
    const { bridge, port } = await start();
    const ws = await connectHello(port);

    const error = await bridge
      .call("status", {}, { timeoutMs: 30 })
      .catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(BridgeError);
    expect((error as BridgeError).code).toBe("timeout");
    ws.terminate();
  });

  it("rejects pending calls when the extension disconnects", async () => {
    const { bridge, port } = await start();
    const ws = await connectHello(port);

    const call = bridge.call("status", {});
    await nextMessage(ws);
    ws.close();

    const error = await call.catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(BridgeError);
    expect((error as BridgeError).code).toBe("not_connected");
  });

  it("replaces an older connection with the newest one", async () => {
    const { bridge, port } = await start();
    const older = await connectHello(port, "1.0.0");

    const olderClosed = waitForClose(older);
    await connectHello(port, "2.0.0");

    expect((await olderClosed).code).toBe(4000);
    expect(bridge.extensionVersion).toBe("2.0.0");
    expect(bridge.connected).toBe(true);
  });

  it("answers ping with pong", async () => {
    const { port } = await start();
    const ws = await connectHello(port);

    ws.send(JSON.stringify({ type: "ping" }));
    await expect(nextMessage(ws)).resolves.toEqual({ type: "pong" });
  });

  it("closes a socket that skips hello", async () => {
    const { port } = await start();
    const ws = connectExtension(port);
    await waitForOpen(ws);

    ws.send(JSON.stringify({ type: "ping" }));
    const closed = await waitForClose(ws);
    expect(closed.code).toBe(4001);
  });
});
