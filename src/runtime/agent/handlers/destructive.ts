import { deleteEndpoint } from "@/core/ops/endpoints";
import { deleteEnvironment } from "@/core/ops/environments";
import { deleteGroup } from "@/core/ops/groups";
import { deleteVariable } from "@/core/ops/variables";
import { deleteVariant } from "@/core/ops/variants";
import { updateState } from "@/storage/state-repo";
import type { AgentHandlerMap } from "../types";

/**
 * Delete methods. They run immediately: the MCP server enforces the two-step
 * confirmation before it calls them, so the extension never holds a token.
 *
 * Hit totals of deleted endpoints are pruned by the background's
 * `applyState` → `pruneHitTotals`, not here.
 */
export const destructiveHandlers: AgentHandlerMap = {
  delete_group: async ({ groupId }) => {
    await updateState((draft) => deleteGroup(draft, groupId));
    return { deleted: true };
  },

  delete_endpoint: async ({ groupId, endpointId }) => {
    await updateState((draft) => deleteEndpoint(draft, groupId, endpointId));
    return { deleted: true };
  },

  delete_variant: async ({ groupId, endpointId, variantId }) => {
    await updateState((draft) =>
      deleteVariant(draft, groupId, endpointId, variantId),
    );
    return { deleted: true };
  },

  delete_environment: async ({ groupId, environmentId }) => {
    await updateState((draft) =>
      deleteEnvironment(draft, groupId, environmentId),
    );
    return { deleted: true };
  },

  delete_variable: async ({ scope, key }) => {
    await updateState((draft) => deleteVariable(draft, scope, key));
    return { deleted: true };
  },
};
