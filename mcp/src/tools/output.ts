import { z } from "zod";

import { StatusResultSchema } from "@/core/agent/methods";
import { VariableScopeSchema } from "@/core/ops/variables";

/** `get_status` answer: connected with the extension state, or disconnected. */
export const StatusToolResultSchema = z.object({
  connected: z.boolean(),
  port: z.number(),
  hint: z.string().optional(),
  extension: StatusResultSchema.optional(),
});
export type StatusToolResult = z.infer<typeof StatusToolResultSchema>;

/** What a delete would remove, shown to the user before they confirm. */
export const PreviewSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("group"),
    id: z.string(),
    name: z.string(),
    endpointCount: z.number(),
  }),
  z.object({
    kind: z.literal("endpoint"),
    groupId: z.string(),
    id: z.string(),
    name: z.string(),
    method: z.string(),
    url: z.string(),
    variantCount: z.number(),
  }),
  z.object({
    kind: z.literal("variant"),
    groupId: z.string(),
    endpointId: z.string(),
    id: z.string(),
    name: z.string(),
  }),
  z.object({
    kind: z.literal("environment"),
    groupId: z.string(),
    id: z.string(),
    name: z.string(),
  }),
  z.object({
    kind: z.literal("variable"),
    scope: VariableScopeSchema,
    key: z.string(),
  }),
]);
export type Preview = z.infer<typeof PreviewSchema>;

/** Both outcomes of a delete tool: the gated preview or the completed delete. */
export const DestructiveToolResultSchema = z.object({
  status: z.enum(["confirmation_required", "deleted"]),
  action: z.enum([
    "delete_group",
    "delete_endpoint",
    "delete_variant",
    "delete_environment",
    "delete_variable",
  ]),
  preview: PreviewSchema,
  confirmationToken: z.string().optional(),
  expiresAt: z.string().optional(),
});
export type DestructiveToolResult = z.infer<typeof DestructiveToolResultSchema>;
