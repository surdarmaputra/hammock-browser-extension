import { randomUUID } from "node:crypto";
import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import {
  AGENT_WS_PATH,
  ExtensionMessageSchema,
  type AgentErrorCode,
  type ExtensionMessage,
  type ServerMessage,
} from "@/core/agent/protocol";
import {
  agentMethods,
  type AgentMethod,
  type AgentParams,
  type AgentResult,
} from "@/core/agent/methods";

const HELLO_TIMEOUT_MS = 5_000;
const DEFAULT_CONNECT_WAIT_MS = 5_000;
const DEFAULT_CALL_TIMEOUT_MS = 10_000;

const EXTENSION_ORIGIN_PREFIX = "chrome-extension://";

/** Close codes used by the bridge. 4000-4999 is the private application range. */
const CLOSE_REPLACED = 4000;
const CLOSE_PROTOCOL_ERROR = 4001;

export class BridgeError extends Error {
  readonly code: AgentErrorCode;

  constructor(code: AgentErrorCode, message: string) {
    super(message);
    this.name = "BridgeError";
    this.code = code;
  }
}

interface PendingCall {
  ws: WebSocket;
  method: AgentMethod;
  timer: NodeJS.Timeout;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

export interface ExtensionBridgeOptions {
  /** Port reported in user-facing messages; the caller owns the HTTP server. */
  port: number;
  /** How long `call` waits for a hello when no extension is connected. */
  connectWaitMs?: number;
  /** How long the first message may take before the socket is closed. */
  helloTimeoutMs?: number;
}

/** Accepts the Hammock extension on a localhost WebSocket and calls it. */
export class ExtensionBridge {
  readonly port: number;

  private readonly connectWaitMs: number;
  private readonly helloTimeoutMs: number;
  private readonly wss = new WebSocketServer({ noServer: true });
  private readonly pending = new Map<string, PendingCall>();
  private readonly sockets = new Set<WebSocket>();
  private readonly connectionWaiters = new Set<() => void>();
  private active: WebSocket | null = null;
  private activeVersion: string | null = null;

  constructor(options: ExtensionBridgeOptions) {
    this.port = options.port;
    this.connectWaitMs = options.connectWaitMs ?? DEFAULT_CONNECT_WAIT_MS;
    this.helloTimeoutMs = options.helloTimeoutMs ?? HELLO_TIMEOUT_MS;
  }

  get connected(): boolean {
    return this.active !== null && this.active.readyState === WebSocket.OPEN;
  }

  get extensionVersion(): string | null {
    return this.activeVersion;
  }

  /** Handles WebSocket upgrades on `AGENT_WS_PATH` for the given HTTP server. */
  attach(server: HttpServer): void {
    server.on("upgrade", (req, socket, head) =>
      this.handleUpgrade(req, socket, head),
    );
  }

  async call<M extends AgentMethod>(
    method: M,
    params: AgentParams<M>,
    options: { timeoutMs?: number } = {},
  ): Promise<AgentResult<M>> {
    const parsedParams = agentMethods[method].params.safeParse(params);
    if (!parsedParams.success) {
      throw new BridgeError(
        "invalid",
        `Invalid ${method} params: ${parsedParams.error.message}`,
      );
    }

    if (!this.connected && !(await this.waitForConnection())) {
      throw new BridgeError(
        "not_connected",
        `Hammock is not connected. Open Chrome with Hammock, then turn on Agent access (port ${this.port}).`,
      );
    }

    const ws = this.active;
    if (!this.connected || ws === null) {
      throw new BridgeError(
        "not_connected",
        `Hammock is not connected. Open Chrome with Hammock, then turn on Agent access (port ${this.port}).`,
      );
    }

    const timeoutMs = options.timeoutMs ?? DEFAULT_CALL_TIMEOUT_MS;
    const id = randomUUID();
    const message: ServerMessage = {
      type: "request",
      id,
      method,
      params: parsedParams.data,
    };

    const { promise, resolve, reject } =
      Promise.withResolvers<AgentResult<M>>();
    const timer = setTimeout(() => {
      this.pending.delete(id);
      reject(
        new BridgeError(
          "timeout",
          `Hammock did not answer ${method} within ${timeoutMs} ms.`,
        ),
      );
    }, timeoutMs);

    this.pending.set(id, {
      ws,
      method,
      timer,
      resolve: (value) => resolve(value as AgentResult<M>),
      reject,
    });

    ws.send(JSON.stringify(message), (error) => {
      if (!error) return;
      this.pending.delete(id);
      clearTimeout(timer);
      reject(
        new BridgeError(
          "not_connected",
          `Could not send ${method} to Hammock: ${error.message}`,
        ),
      );
    });

    return await promise;
  }

  /** Closes the active connection and stops accepting upgrades. */
  async close(): Promise<void> {
    this.rejectPending("Hammock bridge closed.");
    for (const socket of this.sockets) socket.terminate();
    this.active = null;
    this.activeVersion = null;

    const { promise, resolve } = Promise.withResolvers<void>();
    this.wss.close(() => resolve());
    await promise;
  }

  private handleUpgrade(
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ): void {
    const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    if (pathname !== AGENT_WS_PATH) {
      socket.destroy();
      return;
    }

    const origin = req.headers.origin;
    if (
      typeof origin !== "string" ||
      !origin.startsWith(EXTENSION_ORIGIN_PREFIX)
    ) {
      socket.write(
        "HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
      );
      socket.destroy();
      return;
    }

    this.wss.handleUpgrade(req, socket, head, (ws) => this.accept(ws));
  }

  private accept(ws: WebSocket): void {
    this.sockets.add(ws);
    let greeted = false;
    const helloTimer = setTimeout(() => {
      if (greeted) return;
      ws.close(CLOSE_PROTOCOL_ERROR, "Expected hello within 5 seconds");
    }, this.helloTimeoutMs);

    ws.on("message", (data) => {
      const message = parseMessage(data);
      if (message === null) {
        ws.close(CLOSE_PROTOCOL_ERROR, "Invalid message");
        return;
      }

      if (message.type === "hello") {
        if (greeted) {
          ws.close(CLOSE_PROTOCOL_ERROR, "Duplicate hello");
          return;
        }
        greeted = true;
        clearTimeout(helloTimer);
        this.adopt(ws, message.extensionVersion);
        return;
      }

      if (!greeted) {
        ws.close(CLOSE_PROTOCOL_ERROR, "Expected hello first");
        return;
      }

      if (message.type === "ping") {
        ws.send(JSON.stringify({ type: "pong" } satisfies ServerMessage));
        return;
      }

      this.handleResponse(ws, message);
    });

    ws.on("close", () => {
      clearTimeout(helloTimer);
      this.sockets.delete(ws);
      this.handleClose(ws);
    });

    // A socket error is always followed by a close event; swallowing it here
    // keeps `ws` from throwing an unhandled `error`.
    ws.on("error", () => undefined);
  }

  private adopt(ws: WebSocket, extensionVersion: string): void {
    if (this.active === ws) {
      this.activeVersion = extensionVersion;
      return;
    }

    const previous = this.active;
    this.active = ws;
    this.activeVersion = extensionVersion;

    if (previous !== null) {
      previous.close(CLOSE_REPLACED, "Replaced by a newer connection");
    }

    for (const waiter of this.connectionWaiters) waiter();
    this.connectionWaiters.clear();
  }

  private handleResponse(
    ws: WebSocket,
    message: Extract<ExtensionMessage, { type: "response" }>,
  ): void {
    const call = this.pending.get(message.id);
    if (call === undefined || call.ws !== ws) return;

    this.pending.delete(message.id);
    clearTimeout(call.timer);

    if (!message.ok) {
      call.reject(new BridgeError(message.error.code, message.error.message));
      return;
    }

    const parsed = agentMethods[call.method].result.safeParse(message.result);
    if (!parsed.success) {
      call.reject(
        new BridgeError(
          "invalid",
          `Hammock returned an invalid ${call.method} result: ${parsed.error.message}`,
        ),
      );
      return;
    }

    call.resolve(parsed.data);
  }

  private handleClose(ws: WebSocket): void {
    if (this.active === ws) {
      this.active = null;
      this.activeVersion = null;
    }

    for (const [id, call] of this.pending) {
      if (call.ws !== ws) continue;
      this.pending.delete(id);
      clearTimeout(call.timer);
      call.reject(
        new BridgeError(
          "not_connected",
          "Hammock disconnected before answering.",
        ),
      );
    }
  }

  private waitForConnection(): Promise<boolean> {
    if (this.connected) return Promise.resolve(true);

    const { promise, resolve } = Promise.withResolvers<boolean>();
    const done = () => {
      clearTimeout(timer);
      this.connectionWaiters.delete(done);
      resolve(true);
    };
    const timer = setTimeout(() => {
      this.connectionWaiters.delete(done);
      resolve(false);
    }, this.connectWaitMs);

    this.connectionWaiters.add(done);
    return promise;
  }

  private rejectPending(message: string): void {
    for (const [id, call] of this.pending) {
      this.pending.delete(id);
      clearTimeout(call.timer);
      call.reject(new BridgeError("not_connected", message));
    }
  }
}

function parseMessage(data: RawData): ExtensionMessage | null {
  let text: string;
  if (typeof data === "string") {
    text = data;
  } else if (Array.isArray(data)) {
    text = Buffer.concat(data).toString("utf8");
  } else if (data instanceof ArrayBuffer) {
    text = Buffer.from(data).toString("utf8");
  } else {
    text = data.toString("utf8");
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }

  const parsed = ExtensionMessageSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
