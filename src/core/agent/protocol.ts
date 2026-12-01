import { z } from "zod";

/** Version of the WebSocket protocol between hammock-mcp and the extension. */
export const AGENT_PROTOCOL_VERSION = 1;

/** Default port of the local hammock-mcp server. */
export const DEFAULT_AGENT_PORT = 17345;

/** WebSocket path the extension connects to. */
export const AGENT_WS_PATH = "/extension";

/** HTTP path the MCP endpoint is mounted on. */
export const MCP_HTTP_PATH = "/mcp";

export const AgentErrorCodeSchema = z.enum([
  "not_found",
  "invalid",
  "unknown_method",
  "internal",
  "not_connected",
  "timeout",
]);

export type AgentErrorCode = z.infer<typeof AgentErrorCodeSchema>;

const HelloMessageSchema = z.object({
  type: z.literal("hello"),
  protocolVersion: z.literal(AGENT_PROTOCOL_VERSION),
  extensionVersion: z.string(),
});

const PingMessageSchema = z.object({
  type: z.literal("ping"),
});

const ResponseOkMessageSchema = z.object({
  type: z.literal("response"),
  id: z.string(),
  ok: z.literal(true),
  result: z.unknown(),
});

const ResponseErrorMessageSchema = z.object({
  type: z.literal("response"),
  id: z.string(),
  ok: z.literal(false),
  error: z.object({
    code: AgentErrorCodeSchema,
    message: z.string(),
  }),
});

/** Messages the extension sends to hammock-mcp. */
export const ExtensionMessageSchema = z.union([
  HelloMessageSchema,
  PingMessageSchema,
  ResponseOkMessageSchema,
  ResponseErrorMessageSchema,
]);

export type ExtensionMessage = z.infer<typeof ExtensionMessageSchema>;

const PongMessageSchema = z.object({
  type: z.literal("pong"),
});

const RequestMessageSchema = z.object({
  type: z.literal("request"),
  id: z.string(),
  method: z.string(),
  params: z.unknown(),
});

/** Messages hammock-mcp sends to the extension. */
export const ServerMessageSchema = z.union([
  PongMessageSchema,
  RequestMessageSchema,
]);

export type ServerMessage = z.infer<typeof ServerMessageSchema>;
