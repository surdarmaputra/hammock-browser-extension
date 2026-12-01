import { z } from "zod";

import { EndpointSchema, SettingsSchema, VariableSchema } from "../model";
import { VariableScopeSchema } from "../ops/variables";
import {
  FindEndpointsFilterSchema,
  FoundEndpointSummarySchema,
  GroupDetailSchema,
  GroupSummarySchema,
} from "./views";

export const StatusResultSchema = z.object({
  extensionVersion: z.string(),
  enabled: z.boolean(),
  groupCount: z.number(),
  endpointCount: z.number(),
  globalVariables: z.array(VariableSchema),
  logLevel: SettingsSchema.shape.logLevel,
});

export type StatusResult = z.infer<typeof StatusResultSchema>;

/**
 * Every delete resolves to the same acknowledgement. Confirmation is an MCP
 * server concern: by the time a method runs, the delete is already approved.
 */
export const DeleteResultSchema = z.object({ deleted: z.literal(true) });

export type DeleteResult = z.infer<typeof DeleteResultSchema>;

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
  list_groups: {
    params: z.object({}),
    result: z.object({ groups: z.array(GroupSummarySchema) }),
  },
  get_group: {
    params: z.object({ groupId: z.string() }),
    result: z.object({ group: GroupDetailSchema }),
  },
  get_endpoint: {
    params: z.object({ groupId: z.string(), endpointId: z.string() }),
    result: z.object({ endpoint: EndpointSchema }),
  },
  find_endpoints: {
    params: FindEndpointsFilterSchema,
    result: z.object({ endpoints: z.array(FoundEndpointSummarySchema) }),
  },
  delete_group: {
    params: z.object({ groupId: z.string() }),
    result: DeleteResultSchema,
  },
  delete_endpoint: {
    params: z.object({ groupId: z.string(), endpointId: z.string() }),
    result: DeleteResultSchema,
  },
  delete_variant: {
    params: z.object({
      groupId: z.string(),
      endpointId: z.string(),
      variantId: z.string(),
    }),
    result: DeleteResultSchema,
  },
  delete_environment: {
    params: z.object({ groupId: z.string(), environmentId: z.string() }),
    result: DeleteResultSchema,
  },
  delete_variable: {
    params: z.object({ scope: VariableScopeSchema, key: z.string() }),
    result: DeleteResultSchema,
  },
} as const;

export type AgentMethod = keyof typeof agentMethods;

export type AgentParams<M extends AgentMethod> = z.infer<
  (typeof agentMethods)[M]["params"]
>;

export type AgentResult<M extends AgentMethod> = z.infer<
  (typeof agentMethods)[M]["result"]
>;
