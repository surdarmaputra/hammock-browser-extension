import type { CallToolResult } from "@modelcontextprotocol/server";

/** Success result: the JSON text is for humans, `structuredContent` for clients. */
export function toolResult<T extends Record<string, unknown>>(
  data: T,
): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

/** Tool-level failure; the message is forwarded to the agent unchanged. */
export function toolError(error: unknown): CallToolResult {
  const message = error instanceof Error ? error.message : String(error);
  return {
    isError: true,
    content: [{ type: "text", text: message }],
  };
}
