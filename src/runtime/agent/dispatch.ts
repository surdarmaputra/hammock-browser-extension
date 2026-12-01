import { ZodError } from "zod";

import { agentMethods, type AgentMethod } from "@/core/agent/methods";
import type { AgentErrorCode } from "@/core/agent/protocol";
import { OpError } from "@/core/ops/errors";
import { destructiveHandlers } from "./handlers/destructive";
import { readHandlers } from "./handlers/read";
import { writeHandlers } from "./handlers/write";
import type { AgentHandlerMap } from "./types";

/** Outcome of one agent request, before the client stamps its request id. */
export type ExtensionResponse =
  | { ok: true; result: unknown }
  | { ok: false; error: { code: AgentErrorCode; message: string } };

const handlers: AgentHandlerMap = {
  ...readHandlers,
  ...writeHandlers,
  ...destructiveHandlers,
};

function failure(code: AgentErrorCode, message: string): ExtensionResponse {
  return { ok: false, error: { code, message } };
}

function isAgentMethod(method: string): method is AgentMethod {
  return Object.hasOwn(agentMethods, method);
}

/**
 * Validate and run one agent method call. Never throws: protocol mistakes,
 * invalid params and handler failures all become error responses so the
 * WebSocket client can always answer the server.
 */
export async function dispatchAgentRequest(
  method: string,
  params: unknown,
): Promise<ExtensionResponse> {
  if (!isAgentMethod(method)) {
    return failure("unknown_method", `Unknown method: ${method}`);
  }

  const parsed = agentMethods[method].params.safeParse(params);
  if (!parsed.success) {
    return failure("invalid", parsed.error.message);
  }

  const handler = handlers[method] as
    ((params: unknown) => unknown) | undefined;
  if (handler === undefined) {
    return failure("unknown_method", `Unsupported method: ${method}`);
  }

  try {
    return { ok: true, result: await handler(parsed.data) };
  } catch (error) {
    if (error instanceof OpError) return failure(error.code, error.message);
    if (error instanceof ZodError) return failure("invalid", error.message);
    return failure(
      "internal",
      error instanceof Error ? error.message : String(error),
    );
  }
}
