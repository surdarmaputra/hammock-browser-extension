import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocket } from "ws";
import { AGENT_PROTOCOL_VERSION, AGENT_WS_PATH } from "@/core/agent/protocol";
import { ExtensionBridge } from "./bridge";

export const EXTENSION_ORIGIN =
  "chrome-extension://abcdefghijklmnopabcdefghijklmnop";

export interface TestBridge {
  bridge: ExtensionBridge;
  port: number;
  cleanup: () => Promise<void>;
}

/** Starts an HTTP server with an attached bridge on an ephemeral port. */
export async function startBridge(
  options: { connectWaitMs?: number; helloTimeoutMs?: number } = {},
): Promise<TestBridge> {
  const server = createServer((_req, res) => {
    res.statusCode = 404;
    res.end();
  });

  const listening = Promise.withResolvers<void>();
  server.once("error", listening.reject);
  server.listen(0, "127.0.0.1", listening.resolve);
  await listening.promise;

  const { port } = server.address() as AddressInfo;
  const bridge = new ExtensionBridge({ port, ...options });
  bridge.attach(server);

  return {
    bridge,
    port,
    cleanup: async () => {
      await bridge.close();
      const closed = Promise.withResolvers<void>();
      server.close(() => closed.resolve());
      await closed.promise;
    },
  };
}

export function connectExtension(
  port: number,
  origin = EXTENSION_ORIGIN,
): WebSocket {
  return new WebSocket(`ws://127.0.0.1:${port}${AGENT_WS_PATH}`, { origin });
}

export function waitForOpen(ws: WebSocket): Promise<void> {
  if (ws.readyState === WebSocket.OPEN) return Promise.resolve();
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  ws.once("open", resolve);
  ws.once("error", reject);
  return promise;
}

export interface CloseEvent {
  code: number;
  reason: string;
}

export function waitForClose(ws: WebSocket): Promise<CloseEvent> {
  const { promise, resolve } = Promise.withResolvers<CloseEvent>();
  ws.once("close", (code, reason) =>
    resolve({ code, reason: reason.toString() }),
  );
  return promise;
}

export function nextMessage(ws: WebSocket): Promise<Record<string, unknown>> {
  const { promise, resolve } = Promise.withResolvers<Record<string, unknown>>();
  ws.once("message", (data) =>
    resolve(JSON.parse(data.toString()) as Record<string, unknown>),
  );
  return promise;
}

export function sendHello(
  ws: WebSocket,
  protocolVersion: number = AGENT_PROTOCOL_VERSION,
  extensionVersion = "1.0.0",
): void {
  ws.send(JSON.stringify({ type: "hello", protocolVersion, extensionVersion }));
}

/** Answers every bridge request with `result`. */
export function autoRespond(ws: WebSocket, result: unknown): void {
  ws.on("message", (data) => {
    const message = JSON.parse(data.toString()) as {
      type?: string;
      id?: string;
    };
    if (message.type !== "request" || message.id === undefined) return;
    ws.send(
      JSON.stringify({ type: "response", id: message.id, ok: true, result }),
    );
  });
}
