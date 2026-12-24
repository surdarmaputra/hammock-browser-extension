import type { Endpoint, HammockState, Variable } from "../model";
import { renderRequestTemplate } from "../template";
import { findGroup } from "./locate";

export interface MoveCheck {
  /** Moved endpoints that already have a counterpart in the target group. */
  duplicates: { method: Endpoint["method"]; url: string }[];
  /** Variable names the target scopes do not define, sorted and unique. */
  missingVariables: string[];
}

/** Names referenced as `{{key}}` in one templated string. */
function placeholders(text: string): string[] {
  return renderRequestTemplate(text, { variables: {} }).unknown.filter(
    // `request.*` and `$built-ins` resolve at request time, not from variables.
    (name) => !name.startsWith("request.") && !name.startsWith("$"),
  );
}

function endpointVariables(endpoint: Endpoint): string[] {
  const names = placeholders(endpoint.url);
  for (const variant of endpoint.variants) {
    if (variant.response.kind !== "mock") continue;
    for (const header of variant.response.headers) {
      if (!header.enabled) continue;
      names.push(...placeholders(header.key), ...placeholders(header.value));
    }
    const { body } = variant.response;
    if (body.type === "ndjson") {
      names.push(...body.lines.flatMap((line) => placeholders(line.text)));
    } else if (body.type !== "binary" && body.type !== "empty") {
      names.push(...placeholders(body.content));
    }
  }
  return names;
}

function definedKeys(variables: Variable[]): string[] {
  return variables
    .filter((variable) => variable.enabled)
    .map((variable) => variable.key);
}

/**
 * What a move would change for the user: which moved endpoints collide with an
 * existing target endpoint, and which variables the target scopes do not
 * define. Pure; the UI shows the result before writing.
 */
export function checkMove(
  state: HammockState,
  sourceGroupId: string,
  endpointIds: string[],
  targetGroupId: string,
): MoveCheck {
  const source = findGroup(state, sourceGroupId);
  const target = findGroup(state, targetGroupId);

  const wanted = new Set(endpointIds);
  const moved = source.endpoints.filter((endpoint) => wanted.has(endpoint.id));

  const duplicates = moved
    .filter((endpoint) =>
      target.endpoints.some(
        (candidate) =>
          candidate.method === endpoint.method &&
          candidate.url === endpoint.url &&
          candidate.urlMatch === endpoint.urlMatch,
      ),
    )
    .map((endpoint) => ({ method: endpoint.method, url: endpoint.url }));

  const defined = new Set([
    ...definedKeys(state.globalVariables),
    ...definedKeys(target.variables),
    ...target.environments.flatMap((environment) =>
      definedKeys(environment.variables),
    ),
  ]);
  const missing = new Set(
    moved.flatMap(endpointVariables).filter((name) => !defined.has(name)),
  );

  return {
    duplicates,
    missingVariables: [...missing].sort((a, b) => a.localeCompare(b)),
  };
}
