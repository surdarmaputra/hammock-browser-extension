import { nanoid } from "nanoid";

import { createVariant } from "../defaults";
import type {
  ConditionGroup,
  HammockState,
  Variant,
  VariantResponse,
} from "../model";
import { OpError } from "./errors";
import { findEndpoint, findVariant } from "./locate";

export interface VariantPatch {
  name?: string;
  conditions?: ConditionGroup | null;
  response?: VariantResponse;
}

function cloneConditionGroup(conditions: ConditionGroup): ConditionGroup {
  return {
    id: nanoid(),
    op: conditions.op,
    items: conditions.items.map((item) =>
      "op" in item ? cloneConditionGroup(item) : { ...item, id: nanoid() },
    ),
  };
}

export function cloneVariant(variant: Variant): Variant {
  return {
    ...variant,
    id: nanoid(),
    conditions: variant.conditions
      ? cloneConditionGroup(variant.conditions)
      : null,
    response: cloneResponse(variant.response),
  };
}

function cloneResponse(response: VariantResponse): VariantResponse {
  const copy = structuredClone(response);
  if (copy.kind !== "mock") return copy;
  return {
    ...copy,
    headers: copy.headers.map((header) => ({ ...header, id: nanoid() })),
  };
}

export function addVariant(
  draft: HammockState,
  groupId: string,
  endpointId: string,
  name: string,
): Variant {
  const { group, endpoint } = findEndpoint(draft, groupId, endpointId);
  const variant = createVariant(name.trim() || "Variant");
  endpoint.variants.push(variant);
  group.updatedAt = Date.now();
  return variant;
}

export function renameVariant(
  draft: HammockState,
  groupId: string,
  endpointId: string,
  variantId: string,
  name: string,
): Variant {
  const { group, variant } = findVariant(draft, groupId, endpointId, variantId);
  const next = name.trim();
  if (!next || variant.name === next) return variant;
  variant.name = next;
  group.updatedAt = Date.now();
  return variant;
}

export function duplicateVariant(
  draft: HammockState,
  groupId: string,
  endpointId: string,
  variantId: string,
): Variant {
  const { group, endpoint, variant, index } = findVariant(
    draft,
    groupId,
    endpointId,
    variantId,
  );
  const copy = cloneVariant(variant);
  copy.name = `${variant.name} copy`;
  endpoint.variants.splice(index + 1, 0, copy);
  group.updatedAt = Date.now();
  return copy;
}

export function deleteVariant(
  draft: HammockState,
  groupId: string,
  endpointId: string,
  variantId: string,
): void {
  const { group, endpoint, index } = findVariant(
    draft,
    groupId,
    endpointId,
    variantId,
  );
  if (endpoint.variants.length <= 1) {
    throw new OpError("invalid", "an endpoint needs at least one variant");
  }
  endpoint.variants.splice(index, 1);
  if (endpoint.activeVariantId === variantId) {
    endpoint.activeVariantId = endpoint.variants[0]!.id;
  }
  group.updatedAt = Date.now();
}

export function setActiveVariant(
  draft: HammockState,
  groupId: string,
  endpointId: string,
  variantId: string,
): void {
  const { group, endpoint } = findVariant(
    draft,
    groupId,
    endpointId,
    variantId,
  );
  endpoint.activeVariantId = variantId;
  group.updatedAt = Date.now();
}

export function patchVariant(
  draft: HammockState,
  groupId: string,
  endpointId: string,
  variantId: string,
  patch: VariantPatch,
): Variant {
  const { group, variant } = findVariant(draft, groupId, endpointId, variantId);
  if (patch.name !== undefined) variant.name = patch.name;
  if (patch.conditions !== undefined) variant.conditions = patch.conditions;
  if (patch.response !== undefined) variant.response = patch.response;
  group.updatedAt = Date.now();
  return variant;
}
