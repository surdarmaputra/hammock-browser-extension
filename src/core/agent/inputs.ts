import { nanoid } from "nanoid";
import { z } from "zod";

import {
  BodySchema,
  ConditionSchema,
  DelaySchema,
  type Condition,
  type ConditionGroup,
  type VariantResponse,
} from "../model";

/** Header as an agent supplies it: no id. */
export const HeaderInputSchema = z.object({
  key: z.string(),
  value: z.string(),
  enabled: z.boolean().default(true),
});
export type HeaderInput = z.infer<typeof HeaderInputSchema>;

/** Condition without its id; case sensitivity defaults to false. */
export const ConditionInputSchema = ConditionSchema.omit({ id: true }).extend({
  caseSensitive: z.boolean().default(false),
});
export type ConditionInput = z.infer<typeof ConditionInputSchema>;

export const ConditionGroupInputSchema = z.object({
  op: z.enum(["and", "or"]),
  get items() {
    return z.array(z.union([ConditionInputSchema, ConditionGroupInputSchema]));
  },
});
export type ConditionGroupInput = z.infer<typeof ConditionGroupInputSchema>;

const DelayInputSchema = DelaySchema.default({ mode: "none" });

/** Response as an agent supplies it: no header ids, filled defaults. */
export const VariantResponseInputSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("mock"),
    status: z.number().default(200),
    statusText: z.string().default(""),
    headers: z.array(HeaderInputSchema).default([]),
    body: BodySchema.default({ type: "json", content: "{}" }),
    delay: DelayInputSchema,
  }),
  z.object({
    kind: z.literal("passthrough"),
    delay: DelayInputSchema,
  }),
  z.object({
    kind: z.literal("failure"),
    failure: z.enum(["network-error", "timeout", "abort"]),
    delay: DelayInputSchema,
  }),
]);
export type VariantResponseInput = z.infer<typeof VariantResponseInputSchema>;

/** Assign a fresh id to every condition in the group, including nested ones. */
export function toConditionGroup(input: ConditionGroupInput): ConditionGroup {
  return {
    id: nanoid(),
    op: input.op,
    items: input.items.map((item) =>
      "op" in item ? toConditionGroup(item) : toCondition(item),
    ),
  };
}

function toCondition(input: ConditionInput): Condition {
  return { ...input, id: nanoid() };
}

/** Assign fresh header ids and fill the stored response shape. */
export function toVariantResponse(
  input: VariantResponseInput,
): VariantResponse {
  switch (input.kind) {
    case "mock":
      return {
        kind: "mock",
        status: input.status,
        statusText: input.statusText,
        headers: input.headers.map((header) => ({
          ...header,
          id: nanoid(),
        })),
        body: structuredClone(input.body),
        delay: structuredClone(input.delay),
      };
    case "passthrough":
      return { kind: "passthrough", delay: structuredClone(input.delay) };
    case "failure":
      return {
        kind: "failure",
        failure: input.failure,
        delay: structuredClone(input.delay),
      };
  }
}
