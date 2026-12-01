import { z } from "zod";

import { DEFAULT_AGENT_PORT } from "./protocol";

/** User-facing agent access settings, stored by the extension UI. */
export const AgentSettingsSchema = z.object({
  enabled: z.boolean(),
  port: z.number().int().min(1024).max(65535),
});

export type AgentSettings = z.infer<typeof AgentSettingsSchema>;

/** Agent access is off until the user turns it on (SPEC §12.1). */
export const DEFAULT_AGENT_SETTINGS: AgentSettings = {
  enabled: false,
  port: DEFAULT_AGENT_PORT,
};

/** Runtime state of the extension's WebSocket client, for the UI. */
export const AgentStatusSchema = z.object({
  state: z.enum(["off", "connecting", "connected"]),
  port: z.number(),
  updatedAt: z.number(),
  error: z.string().optional(),
});

export type AgentStatus = z.infer<typeof AgentStatusSchema>;
