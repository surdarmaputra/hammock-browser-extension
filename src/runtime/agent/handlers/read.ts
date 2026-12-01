import { browser } from "wxt/browser";

import { findEndpoint, findGroup } from "@/core/ops/locate";
import {
  findEndpoints,
  toGroupDetail,
  toGroupSummary,
} from "@/core/agent/views";
import { loadState } from "@/storage/state-repo";
import type { AgentHandlerMap } from "../types";

/** Read-only methods, answered from the extension's own state. */
export const readHandlers: AgentHandlerMap = {
  status: async () => {
    const state = await loadState();
    return {
      extensionVersion: browser.runtime.getManifest().version,
      enabled: state.settings.enabled,
      groupCount: state.groups.length,
      endpointCount: state.groups.reduce(
        (count, group) => count + group.endpoints.length,
        0,
      ),
      globalVariables: state.globalVariables,
      logLevel: state.settings.logLevel,
    };
  },

  list_groups: async () => {
    const state = await loadState();
    return { groups: state.groups.map(toGroupSummary) };
  },

  get_group: async ({ groupId }) => {
    const state = await loadState();
    return { group: toGroupDetail(findGroup(state, groupId)) };
  },

  get_endpoint: async ({ groupId, endpointId }) => {
    const state = await loadState();
    return { endpoint: findEndpoint(state, groupId, endpointId).endpoint };
  },

  find_endpoints: async (filter) => {
    const state = await loadState();
    return { endpoints: findEndpoints(state, filter) };
  },
};
