import { useEffect, useState } from "react";

import {
  DEFAULT_AGENT_SETTINGS,
  type AgentSettings,
  type AgentStatus,
} from "@/core/agent/settings";
import {
  loadAgentSettings,
  loadAgentStatus,
  saveAgentSettings,
  subscribeAgentSettings,
  subscribeAgentStatus,
} from "@/storage/agent-repo";

/**
 * Agent access settings and connection state for the UI. Reads and writes go
 * through `agent-repo`; the background reacts to the writes itself.
 */
export function useAgentAccess(): {
  settings: AgentSettings;
  status: AgentStatus | null;
  save: (patch: Partial<AgentSettings>) => Promise<void>;
} {
  const [settings, setSettings] = useState(DEFAULT_AGENT_SETTINGS);
  const [status, setStatus] = useState<AgentStatus | null>(null);

  useEffect(() => {
    let active = true;

    void loadAgentSettings().then((loaded) => {
      if (active) setSettings(loaded);
    });
    void loadAgentStatus().then((loaded) => {
      if (active) setStatus(loaded);
    });

    const unsubscribeSettings = subscribeAgentSettings(setSettings);
    const unsubscribeStatus = subscribeAgentStatus(setStatus);

    return () => {
      active = false;
      unsubscribeSettings();
      unsubscribeStatus();
    };
  }, []);

  const save = async (patch: Partial<AgentSettings>) => {
    setSettings(await saveAgentSettings(patch));
  };

  return { settings, status, save };
}
