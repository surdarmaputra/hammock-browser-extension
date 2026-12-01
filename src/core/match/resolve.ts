import type { Variant } from "../model";
import type { CompiledEndpoint, CompiledRuleset } from "../compile";
import { evaluate, matchedTrace } from "../conditions";
import { matchUrl } from "./url";

/** Request shape the interceptor resolves against (SPEC §4.5). */
export interface MockRequest {
  method: string;
  /** Absolute and normalised (SPEC §4.2). */
  url: string;
  /** Lower-cased header names. */
  headers: Record<string, string>;
  /** `document.cookie` entries. */
  cookies: Record<string, string>;
  body: RequestBody;
}

export type RequestBody =
  | { kind: "none" }
  | { kind: "json"; value: unknown; raw: string }
  | { kind: "form"; fields: Record<string, string | string[]> }
  | { kind: "text"; raw: string }
  | { kind: "binary" };

export interface ResolveContext {
  /** Resolved hits for the endpoint in this page lifetime. */
  hitCount(endpointId: string): number;
  /** `Math.random` by default; injected so random selection is testable. */
  random(): number;
}

export type Resolution =
  | { kind: "none" }
  | {
      kind: "variant";
      endpoint: CompiledEndpoint;
      variant: Variant;
      params: Record<string, string>;
      reason: string;
    };

/**
 * Pick the endpoint and variant for a request (SPEC §4.5).
 *
 * Step 3 checks conditional variants first, in array order; a passing group
 * wins before `selection` is considered.
 */
export function resolveRequest(
  ruleset: CompiledRuleset,
  req: MockRequest,
  ctx: ResolveContext,
): Resolution {
  if (!ruleset.enabled) return { kind: "none" };

  const method = req.method.toUpperCase();
  for (const endpoint of ruleset.endpoints) {
    if (endpoint.method !== "ANY" && endpoint.method !== method) continue;
    const params = matchUrl(endpoint.matcher, req.url);
    if (params === null) continue;

    const pick = pickVariant(endpoint, req, params, ctx);
    return {
      kind: "variant",
      endpoint,
      variant: pick.variant,
      params,
      reason: pick.reason,
    };
  }
  return { kind: "none" };
}

function pickVariant(
  endpoint: CompiledEndpoint,
  req: MockRequest,
  params: Record<string, string>,
  ctx: ResolveContext,
): { variant: Variant; reason: string } {
  // The hit count is the one before this request, so it is read once and
  // shared by conditional checks and sequence selection (SPEC §6.2).
  const hitCount = ctx.hitCount(endpoint.endpointId);

  for (const variant of endpoint.variants) {
    if (variant.conditions === null) continue;
    const evaluation = evaluate(
      variant.conditions,
      req,
      params,
      hitCount,
      endpoint.variables,
    );
    if (evaluation.pass) {
      const matched = matchedTrace(evaluation.trace);
      return {
        variant,
        reason: `conditions matched: ${matched.join("; ")}`,
      };
    }
  }

  const unconditional = endpoint.variants.filter(
    (variant) => variant.conditions === null,
  );

  if (endpoint.selection === "sequence" && unconditional.length > 0) {
    const index = modulo(hitCount, unconditional.length);
    const variant = unconditional[index];
    if (variant) {
      return {
        variant,
        reason: `sequence variant ${index + 1} of ${unconditional.length}`,
      };
    }
  }

  if (endpoint.selection === "random" && unconditional.length > 0) {
    const index = Math.min(
      Math.floor(ctx.random() * unconditional.length),
      unconditional.length - 1,
    );
    const variant = unconditional[index];
    if (variant) {
      return {
        variant,
        reason: `random variant ${index + 1} of ${unconditional.length}`,
      };
    }
  }

  // `activeVariantId` is schema-guaranteed to reference a variant; the first
  // variant is a last-resort fallback so resolution never throws in a page.
  return {
    variant:
      endpoint.variants.find(
        (variant) => variant.id === endpoint.activeVariantId,
      ) ?? endpoint.variants[0]!,
    reason: "active variant",
  };
}

function modulo(value: number, size: number): number {
  return ((value % size) + size) % size;
}
