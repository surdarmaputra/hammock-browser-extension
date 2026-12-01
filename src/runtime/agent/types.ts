import type {
  AgentMethod,
  AgentParams,
  AgentResult,
} from "@/core/agent/methods";

/** Handles one validated agent method call. */
export type AgentHandler<M extends AgentMethod> = (
  params: AgentParams<M>,
) => AgentResult<M> | Promise<AgentResult<M>>;

/**
 * Handlers contributed by each runtime module. Methods without a handler are
 * reported as `unknown_method` until the module that implements them lands.
 */
export type AgentHandlerMap = Partial<{
  [M in AgentMethod]: AgentHandler<M>;
}>;
