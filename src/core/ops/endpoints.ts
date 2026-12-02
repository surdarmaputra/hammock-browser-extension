import { nanoid } from "nanoid";

import type { Endpoint, HammockState } from "../model";
import { OpError } from "./errors";
import { findEndpoint, findGroup } from "./locate";
import { cloneVariant } from "./variants";

export type EndpointDirection = "up" | "down";

export type EndpointPatch = Partial<
  Pick<
    Endpoint,
    "name" | "method" | "url" | "urlMatch" | "enabled" | "selection" | "tags"
  >
>;

function cloneEndpoint(endpoint: Endpoint): Endpoint {
  const variants = endpoint.variants.map(cloneVariant);
  const activeIndex = endpoint.variants.findIndex(
    (variant) => variant.id === endpoint.activeVariantId,
  );
  return {
    ...endpoint,
    id: nanoid(),
    name: endpoint.name ? `${endpoint.name} copy` : endpoint.name,
    tags: [...endpoint.tags],
    variants,
    activeVariantId: (variants[activeIndex] ?? variants[0]!).id,
  };
}

export function addEndpoint(
  draft: HammockState,
  groupId: string,
  endpoint: Endpoint,
): Endpoint {
  const group = findGroup(draft, groupId);
  group.endpoints.push(endpoint);
  group.updatedAt = Date.now();
  return endpoint;
}

export function updateEndpoint(
  draft: HammockState,
  groupId: string,
  endpointId: string,
  patch: EndpointPatch,
): Endpoint {
  const { group, endpoint } = findEndpoint(draft, groupId, endpointId);
  Object.assign(endpoint, patch);
  group.updatedAt = Date.now();
  return endpoint;
}

export function duplicateEndpoint(
  draft: HammockState,
  groupId: string,
  endpointId: string,
): Endpoint {
  const { group, endpoint, index } = findEndpoint(draft, groupId, endpointId);
  const copy = cloneEndpoint(endpoint);
  group.endpoints.splice(index + 1, 0, copy);
  group.updatedAt = Date.now();
  return copy;
}

export function deleteEndpoint(
  draft: HammockState,
  groupId: string,
  endpointId: string,
): void {
  const { group, index } = findEndpoint(draft, groupId, endpointId);
  group.endpoints.splice(index, 1);
  group.updatedAt = Date.now();
}

/**
 * Move several endpoints to another group in one action. Moved endpoints keep
 * their ids, variants and order, and land at the end of the target group
 * (array order breaks specificity ties, SPEC §4.3).
 */
export function moveEndpoints(
  draft: HammockState,
  sourceGroupId: string,
  endpointIds: string[],
  targetGroupId: string,
): Endpoint[] {
  const source = findGroup(draft, sourceGroupId);
  const target = findGroup(draft, targetGroupId);
  if (source.id === target.id) {
    throw new OpError("invalid", "source and target group are the same");
  }
  if (endpointIds.length === 0) {
    throw new OpError("invalid", "select at least one endpoint to move");
  }

  const wanted = new Set(endpointIds);
  const moved = source.endpoints.filter((endpoint) => wanted.has(endpoint.id));
  if (moved.length !== wanted.size) {
    const missing = endpointIds.find(
      (id) => !source.endpoints.some((endpoint) => endpoint.id === id),
    );
    throw new OpError("not_found", `endpoint ${missing} not found`);
  }

  source.endpoints = source.endpoints.filter(
    (endpoint) => !wanted.has(endpoint.id),
  );
  target.endpoints.push(...moved);
  const now = Date.now();
  source.updatedAt = now;
  target.updatedAt = now;
  return moved;
}

export function moveEndpoint(
  draft: HammockState,
  groupId: string,
  endpointId: string,
  direction: EndpointDirection,
): void {
  const { group, index } = findEndpoint(draft, groupId, endpointId);
  const target = direction === "up" ? index - 1 : index + 1;
  if (target < 0 || target >= group.endpoints.length) return;
  const [endpoint] = group.endpoints.splice(index, 1);
  if (endpoint) group.endpoints.splice(target, 0, endpoint);
  group.updatedAt = Date.now();
}
