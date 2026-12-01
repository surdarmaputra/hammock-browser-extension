import { McpServer } from "@modelcontextprotocol/server";
import pkg from "../../package.json";
import type { ExtensionBridge } from "./bridge";
import { registerDestructiveTools } from "./tools/destructive";
import { registerReadTools } from "./tools/read";
import { registerWriteTools } from "./tools/write";

export interface HammockServerOptions {
  /** Port of the local server, reported by tools such as `get_status`. */
  port: number;
}

/** Builds one MCP server instance; HTTP mode creates one per request. */
export function createHammockServer(
  bridge: ExtensionBridge,
  options: HammockServerOptions,
): McpServer {
  const instructions = [
    `Hammock mocks REST responses in the user's browser and is reachable on port ${options.port}.`,
    "Call get_status first to check the connection and see the current groups and endpoints.",
    "Delete tools require the user's explicit confirmation before you call them.",
  ].join(" ");

  const server = new McpServer(
    { name: "hammock", version: pkg.version },
    { instructions },
  );
  registerReadTools(server, bridge);
  registerWriteTools(server, bridge);
  registerDestructiveTools(server, bridge);
  return server;
}
