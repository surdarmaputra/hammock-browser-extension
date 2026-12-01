import type { McpServer } from "@modelcontextprotocol/server";
import { agentMethods } from "@/core/agent/methods";
import { BridgeError, type ExtensionBridge } from "../bridge";
import { toolError, toolResult } from "./result";

export function registerReadTools(
  server: McpServer,
  bridge: ExtensionBridge,
): void {
  server.registerTool(
    "get_status",
    {
      title: "Get Hammock status",
      description:
        "Check whether Hammock is connected and report its extension version, enabled state, group count and endpoint count.",
      inputSchema: agentMethods.status.params,
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        const extension = await bridge.call("status", {});
        return toolResult({ connected: true, port: bridge.port, extension });
      } catch (error) {
        // A disconnected browser is an expected state, not a tool failure.
        if (error instanceof BridgeError && error.code === "not_connected") {
          return toolResult({
            connected: false,
            port: bridge.port,
            hint: error.message,
          });
        }
        return toolError(error);
      }
    },
  );
}
