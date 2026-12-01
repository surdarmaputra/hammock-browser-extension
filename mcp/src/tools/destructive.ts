import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import { agentMethods, type AgentParams } from "@/core/agent/methods";
import type { VariableScope } from "@/core/ops/variables";
import { BridgeError, type ExtensionBridge } from "../bridge";
import { confirmationStore } from "../confirm";
import { toolError } from "./result";

type DestructiveMethod =
  | "delete_group"
  | "delete_endpoint"
  | "delete_variant"
  | "delete_environment"
  | "delete_variable";

type Preview =
  | { kind: "group"; id: string; name: string; endpointCount: number }
  | {
      kind: "endpoint";
      groupId: string;
      id: string;
      name: string;
      method: string;
      url: string;
      variantCount: number;
    }
  | {
      kind: "variant";
      groupId: string;
      endpointId: string;
      id: string;
      name: string;
    }
  | { kind: "environment"; groupId: string; id: string; name: string }
  | { kind: "variable"; scope: VariableScope; key: string };

const confirmationTokenField = z.string().optional();

/**
 * The two-step gate shared by every delete. The first call (or a call with a
 * stale token) changes nothing: it returns the preview the agent must show and
 * a fresh single-use token. Only a matching token reaches the extension.
 */
async function confirmOrDelete<M extends DestructiveMethod>(
  bridge: ExtensionBridge,
  method: M,
  args: AgentParams<M>,
  confirmationToken: string | undefined,
  preview: Preview,
): Promise<CallToolResult> {
  if (
    confirmationToken === undefined ||
    !confirmationStore.consume(method, args, confirmationToken)
  ) {
    const { token, expiresAt } = confirmationStore.issue(method, args);
    const rejected =
      confirmationToken === undefined
        ? ""
        : " The previous token was invalid or expired.";
    return {
      content: [
        {
          type: "text",
          text:
            `Nothing was deleted. Show the user: ${JSON.stringify(preview)}. ` +
            `Ask them to confirm. Only if they explicitly agree, call ${method} ` +
            "again with the same arguments and confirmationToken." +
            rejected,
        },
      ],
      structuredContent: {
        status: "confirmation_required",
        action: method,
        preview,
        confirmationToken: token,
        expiresAt,
      },
    };
  }

  await bridge.call(method, args);
  return {
    content: [{ type: "text", text: `Deleted: ${JSON.stringify(preview)}.` }],
    structuredContent: { status: "deleted", action: method, preview },
  };
}

async function groupPreview(
  bridge: ExtensionBridge,
  { groupId }: AgentParams<"delete_group">,
): Promise<Preview> {
  const { group } = await bridge.call("get_group", { groupId });
  return {
    kind: "group",
    id: group.id,
    name: group.name,
    endpointCount: group.endpointCount,
  };
}

async function endpointPreview(
  bridge: ExtensionBridge,
  { groupId, endpointId }: AgentParams<"delete_endpoint">,
): Promise<Preview> {
  const { endpoint } = await bridge.call("get_endpoint", {
    groupId,
    endpointId,
  });
  return {
    kind: "endpoint",
    groupId,
    id: endpoint.id,
    name: endpoint.name,
    method: endpoint.method,
    url: endpoint.url,
    variantCount: endpoint.variants.length,
  };
}

async function variantPreview(
  bridge: ExtensionBridge,
  { groupId, endpointId, variantId }: AgentParams<"delete_variant">,
): Promise<Preview> {
  const { endpoint } = await bridge.call("get_endpoint", {
    groupId,
    endpointId,
  });
  const variant = endpoint.variants.find(
    (candidate) => candidate.id === variantId,
  );
  if (variant === undefined) {
    throw new BridgeError("not_found", `variant ${variantId} not found`);
  }
  return {
    kind: "variant",
    groupId,
    endpointId,
    id: variant.id,
    name: variant.name,
  };
}

async function environmentPreview(
  bridge: ExtensionBridge,
  { groupId, environmentId }: AgentParams<"delete_environment">,
): Promise<Preview> {
  const { group } = await bridge.call("get_group", { groupId });
  const environment = group.environments.find(
    (candidate) => candidate.id === environmentId,
  );
  if (environment === undefined) {
    throw new BridgeError(
      "not_found",
      `environment ${environmentId} not found`,
    );
  }
  return {
    kind: "environment",
    groupId,
    id: environment.id,
    name: environment.name,
  };
}

async function variablePreview(
  bridge: ExtensionBridge,
  { scope, key }: AgentParams<"delete_variable">,
): Promise<Preview> {
  const variables =
    scope.kind === "global"
      ? (await bridge.call("status", {})).globalVariables
      : await groupVariables(bridge, scope);
  if (!variables.some((variable) => variable.key === key)) {
    throw new BridgeError("not_found", `variable ${key} not found`);
  }
  return { kind: "variable", scope, key };
}

async function groupVariables(
  bridge: ExtensionBridge,
  scope: Extract<VariableScope, { kind: "group" | "environment" }>,
) {
  const { group } = await bridge.call("get_group", {
    groupId: scope.groupId,
  });
  if (scope.kind === "group") return group.variables;

  const environment = group.environments.find(
    (candidate) => candidate.id === scope.environmentId,
  );
  if (environment === undefined) {
    throw new BridgeError(
      "not_found",
      `environment ${scope.environmentId} not found`,
    );
  }
  return environment.variables;
}

const annotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
} as const;

export function registerDestructiveTools(
  server: McpServer,
  bridge: ExtensionBridge,
): void {
  server.registerTool(
    "delete_group",
    {
      title: "Delete Hammock group",
      description:
        "Deletes one group with all its endpoints, variants, environments and variables. Requires the user's explicit confirmation.",
      inputSchema: agentMethods.delete_group.params.extend({
        confirmationToken: confirmationTokenField,
      }),
      annotations,
    },
    async (args) => {
      const { confirmationToken, ...params } = args;
      try {
        const preview = await groupPreview(bridge, params);
        return await confirmOrDelete(
          bridge,
          "delete_group",
          params,
          confirmationToken,
          preview,
        );
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "delete_endpoint",
    {
      title: "Delete Hammock endpoint",
      description:
        "Deletes one endpoint and all its variants. Requires the user's explicit confirmation.",
      inputSchema: agentMethods.delete_endpoint.params.extend({
        confirmationToken: confirmationTokenField,
      }),
      annotations,
    },
    async (args) => {
      const { confirmationToken, ...params } = args;
      try {
        const preview = await endpointPreview(bridge, params);
        return await confirmOrDelete(
          bridge,
          "delete_endpoint",
          params,
          confirmationToken,
          preview,
        );
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "delete_variant",
    {
      title: "Delete Hammock variant",
      description:
        "Deletes one variant from an endpoint. Requires the user's explicit confirmation.",
      inputSchema: agentMethods.delete_variant.params.extend({
        confirmationToken: confirmationTokenField,
      }),
      annotations,
    },
    async (args) => {
      const { confirmationToken, ...params } = args;
      try {
        const preview = await variantPreview(bridge, params);
        return await confirmOrDelete(
          bridge,
          "delete_variant",
          params,
          confirmationToken,
          preview,
        );
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "delete_environment",
    {
      title: "Delete Hammock environment",
      description:
        "Deletes one environment and its variables. Requires the user's explicit confirmation.",
      inputSchema: agentMethods.delete_environment.params.extend({
        confirmationToken: confirmationTokenField,
      }),
      annotations,
    },
    async (args) => {
      const { confirmationToken, ...params } = args;
      try {
        const preview = await environmentPreview(bridge, params);
        return await confirmOrDelete(
          bridge,
          "delete_environment",
          params,
          confirmationToken,
          preview,
        );
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "delete_variable",
    {
      title: "Delete Hammock variable",
      description:
        "Deletes one variable from the global, group or environment scope. Requires the user's explicit confirmation.",
      inputSchema: agentMethods.delete_variable.params.extend({
        confirmationToken: confirmationTokenField,
      }),
      annotations,
    },
    async (args) => {
      const { confirmationToken, ...params } = args;
      try {
        const preview = await variablePreview(bridge, params);
        return await confirmOrDelete(
          bridge,
          "delete_variable",
          params,
          confirmationToken,
          preview,
        );
      } catch (error) {
        return toolError(error);
      }
    },
  );
}
