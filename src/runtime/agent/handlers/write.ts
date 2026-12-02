import { browser } from "wxt/browser";

import { toConditionGroup, toVariantResponse } from "@/core/agent/inputs";
import { toEndpointSummary, toGroupSummary } from "@/core/agent/views";
import { createEndpoint, createVariant } from "@/core/defaults";
import { toMatchPattern } from "@/core/match/site-pattern";
import {
  addEndpoint as addEndpointOp,
  moveEndpoints as moveEndpointsOp,
  updateEndpoint as updateEndpointOp,
  type EndpointPatch,
} from "@/core/ops/endpoints";
import { checkMove } from "@/core/ops/move-check";
import {
  addEnvironment,
  renameEnvironment,
  setActiveEnvironment,
  setEnvironmentBaseUrl,
} from "@/core/ops/environments";
import { OpError } from "@/core/ops/errors";
import {
  addSite,
  createGroup as createGroupOp,
  removeSite,
  renameGroup,
  setGroupEnabled,
} from "@/core/ops/groups";
import { findEndpoint, findEnvironment, findGroup } from "@/core/ops/locate";
import { setGlobalEnabled } from "@/core/ops/settings";
import {
  addVariant,
  patchVariant,
  setActiveVariant,
} from "@/core/ops/variants";
import { upsertVariable, type VariableScope } from "@/core/ops/variables";
import type { HammockState, Variable } from "@/core/model";
import { loadState, updateState } from "@/storage/state-repo";
import type { AgentHandlerMap } from "../types";

/** Sites that still need a user grant; the agent cannot request one itself. */
async function sitesNeedingPermission(sites: string[]): Promise<string[]> {
  const missing = await Promise.all(
    sites.map(async (site) => {
      try {
        return (await browser.permissions.contains({ origins: [site] }))
          ? null
          : site;
      } catch {
        return site;
      }
    }),
  );
  return missing.filter((site): site is string => site !== null);
}

function normalizeSites(inputs: string[]): string[] {
  return [
    ...new Set(
      inputs.map((input) => {
        const pattern = toMatchPattern(input);
        if (pattern === null) {
          throw new OpError("invalid", `invalid site: "${input}"`);
        }
        return pattern;
      }),
    ),
  ];
}

function variablesInScope(
  state: HammockState,
  scope: VariableScope,
): Variable[] {
  switch (scope.kind) {
    case "global":
      return state.globalVariables;
    case "group":
      return findGroup(state, scope.groupId).variables;
    case "environment":
      return findEnvironment(state, scope.groupId, scope.environmentId)
        .environment.variables;
  }
}

/** Write methods, executed against the extension's stored state. */
export const writeHandlers: AgentHandlerMap = {
  set_enabled: async ({ target, enabled }) => {
    switch (target.kind) {
      case "global": {
        await updateState((draft) => setGlobalEnabled(draft, enabled));
        return { enabled };
      }
      case "group": {
        const state = await updateState((draft) =>
          setGroupEnabled(draft, target.groupId, enabled),
        );
        return {
          enabled,
          group: toGroupSummary(findGroup(state, target.groupId)),
        };
      }
      case "endpoint": {
        const state = await updateState((draft) =>
          updateEndpointOp(draft, target.groupId, target.endpointId, {
            enabled,
          }),
        );
        return {
          enabled,
          endpoint: toEndpointSummary(
            findEndpoint(state, target.groupId, target.endpointId).endpoint,
          ),
        };
      }
    }
  },

  create_group: async ({ name, sites }) => {
    const patterns = sites === undefined ? undefined : normalizeSites(sites);
    let groupId = "";
    const state = await updateState((draft) => {
      const group = createGroupOp(draft, name);
      groupId = group.id;
      if (patterns !== undefined) group.sites = patterns;
    });
    const group = findGroup(state, groupId);
    return {
      groupId,
      sitesNeedingPermission: await sitesNeedingPermission(group.sites),
      group: toGroupSummary(group),
    };
  },

  update_group: async ({ groupId, name, addSites, removeSites }) => {
    const sitesToAdd = addSites === undefined ? [] : normalizeSites(addSites);
    const sitesToRemove =
      removeSites === undefined ? [] : normalizeSites(removeSites);
    const state = await updateState((draft) => {
      if (name !== undefined) renameGroup(draft, groupId, name);
      for (const site of sitesToAdd) addSite(draft, groupId, site);
      for (const site of sitesToRemove) removeSite(draft, groupId, site);
    });
    const group = findGroup(state, groupId);
    return {
      sitesNeedingPermission: await sitesNeedingPermission(group.sites),
      group: toGroupSummary(group),
    };
  },

  create_endpoint: async ({
    groupId,
    name,
    method,
    url,
    urlMatch,
    response,
  }) => {
    const variant = createVariant("Default");
    if (response !== undefined) {
      variant.response = toVariantResponse(response);
    }
    const endpoint = createEndpoint({
      name: name?.trim() ?? "",
      method,
      url,
      urlMatch: urlMatch ?? "path",
      variants: [variant],
      activeVariantId: variant.id,
    });
    const state = await updateState((draft) => {
      addEndpointOp(draft, groupId, endpoint);
    });
    return {
      endpointId: endpoint.id,
      variantId: variant.id,
      endpoint: toEndpointSummary(
        findEndpoint(state, groupId, endpoint.id).endpoint,
      ),
    };
  },

  update_endpoint: async ({
    groupId,
    endpointId,
    name,
    method,
    url,
    urlMatch,
    selection,
    tags,
  }) => {
    const patch: EndpointPatch = {};
    if (name !== undefined) patch.name = name;
    if (method !== undefined) patch.method = method;
    if (url !== undefined) patch.url = url;
    if (urlMatch !== undefined) patch.urlMatch = urlMatch;
    if (selection !== undefined) patch.selection = selection;
    if (tags !== undefined) patch.tags = [...tags];
    const state = await updateState((draft) =>
      updateEndpointOp(draft, groupId, endpointId, patch),
    );
    return {
      endpoint: toEndpointSummary(
        findEndpoint(state, groupId, endpointId).endpoint,
      ),
    };
  },

  move_endpoints: async ({ sourceGroupId, endpointIds, targetGroupId }) => {
    const before = await loadState();
    const check = checkMove(before, sourceGroupId, endpointIds, targetGroupId);
    const state = await updateState((draft) =>
      moveEndpointsOp(draft, sourceGroupId, endpointIds, targetGroupId),
    );
    return {
      moved: endpointIds.map((endpointId) =>
        toEndpointSummary(
          findEndpoint(state, targetGroupId, endpointId).endpoint,
        ),
      ),
      duplicates: check.duplicates,
      missingVariables: check.missingVariables,
    };
  },

  create_variant: async ({
    groupId,
    endpointId,
    name,
    conditions,
    response,
    activate,
  }) => {
    let variantId = "";
    const state = await updateState((draft) => {
      const variant = addVariant(draft, groupId, endpointId, name);
      variantId = variant.id;
      patchVariant(draft, groupId, endpointId, variant.id, {
        conditions:
          conditions === undefined
            ? undefined
            : conditions === null
              ? null
              : toConditionGroup(conditions),
        response:
          response === undefined ? undefined : toVariantResponse(response),
      });
      if (activate === true) {
        setActiveVariant(draft, groupId, endpointId, variant.id);
      }
    });
    return {
      variantId,
      endpoint: toEndpointSummary(
        findEndpoint(state, groupId, endpointId).endpoint,
      ),
    };
  },

  update_variant: async ({
    groupId,
    endpointId,
    variantId,
    name,
    conditions,
    response,
  }) => {
    const state = await updateState((draft) => {
      patchVariant(draft, groupId, endpointId, variantId, {
        name,
        conditions:
          conditions === undefined
            ? undefined
            : conditions === null
              ? null
              : toConditionGroup(conditions),
        response:
          response === undefined ? undefined : toVariantResponse(response),
      });
    });
    return {
      variantId,
      endpoint: toEndpointSummary(
        findEndpoint(state, groupId, endpointId).endpoint,
      ),
    };
  },

  set_active_variant: async ({ groupId, endpointId, variantId }) => {
    const state = await updateState((draft) =>
      setActiveVariant(draft, groupId, endpointId, variantId),
    );
    return {
      endpoint: toEndpointSummary(
        findEndpoint(state, groupId, endpointId).endpoint,
      ),
    };
  },

  create_environment: async ({ groupId, name, baseUrl }) => {
    let environmentId = "";
    const state = await updateState((draft) => {
      environmentId = addEnvironment(draft, groupId, name, baseUrl ?? "").id;
    });
    return {
      environmentId,
      group: toGroupSummary(findGroup(state, groupId)),
    };
  },

  update_environment: async ({ groupId, environmentId, name, baseUrl }) => {
    const state = await updateState((draft) => {
      if (name !== undefined) {
        renameEnvironment(draft, groupId, environmentId, name);
      }
      if (baseUrl !== undefined) {
        setEnvironmentBaseUrl(draft, groupId, environmentId, baseUrl);
      }
    });
    return {
      environmentId,
      group: toGroupSummary(findGroup(state, groupId)),
    };
  },

  set_active_environment: async ({ groupId, environmentId }) => {
    const state = await updateState((draft) =>
      setActiveEnvironment(draft, groupId, environmentId),
    );
    return { group: toGroupSummary(findGroup(state, groupId)) };
  },

  set_variable: async ({ scope, key, value, enabled }) => {
    const state = await updateState((draft) => {
      upsertVariable(draft, scope, { key, value, enabled });
    });
    const variable = variablesInScope(state, scope).find(
      (candidate) => candidate.key === key,
    );
    if (!variable) {
      throw new OpError("not_found", `variable ${key} not found`);
    }
    if (scope.kind === "global") return { variable };
    return {
      variable,
      group: toGroupSummary(findGroup(state, scope.groupId)),
    };
  },
};
