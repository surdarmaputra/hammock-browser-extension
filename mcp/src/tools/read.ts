import type { McpServer } from "@modelcontextprotocol/server";
import { agentMethods } from "@/core/agent/methods";
import { BridgeError, type ExtensionBridge } from "../bridge";
import { StatusToolResultSchema } from "./output";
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
      outputSchema: StatusToolResultSchema,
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

  server.registerTool(
    "list_groups",
    {
      title: "List Hammock groups",
      description: [
        "List the mock groups with their id, name, enabled state, sites, active environment (null when none) and endpoint counts (total and enabled).",
        "Call get_group with a group id to read its variables, environments and endpoints.",
      ].join("\n"),
      inputSchema: agentMethods.list_groups.params,
      outputSchema: agentMethods.list_groups.result,
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        return toolResult(await bridge.call("list_groups", {}));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "get_group",
    {
      title: "Get Hammock group",
      description: [
        "Read one group: its variables, environments and an EndpointSummary for each endpoint.",
        "Each summary carries method, url, urlMatch, selection, tags, activeVariant and variantCount.",
        "Call get_endpoint with groupId and endpointId for conditions and full responses.",
      ].join("\n"),
      inputSchema: agentMethods.get_group.params,
      outputSchema: agentMethods.get_group.result,
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      try {
        return toolResult(await bridge.call("get_group", args));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "get_endpoint",
    {
      title: "Get Hammock endpoint",
      description: [
        "Read one endpoint's full stored definition: method, url and urlMatch (path wildcards and params, or regex), selection (active, sequence or random), and every variant.",
        "A variant's conditions pick it for a request (null means fallback); its response is a mock (status, headers, body, delay), passthrough or failure.",
      ].join("\n"),
      inputSchema: agentMethods.get_endpoint.params,
      outputSchema: agentMethods.get_endpoint.result,
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      try {
        return toolResult(await bridge.call("get_endpoint", args));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "find_endpoints",
    {
      title: "Find Hammock endpoints",
      description: [
        "Search endpoints across groups. query matches a case-insensitive substring of name or url; method, groupId and enabled narrow the result further.",
        "Each hit includes the EndpointSummary fields (urlMatch, selection, tags, activeVariant, variantCount) plus groupId and groupName.",
        "Call get_endpoint with the hit's groupId and id to read conditions and responses.",
      ].join("\n"),
      inputSchema: agentMethods.find_endpoints.params,
      outputSchema: agentMethods.find_endpoints.result,
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      try {
        return toolResult(await bridge.call("find_endpoints", args));
      } catch (error) {
        return toolError(error);
      }
    },
  );
}
