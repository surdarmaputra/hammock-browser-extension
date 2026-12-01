import type { Endpoint, Environment, Variable } from "@/core/model";

/** Normalised output of every importer (SPEC §9). */
export interface ImportResult {
  /** Suggested group name for a new target group. */
  groupName: string;
  endpoints: Endpoint[];
  environments: Environment[];
  /** Group-scope variables. */
  variables: Variable[];
  /** Human readable, shown in the preview. */
  warnings: string[];
}

export type ImportTarget =
  { kind: "new" } | { kind: "existing"; groupId: string };

export type ImportDecision = "merge" | "replace" | "skip";

/** Decisions keyed by `endpointKey`; missing keys fall back to `skip`. */
export type ImportDecisions = Record<string, ImportDecision>;

/**
 * Preview and decision key for an endpoint conflict: two endpoints conflict
 * when they share both method and URL pattern.
 */
export function endpointKey(
  endpoint: Pick<Endpoint, "method" | "url">,
): string {
  return `${endpoint.method} ${endpoint.url}`;
}
