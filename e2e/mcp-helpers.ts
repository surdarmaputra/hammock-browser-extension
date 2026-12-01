import { spawn, type ChildProcess } from "node:child_process";
import { createConnection, createServer } from "node:net";
import path from "node:path";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import type { BrowserContext, Worker } from "@playwright/test";

// The evaluate callbacks below run inside the extension service worker, where
// the `chrome` global exists at runtime; this is their compile-time shape.
declare const chrome: {
  storage: { local: { set(items: Record<string, unknown>): Promise<void> } };
};

const MCP_SERVER_ENTRY = path.join(
  process.cwd(),
  ".output",
  "mcp",
  "hammock-mcp.mjs",
);
const START_TIMEOUT_MS = 15_000;
const STOP_TIMEOUT_MS = 3_000;

export interface McpServerHandle {
  port: number;
  url: string;
  stop: () => Promise<void>;
}

/** Reserve a free localhost port for a server the extension dials. */
export async function freePort(): Promise<number> {
  const server = createServer();
  const { promise: listening, resolve, reject } = Promise.withResolvers<void>();
  server.once("error", reject);
  server.listen(0, "127.0.0.1", resolve);
  await listening;

  const address = server.address();
  const { promise: closed, resolve: closed_ } = Promise.withResolvers<void>();
  server.close(() => closed_());
  await closed;

  if (address === null || typeof address !== "object") {
    throw new Error("Could not allocate a free port.");
  }
  return address.port;
}

/** Wait until something accepts TCP connections on `port`. */
async function waitForPort(port: number, stderr: () => string): Promise<void> {
  const deadline = Date.now() + START_TIMEOUT_MS;
  const { promise, resolve, reject } = Promise.withResolvers<void>();

  const attempt = (): void => {
    const socket = createConnection({ port, host: "127.0.0.1" });
    socket.once("connect", () => {
      socket.destroy();
      resolve();
    });
    socket.once("error", () => {
      socket.destroy();
      if (Date.now() > deadline) {
        reject(
          new Error(
            `hammock-mcp did not listen on port ${port} within ${START_TIMEOUT_MS} ms.\n${stderr()}`,
          ),
        );
        return;
      }
      setTimeout(attempt, 100);
    });
  };
  attempt();

  return promise;
}

/**
 * Start the built `hammock-mcp` on `port` (a free port by default) and wait
 * until it accepts connections.
 */
export async function startMcpServer(port?: number): Promise<McpServerHandle> {
  const listenPort = port ?? (await freePort());
  const child: ChildProcess = spawn(
    process.execPath,
    [MCP_SERVER_ENTRY, "--port", String(listenPort)],
    { cwd: process.cwd(), stdio: ["ignore", "ignore", "pipe"] },
  );

  let stderr = "";
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
  });

  const exited = Promise.withResolvers<never>();
  child.once("exit", (code) => {
    exited.reject(
      new Error(`hammock-mcp exited with code ${String(code)}.\n${stderr}`),
    );
  });

  await Promise.race([waitForPort(listenPort, () => stderr), exited.promise]);

  return {
    port: listenPort,
    url: `http://127.0.0.1:${listenPort}/mcp`,
    stop: async () => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exit = Promise.withResolvers<void>();
      child.once("exit", () => exit.resolve());
      child.kill("SIGTERM");

      const stopped = Promise.withResolvers<boolean>();
      setTimeout(() => stopped.resolve(false), STOP_TIMEOUT_MS);
      void exit.promise.then(() => stopped.resolve(true));

      if (await stopped.promise) return;
      child.kill("SIGKILL");
      await exit.promise;
    },
  };
}

function workerFor(context: BrowserContext): Worker {
  const worker = context.serviceWorkers()[0];
  if (!worker) throw new Error("extension service worker is not running");
  return worker;
}

/** Write agent access settings through the extension service worker. */
export async function setAgentAccess(
  context: BrowserContext,
  port: number,
  enabled: boolean,
): Promise<void> {
  await workerFor(context).evaluate(
    async (agentSettings) => {
      await chrome.storage.local.set({ "hammock:agent": agentSettings });
    },
    { enabled, port },
  );
}

export function enableAgentAccess(
  context: BrowserContext,
  port: number,
): Promise<void> {
  return setAgentAccess(context, port, true);
}

export function disableAgentAccess(
  context: BrowserContext,
  port: number,
): Promise<void> {
  return setAgentAccess(context, port, false);
}

/** Connect an MCP SDK client over Streamable HTTP. */
export async function connectMcp(url: string): Promise<Client> {
  const client = new Client({ name: "hammock-e2e", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url)));
  return client;
}
