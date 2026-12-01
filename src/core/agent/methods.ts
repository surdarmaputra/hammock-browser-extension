import { z } from "zod";

export const StatusResultSchema = z.object({
  extensionVersion: z.string(),
  enabled: z.boolean(),
  groupCount: z.number(),
  endpointCount: z.number(),
});

export type StatusResult = z.infer<typeof StatusResultSchema>;

/**
 * Every method the agent bridge can call. The server, the extension dispatcher
 * and the MCP tools all derive their request and response types from here, so
 * adding a method in one place keeps the others honest.
 */
export const agentMethods = {
  status: {
    params: z.object({}),
    result: StatusResultSchema,
  },
} as const;

export type AgentMethod = keyof typeof agentMethods;

export type AgentParams<M extends AgentMethod> = z.infer<
  (typeof agentMethods)[M]["params"]
>;

export type AgentResult<M extends AgentMethod> = z.infer<
  (typeof agentMethods)[M]["result"]
>;
