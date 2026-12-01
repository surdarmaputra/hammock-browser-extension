import { browser } from "wxt/browser";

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
    };
  },
};
