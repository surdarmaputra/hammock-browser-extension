import { z } from "zod";

export const HTTP_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;

/** HTTP methods an endpoint can mock; `ANY` matches every method. */
export const EndpointMethodSchema = z.enum([...HTTP_METHODS, "ANY"]);
export type HttpMethod = (typeof HTTP_METHODS)[number];
export type EndpointMethod = z.infer<typeof EndpointMethodSchema>;

export const VariableSchema = z.object({
  id: z.string(),
  key: z.string(),
  value: z.string(),
  enabled: z.boolean(),
});
export type Variable = z.infer<typeof VariableSchema>;

/**
 * Variables in one scope (global, group or environment). Keys must be unique
 * within that scope; the same key may appear in different scopes.
 */
export const VariablesSchema = z
  .array(VariableSchema)
  .superRefine((variables, ctx) => {
    const seen = new Set<string>();
    variables.forEach((variable, index) => {
      if (seen.has(variable.key)) {
        ctx.addIssue({
          code: "custom",
          message: `duplicate variable key "${variable.key}" in scope`,
          path: [index, "key"],
        });
      }
      seen.add(variable.key);
    });
  });

export const HeaderSchema = z.object({
  id: z.string(),
  key: z.string(),
  value: z.string(),
  enabled: z.boolean(),
});
export type Header = z.infer<typeof HeaderSchema>;

export const DelaySchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("none") }),
  z.object({ mode: z.literal("fixed"), ms: z.number() }),
  z.object({ mode: z.literal("range"), minMs: z.number(), maxMs: z.number() }),
]);
export type Delay = z.infer<typeof DelaySchema>;

export const BodySchema = z.discriminatedUnion("type", [
  z.object({
    type: z.enum(["json", "text", "html", "xml"]),
    content: z.string(),
  }),
  z.object({
    type: z.literal("binary"),
    base64: z.string(),
    mimeType: z.string(),
    fileName: z.string(),
  }),
  z.object({
    type: z.literal("ndjson"),
    lines: z.array(
      z.object({
        text: z.string(),
        /** Wait before this line; `null` uses `interval`. */
        delayMs: z.number().nullable().default(null),
      }),
    ),
    interval: DelaySchema.default({ mode: "fixed", ms: 300 }),
    /** `manual` holds every line until the user sends it. */
    playback: z.enum(["auto", "manual"]).default("auto"),
    end: z.enum(["close", "error", "open"]).default("close"),
  }),
  z.object({ type: z.literal("empty") }),
]);
export type Body = z.infer<typeof BodySchema>;

export const ConditionSchema = z.object({
  id: z.string(),
  source: z.enum([
    "method",
    "path-param",
    "query",
    "header",
    "cookie",
    "body-json",
    "body-form",
    "body-text",
    "hit-count",
  ]),
  key: z.string(),
  operator: z.enum([
    "equals",
    "not-equals",
    "contains",
    "not-contains",
    "starts-with",
    "ends-with",
    "regex",
    "exists",
    "not-exists",
    "gt",
    "gte",
    "lt",
    "lte",
    "in",
    "json-schema",
  ]),
  value: z.string(),
  caseSensitive: z.boolean(),
});
export type Condition = z.infer<typeof ConditionSchema>;

export const ConditionGroupSchema = z.object({
  id: z.string(),
  op: z.enum(["and", "or"]),
  get items() {
    return z.array(z.union([ConditionSchema, ConditionGroupSchema]));
  },
});
export type ConditionGroup = z.infer<typeof ConditionGroupSchema>;

export const VariantResponseSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("mock"),
    status: z.number(),
    statusText: z.string(),
    headers: z.array(HeaderSchema),
    body: BodySchema,
    delay: DelaySchema,
  }),
  z.object({
    kind: z.literal("passthrough"),
    delay: DelaySchema,
  }),
  z.object({
    kind: z.literal("failure"),
    failure: z.enum(["network-error", "timeout", "abort"]),
    delay: DelaySchema,
  }),
]);
export type VariantResponse = z.infer<typeof VariantResponseSchema>;

export const VariantSchema = z.object({
  id: z.string(),
  name: z.string(),
  conditions: ConditionGroupSchema.nullable(),
  response: VariantResponseSchema,
});
export type Variant = z.infer<typeof VariantSchema>;

/** Endpoint variants: at least one; `activeVariantId` picks the active one. */
export const VariantsSchema = z.array(VariantSchema).min(1);

export const EndpointSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    enabled: z.boolean(),
    method: EndpointMethodSchema,
    url: z.string(),
    urlMatch: z.enum(["path", "regex"]),
    tags: z.array(z.string()),
    selection: z.enum(["active", "sequence", "random"]),
    activeVariantId: z.string(),
    variants: VariantsSchema,
  })
  .superRefine((endpoint, ctx) => {
    if (
      !endpoint.variants.some(
        (variant) => variant.id === endpoint.activeVariantId,
      )
    ) {
      ctx.addIssue({
        code: "custom",
        message: "activeVariantId must reference a variant of this endpoint",
        path: ["activeVariantId"],
      });
    }
  });
export type Endpoint = z.infer<typeof EndpointSchema>;

export const EnvironmentSchema = z.object({
  id: z.string(),
  name: z.string(),
  variables: VariablesSchema,
});
export type Environment = z.infer<typeof EnvironmentSchema>;

export const GroupSchema = z.object({
  id: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  sites: z.array(z.string()),
  variables: VariablesSchema,
  environments: z.array(EnvironmentSchema),
  activeEnvironmentId: z.string().nullable(),
  endpoints: z.array(EndpointSchema),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type Group = z.infer<typeof GroupSchema>;

export const SettingsSchema = z.object({
  enabled: z.boolean(),
  logLevel: z.enum(["off", "hits", "verbose"]),
});
export type Settings = z.infer<typeof SettingsSchema>;

export const HammockStateSchema = z.object({
  schemaVersion: z.literal(1),
  settings: SettingsSchema,
  globalVariables: VariablesSchema,
  groups: z.array(GroupSchema),
});
export type HammockState = z.infer<typeof HammockStateSchema>;
