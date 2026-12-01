import {
  createServer,
  type IncomingMessage,
  type Server as HttpServer,
} from "node:http";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import {
  localhostHostValidation,
  localhostOriginValidation,
  toNodeHandler,
} from "@modelcontextprotocol/node";
import { DEFAULT_AGENT_PORT, MCP_HTTP_PATH } from "@/core/agent/protocol";
import { ExtensionBridge } from "./bridge";
import { createHammockServer } from "./server";

interface CliOptions {
  stdio: boolean;
  port: number;
}

function parsePort(value: string | undefined, source: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(
      `${source} must be a port number between 1 and 65535, got ${String(value)}.`,
    );
  }
  return port;
}

function parseArgs(argv: string[]): CliOptions {
  let stdio = false;
  let port: number | undefined;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === undefined) break;
    if (arg === "--stdio") {
      stdio = true;
    } else if (arg === "--port") {
      index += 1;
      port = parsePort(argv[index], "--port");
    } else if (arg.startsWith("--port=")) {
      port = parsePort(arg.slice("--port=".length), "--port");
    } else {
      throw new Error(
        `Unknown argument: ${arg}. Usage: hammock-mcp [--stdio] [--port N].`,
      );
    }
  }

  if (port === undefined && process.env.HAMMOCK_MCP_PORT !== undefined) {
    port = parsePort(process.env.HAMMOCK_MCP_PORT, "HAMMOCK_MCP_PORT");
  }

  return { stdio, port: port ?? DEFAULT_AGENT_PORT };
}

function listen(server: HttpServer, port: number): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  server.once("error", reject);
  server.listen(port, "127.0.0.1", () => {
    server.off("error", reject);
    resolve();
  });
  return promise;
}

function requestPath(req: IncomingMessage): string {
  // `req.url` is a request-target such as "/mcp"; the base only satisfies URL.
  return new URL(req.url ?? "/", "http://127.0.0.1").pathname;
}

function createHttpMcpServer(
  bridge: ExtensionBridge,
  port: number,
): HttpServer {
  const report = (error: Error) =>
    process.stderr.write(`hammock-mcp: ${error.message}\n`);
  const handler = createMcpHandler(
    () => createHammockServer(bridge, { port }),
    {
      onerror: report,
    },
  );
  const handleRequest = toNodeHandler(handler, { onerror: report });
  const validHost = localhostHostValidation();
  const validOrigin = localhostOriginValidation();

  return createServer((req, res) => {
    if (requestPath(req) !== MCP_HTTP_PATH) {
      res.statusCode = 404;
      res.end("Not found");
      return;
    }
    if (!validHost(req, res)) return;
    if (!validOrigin(req, res)) return;

    void handleRequest(req, res).catch(report);
  });
}

function createNotFoundServer(): HttpServer {
  return createServer((_req, res) => {
    res.statusCode = 404;
    res.end("Not found");
  });
}

function address(port: number): string {
  return `ws://127.0.0.1:${port}/extension`;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const bridge = new ExtensionBridge({ port: options.port });
  const httpServer = options.stdio
    ? createNotFoundServer()
    : createHttpMcpServer(bridge, options.port);
  bridge.attach(httpServer);

  httpServer.on("error", (error) => {
    if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") return;
    process.stderr.write(`hammock-mcp: ${error.message}\n`);
  });

  try {
    await listen(httpServer, options.port);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") {
      process.stderr.write(
        `Port ${options.port} is in use. Another hammock-mcp is probably running: ` +
          `point your agent at http://127.0.0.1:${options.port}/mcp, or pass --port.\n`,
      );
      process.exit(1);
    }
    throw error;
  }

  const shutdown = async () => {
    const { promise, resolve } = Promise.withResolvers<void>();
    httpServer.close(() => resolve());
    await bridge.close();
    await promise;
  };

  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());

  if (options.stdio) {
    process.stderr.write(
      `hammock-mcp: stdio transport; extension bridge at ${address(options.port)}\n`,
    );
    serveStdio(() => createHammockServer(bridge, { port: options.port }), {
      onerror: (error) =>
        process.stderr.write(`hammock-mcp: ${error.message}\n`),
    });
    process.stdin.once("end", () => void shutdown());
    return;
  }

  process.stderr.write(
    `hammock-mcp: MCP at http://127.0.0.1:${options.port}${MCP_HTTP_PATH}; ` +
      `extension bridge at ${address(options.port)}\n`,
  );
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`hammock-mcp: ${message}\n`);
  process.exit(1);
});
