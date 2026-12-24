import { create } from "zustand";

import { createEndpoint, createVariant } from "@/core/defaults";
import type {
  Endpoint,
  HammockState,
  Variant,
  VariantResponse,
} from "@/core/model";
import { ndjsonBodyFrom } from "@/core/ndjson";
import {
  addEndpoint as addEndpointOp,
  deleteEndpoint as deleteEndpointOp,
  deleteEndpoints as deleteEndpointsOp,
  duplicateEndpoint as duplicateEndpointOp,
  moveEndpoint as moveEndpointOp,
  moveEndpoints as moveEndpointsOp,
  setEndpointsEnabled as setEndpointsEnabledOp,
  updateEndpoint as updateEndpointOp,
  type EndpointPatch,
} from "@/core/ops/endpoints";
import { findVariant } from "@/core/ops/locate";
import {
  addVariant as addVariantOp,
  deleteVariant as deleteVariantOp,
  duplicateVariant as duplicateVariantOp,
  renameVariant as renameVariantOp,
  setActiveVariant as setActiveVariantOp,
} from "@/core/ops/variants";
import { deleteEndpointTotals } from "@/storage/hits-repo";
import { updateState } from "@/storage/state-repo";

interface EndpointMutationStore {
  error: string | null;
  clearError: () => void;
}

/**
 * Feature-local save state. The app store owns groups and environments; the
 * endpoint screens write through `state-repo` directly so their actions stay
 * in this feature and still reach every context through `subscribeState`.
 */
export const useEndpointMutationStore = create<EndpointMutationStore>(
  (set) => ({
    error: null,
    clearError: () => set({ error: null }),
  }),
);

async function mutate(fn: (draft: HammockState) => void): Promise<boolean> {
  try {
    await updateState(fn);
    useEndpointMutationStore.setState({ error: null });
    return true;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    useEndpointMutationStore.setState({
      error: `Could not save changes: ${detail}`,
    });
    return false;
  }
}

export interface NewEndpoint {
  method: Endpoint["method"];
  url: string;
  response: { status: number; body: string };
}

export async function addEndpoint(
  groupId: string,
  input: NewEndpoint,
): Promise<string | null> {
  const variant = createVariant("Default");
  if (variant.response.kind !== "mock") return null;
  variant.response.status = input.response.status;
  variant.response.body = ndjsonBodyFrom(input.response.body) ?? {
    type: "json",
    content: input.response.body,
  };
  const endpoint = createEndpoint({
    method: input.method,
    url: input.url,
    urlMatch: "path",
    variants: [variant],
    activeVariantId: variant.id,
  });
  const saved = await mutate((draft) => {
    addEndpointOp(draft, groupId, endpoint);
  });
  return saved ? endpoint.id : null;
}

export async function updateEndpoint(
  groupId: string,
  endpointId: string,
  patch: EndpointPatch,
): Promise<boolean> {
  return mutate((draft) => {
    updateEndpointOp(draft, groupId, endpointId, patch);
  });
}

export async function duplicateEndpoint(
  groupId: string,
  endpointId: string,
): Promise<string | null> {
  let copyId: string | null = null;
  const saved = await mutate((draft) => {
    copyId = duplicateEndpointOp(draft, groupId, endpointId).id;
  });
  return saved ? copyId : null;
}

export async function deleteEndpoint(
  groupId: string,
  endpointId: string,
): Promise<boolean> {
  const saved = await mutate((draft) => {
    deleteEndpointOp(draft, groupId, endpointId);
  });
  if (!saved) return false;
  try {
    await deleteEndpointTotals(endpointId);
  } catch {
    // Counters are auxiliary; a storage failure must not undo the delete.
  }
  return true;
}

export async function moveEndpoint(
  groupId: string,
  endpointId: string,
  direction: "up" | "down",
): Promise<boolean> {
  return mutate((draft) => {
    moveEndpointOp(draft, groupId, endpointId, direction);
  });
}

export async function moveEndpoints(
  sourceGroupId: string,
  endpointIds: string[],
  targetGroupId: string,
): Promise<boolean> {
  return mutate((draft) => {
    moveEndpointsOp(draft, sourceGroupId, endpointIds, targetGroupId);
  });
}

export async function setEndpointsEnabled(
  groupId: string,
  endpointIds: string[],
  enabled: boolean,
): Promise<boolean> {
  return mutate((draft) => {
    setEndpointsEnabledOp(draft, groupId, endpointIds, enabled);
  });
}

export async function deleteEndpoints(
  groupId: string,
  endpointIds: string[],
): Promise<boolean> {
  let deleted: string[] = [];
  const saved = await mutate((draft) => {
    deleted = deleteEndpointsOp(draft, groupId, endpointIds).map(
      (endpoint) => endpoint.id,
    );
  });
  if (!saved) return false;
  try {
    await Promise.all(deleted.map((id) => deleteEndpointTotals(id)));
  } catch {
    // Counters are auxiliary; a storage failure must not undo the delete.
  }
  return true;
}

export async function addVariant(
  groupId: string,
  endpointId: string,
  name: string,
): Promise<string | null> {
  let variantId: string | null = null;
  const saved = await mutate((draft) => {
    variantId = addVariantOp(draft, groupId, endpointId, name).id;
  });
  return saved ? variantId : null;
}

export async function renameVariant(
  groupId: string,
  endpointId: string,
  variantId: string,
  name: string,
): Promise<boolean> {
  const next = name.trim();
  if (!next) return false;
  return mutate((draft) => {
    renameVariantOp(draft, groupId, endpointId, variantId, next);
  });
}

export async function updateVariant(
  groupId: string,
  endpointId: string,
  variantId: string,
  patch: (variant: Variant) => void,
): Promise<boolean> {
  return mutate((draft) => {
    const { group, variant } = findVariant(
      draft,
      groupId,
      endpointId,
      variantId,
    );
    patch(variant);
    group.updatedAt = Date.now();
  });
}

export async function updateVariantResponse(
  groupId: string,
  endpointId: string,
  variantId: string,
  response: VariantResponse,
): Promise<boolean> {
  return updateVariant(groupId, endpointId, variantId, (variant) => {
    variant.response = response;
  });
}

export async function duplicateVariant(
  groupId: string,
  endpointId: string,
  variantId: string,
): Promise<string | null> {
  let copyId: string | null = null;
  const saved = await mutate((draft) => {
    copyId = duplicateVariantOp(draft, groupId, endpointId, variantId).id;
  });
  return saved ? copyId : null;
}

export async function deleteVariant(
  groupId: string,
  endpointId: string,
  variantId: string,
): Promise<boolean> {
  return mutate((draft) => {
    deleteVariantOp(draft, groupId, endpointId, variantId);
  });
}

export async function setActiveVariant(
  groupId: string,
  endpointId: string,
  variantId: string,
): Promise<boolean> {
  return mutate((draft) => {
    setActiveVariantOp(draft, groupId, endpointId, variantId);
  });
}
