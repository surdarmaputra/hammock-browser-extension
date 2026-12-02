import { z } from "zod";

import {
  EndpointMethodSchema,
  EndpointSchema,
  SettingsSchema,
  VariableSchema,
} from "../model";
import { VariableScopeSchema } from "../ops/variables";
import {
  ConditionGroupInputSchema,
  VariantResponseInputSchema,
} from "./inputs";
import {
  EndpointSummarySchema,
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

const UrlMatchSchema = z.enum(["path", "regex"]);
const SelectionSchema = z.enum(["active", "sequence", "random"]);

export const SetEnabledTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("global") }),
  z.object({ kind: z.literal("group"), groupId: z.string() }),
  z.object({
    kind: z.literal("endpoint"),
    groupId: z.string(),
    endpointId: z.string(),
  }),
]);
export type SetEnabledTarget = z.infer<typeof SetEnabledTargetSchema>;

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
  set_enabled: {
    params: z.object({
      target: SetEnabledTargetSchema,
      enabled: z.boolean(),
    }),
    result: z.object({
      enabled: z.boolean(),
      group: GroupSummarySchema.optional(),
      endpoint: EndpointSummarySchema.optional(),
    }),
  },
  create_group: {
    params: z.object({
      name: z.string(),
      sites: z.array(z.string()).optional(),
    }),
    result: z.object({
      groupId: z.string(),
      sitesNeedingPermission: z.array(z.string()),
      group: GroupSummarySchema,
    }),
  },
  update_group: {
    params: z.object({
      groupId: z.string(),
      name: z.string().optional(),
      addSites: z.array(z.string()).optional(),
      removeSites: z.array(z.string()).optional(),
    }),
    result: z.object({
      sitesNeedingPermission: z.array(z.string()),
      group: GroupSummarySchema,
    }),
  },
  create_endpoint: {
    params: z.object({
      groupId: z.string(),
      name: z.string().optional(),
      method: EndpointMethodSchema,
      url: z.string(),
      urlMatch: UrlMatchSchema.optional(),
      response: VariantResponseInputSchema.optional(),
    }),
    result: z.object({
      endpointId: z.string(),
      variantId: z.string(),
      endpoint: EndpointSummarySchema,
    }),
  },
  update_endpoint: {
    params: z.object({
      groupId: z.string(),
      endpointId: z.string(),
      name: z.string().optional(),
      method: EndpointMethodSchema.optional(),
      url: z.string().optional(),
      urlMatch: UrlMatchSchema.optional(),
      selection: SelectionSchema.optional(),
      tags: z.array(z.string()).optional(),
    }),
    result: z.object({ endpoint: EndpointSummarySchema }),
  },
  move_endpoints: {
    params: z.object({
      sourceGroupId: z.string(),
      endpointIds: z.array(z.string()).min(1),
      targetGroupId: z.string(),
    }),
    result: z.object({
      moved: z.array(EndpointSummarySchema),
      duplicates: z.array(
        z.object({ method: EndpointMethodSchema, url: z.string() }),
      ),
      missingVariables: z.array(z.string()),
    }),
  },
  create_variant: {
    params: z.object({
      groupId: z.string(),
      endpointId: z.string(),
      name: z.string(),
      conditions: ConditionGroupInputSchema.nullable().optional(),
      response: VariantResponseInputSchema.optional(),
      activate: z.boolean().optional(),
    }),
    result: z.object({
      variantId: z.string(),
      endpoint: EndpointSummarySchema,
    }),
  },
  update_variant: {
    params: z.object({
      groupId: z.string(),
      endpointId: z.string(),
      variantId: z.string(),
      name: z.string().optional(),
      conditions: ConditionGroupInputSchema.nullable().optional(),
      response: VariantResponseInputSchema.optional(),
    }),
    result: z.object({
      variantId: z.string(),
      endpoint: EndpointSummarySchema,
    }),
  },
  set_active_variant: {
    params: z.object({
      groupId: z.string(),
      endpointId: z.string(),
      variantId: z.string(),
    }),
    result: z.object({ endpoint: EndpointSummarySchema }),
  },
  create_environment: {
    params: z.object({
      groupId: z.string(),
      name: z.string(),
      baseUrl: z.string().optional(),
    }),
    result: z.object({
      environmentId: z.string(),
      group: GroupSummarySchema,
    }),
  },
  update_environment: {
    params: z.object({
      groupId: z.string(),
      environmentId: z.string(),
      name: z.string().optional(),
      baseUrl: z.string().optional(),
    }),
    result: z.object({
      environmentId: z.string(),
      group: GroupSummarySchema,
    }),
  },
  set_active_environment: {
    params: z.object({ groupId: z.string(), environmentId: z.string() }),
    result: z.object({ group: GroupSummarySchema }),
  },
  set_variable: {
    params: z.object({
      scope: VariableScopeSchema,
      key: z.string(),
      value: z.string(),
      enabled: z.boolean().optional(),
    }),
    result: z.object({
      variable: VariableSchema,
      group: GroupSummarySchema.optional(),
    }),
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
