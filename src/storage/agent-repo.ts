import { browser } from "wxt/browser";

import {
  AgentSettingsSchema,
  AgentStatusSchema,
  DEFAULT_AGENT_SETTINGS,
  type AgentSettings,
  type AgentStatus,
} from "@/core/agent/settings";

export const AGENT_SETTINGS_KEY = "hammock:agent";
export const AGENT_STATUS_KEY = "hammock:agent:status";

/** Load agent settings; invalid or missing data yields the defaults. */
export async function loadAgentSettings(): Promise<AgentSettings> {
  const raw = (await browser.storage.local.get(AGENT_SETTINGS_KEY))[
    AGENT_SETTINGS_KEY
  ];
  const parsed = AgentSettingsSchema.safeParse(raw);
  return parsed.success ? parsed.data : { ...DEFAULT_AGENT_SETTINGS };
}

/** Merge `patch` into the stored settings, validate, and persist the result. */
export async function saveAgentSettings(
  patch: Partial<AgentSettings>,
): Promise<AgentSettings> {
  const settings = AgentSettingsSchema.parse({
    ...(await loadAgentSettings()),
    ...patch,
  });
  await browser.storage.local.set({ [AGENT_SETTINGS_KEY]: settings });
  return settings;
}

/** Notify on agent settings writes from any context. */
export function subscribeAgentSettings(
  cb: (settings: AgentSettings) => void,
): () => void {
  const listener: Parameters<
    typeof browser.storage.onChanged.addListener
  >[0] = (changes, areaName) => {
    if (areaName !== "local") return;
    const change = changes[AGENT_SETTINGS_KEY];
    if (!change) return;
    const parsed = AgentSettingsSchema.safeParse(change.newValue);
    cb(parsed.success ? parsed.data : { ...DEFAULT_AGENT_SETTINGS });
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

/** Persist the client state for the UI; session storage fits its lifetime. */
export async function writeAgentStatus(status: AgentStatus): Promise<void> {
  await browser.storage.session.set({
    [AGENT_STATUS_KEY]: AgentStatusSchema.parse(status),
  });
}

/** Load the last client state; missing or invalid data yields `null`. */
export async function loadAgentStatus(): Promise<AgentStatus | null> {
  const raw = (await browser.storage.session.get(AGENT_STATUS_KEY))[
    AGENT_STATUS_KEY
  ];
  const parsed = AgentStatusSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Notify on client state writes; `null` when the stored value is unreadable. */
export function subscribeAgentStatus(
  cb: (status: AgentStatus | null) => void,
): () => void {
  const listener: Parameters<
    typeof browser.storage.onChanged.addListener
  >[0] = (changes, areaName) => {
    if (areaName !== "session") return;
    const change = changes[AGENT_STATUS_KEY];
    if (!change) return;
    const parsed = AgentStatusSchema.safeParse(change.newValue);
    cb(parsed.success ? parsed.data : null);
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
