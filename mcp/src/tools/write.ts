import type { McpServer } from "@modelcontextprotocol/server";
import { agentMethods } from "@/core/agent/methods";
import type { ExtensionBridge } from "../bridge";
import { toolError, toolResult } from "./result";

const NDJSON_HINT =
  'For a streaming NDJSON API use body { type: "ndjson", lines: [{ text: "{...}" }] }. Optional: delayMs per line, interval (delay between lines, 300 ms by default), playback "auto" or "manual" (the user steps it in Hammock), end "close", "error" (connection drops) or "open" (never ends).';

const WRITE_ANNOTATIONS = { readOnlyHint: false, destructiveHint: false };

export function registerWriteTools(
  server: McpServer,
  bridge: ExtensionBridge,
): void {
  server.registerTool(
    "set_enabled",
    {
      title: "Toggle Hammock, a group or an endpoint",
      description: [
        "Enable or disable Hammock globally, one group, or one endpoint.",
        'target is { kind: "global" }, { kind: "group", groupId } or { kind: "endpoint", groupId, endpointId }.',
        "Returns the enabled state plus the updated group or endpoint summary.",
      ].join("\n"),
      inputSchema: agentMethods.set_enabled.params,
      outputSchema: agentMethods.set_enabled.result,
      annotations: WRITE_ANNOTATIONS,
    },
    async (args) => {
      try {
        return toolResult(await bridge.call("set_enabled", args));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "create_group",
    {
      title: "Create a Hammock group",
      description: [
        "Create a group of mocks scoped to sites. sites accepts URLs or hostnames, normalised to Chrome match patterns.",
        "When sites is omitted the group starts with http://localhost/* and a local environment.",
        "sitesNeedingPermission lists sites the browser still needs the user to grant; the agent cannot grant them. Ask the user to add those sites in Hammock's group settings.",
      ].join("\n"),
      inputSchema: agentMethods.create_group.params,
      outputSchema: agentMethods.create_group.result,
      annotations: WRITE_ANNOTATIONS,
    },
    async (args) => {
      try {
        return toolResult(await bridge.call("create_group", args));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "update_group",
    {
      title: "Update a Hammock group",
      description: [
        "Rename a group and add or remove its sites. addSites and removeSites accept URLs or hostnames, normalised to Chrome match patterns.",
        "sitesNeedingPermission reports sites the user must grant in Hammock's group settings; ask the user to add them.",
      ].join("\n"),
      inputSchema: agentMethods.update_group.params,
      outputSchema: agentMethods.update_group.result,
      annotations: WRITE_ANNOTATIONS,
    },
    async (args) => {
      try {
        return toolResult(await bridge.call("update_group", args));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "create_endpoint",
    {
      title: "Create a Hammock endpoint",
      description: [
        "Add an endpoint to a group. method is an HTTP method or ANY; url is matched by urlMatch (path, the default, or regex).",
        "response is optional and becomes the endpoint's active variant: mock (status, statusText, headers, body, delay), passthrough or failure.",
        NDJSON_HINT,
        "Returns the endpoint and variant ids plus the endpoint summary.",
      ].join("\n"),
      inputSchema: agentMethods.create_endpoint.params,
      outputSchema: agentMethods.create_endpoint.result,
      annotations: WRITE_ANNOTATIONS,
    },
    async (args) => {
      try {
        return toolResult(await bridge.call("create_endpoint", args));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "update_endpoint",
    {
      title: "Update a Hammock endpoint",
      description: [
        "Change an endpoint's name, method, url, urlMatch (path or regex), selection (active, sequence or random) or tags.",
        "The variants, their conditions and responses are unchanged; use update_variant for those.",
      ].join("\n"),
      inputSchema: agentMethods.update_endpoint.params,
      outputSchema: agentMethods.update_endpoint.result,
      annotations: WRITE_ANNOTATIONS,
    },
    async (args) => {
      try {
        return toolResult(await bridge.call("update_endpoint", args));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "move_endpoints",
    {
      title: "Move Hammock endpoints to another group",
      description: [
        "Move endpoints from one group to another in one action. Moved endpoints keep their ids, variants and hit counts, and are appended to the end of the target group.",
        "duplicates lists moved endpoints whose method, url and urlMatch already exist in the target: the existing target endpoint keeps matching first. missingVariables lists variables the target scopes do not define; tell the user about both.",
      ].join("\n"),
      inputSchema: agentMethods.move_endpoints.params,
      outputSchema: agentMethods.move_endpoints.result,
      annotations: WRITE_ANNOTATIONS,
    },
    async (args) => {
      try {
        return toolResult(await bridge.call("move_endpoints", args));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "create_variant",
    {
      title: "Create a Hammock variant",
      description: [
        'Add a variant to an endpoint. conditions is a { op: "and" | "or", items } tree of conditions, or null for a fallback variant; conditional variants are checked before selection.',
        "response defaults to a 200 JSON {} mock. Set activate to make the new variant the active one.",
        "Returns the variant id and the updated endpoint summary.",
      ].join("\n"),
      inputSchema: agentMethods.create_variant.params,
      outputSchema: agentMethods.create_variant.result,
      annotations: WRITE_ANNOTATIONS,
    },
    async (args) => {
      try {
        return toolResult(await bridge.call("create_variant", args));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "update_variant",
    {
      title: "Update a Hammock variant",
      description: [
        "Replace a variant's name, conditions tree and/or response. Omitted parts keep their current value; conditions: null makes it a fallback variant.",
        "A response is mock (status, statusText, headers, body, delay), passthrough or failure.",
        NDJSON_HINT,
      ].join("\n"),
      inputSchema: agentMethods.update_variant.params,
      outputSchema: agentMethods.update_variant.result,
      annotations: WRITE_ANNOTATIONS,
    },
    async (args) => {
      try {
        return toolResult(await bridge.call("update_variant", args));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "set_active_variant",
    {
      title: "Set the active Hammock variant",
      description:
        "Make a variant the active one for its endpoint. Conditional variants still win when their conditions match; this chooses the fallback for active selection.",
      inputSchema: agentMethods.set_active_variant.params,
      outputSchema: agentMethods.set_active_variant.result,
      annotations: WRITE_ANNOTATIONS,
    },
    async (args) => {
      try {
        return toolResult(await bridge.call("set_active_variant", args));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "create_environment",
    {
      title: "Create a Hammock environment",
      description: [
        "Add an environment to a group and make it active. baseUrl sets its baseUrl variable when provided.",
        "Returns the environment id and the updated group summary.",
      ].join("\n"),
      inputSchema: agentMethods.create_environment.params,
      outputSchema: agentMethods.create_environment.result,
      annotations: WRITE_ANNOTATIONS,
    },
    async (args) => {
      try {
        return toolResult(await bridge.call("create_environment", args));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "update_environment",
    {
      title: "Update a Hammock environment",
      description:
        "Rename an environment and/or change its baseUrl variable. Returns the updated group summary.",
      inputSchema: agentMethods.update_environment.params,
      outputSchema: agentMethods.update_environment.result,
      annotations: WRITE_ANNOTATIONS,
    },
    async (args) => {
      try {
        return toolResult(await bridge.call("update_environment", args));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "set_active_environment",
    {
      title: "Set the active Hammock environment",
      description:
        "Make an environment the active one for its group. Returns the updated group summary.",
      inputSchema: agentMethods.set_active_environment.params,
      outputSchema: agentMethods.set_active_environment.result,
      annotations: WRITE_ANNOTATIONS,
    },
    async (args) => {
      try {
        return toolResult(await bridge.call("set_active_environment", args));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "set_variable",
    {
      title: "Set a Hammock variable",
      description: [
        'Create or update a variable in one scope: { kind: "global" }, { kind: "group", groupId } or { kind: "environment", groupId, environmentId }.',
        "Keys are unique per scope. Returns the stored variable and, for group and environment scopes, the updated group summary.",
      ].join("\n"),
      inputSchema: agentMethods.set_variable.params,
      outputSchema: agentMethods.set_variable.result,
      annotations: WRITE_ANNOTATIONS,
    },
    async (args) => {
      try {
        return toolResult(await bridge.call("set_variable", args));
      } catch (error) {
        return toolError(error);
      }
    },
  );
}
