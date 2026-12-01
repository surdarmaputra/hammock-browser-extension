import { nanoid } from "nanoid";
import { create } from "zustand";

import { createEndpoint, createVariant } from "@/core/defaults";
import type {
  ConditionGroup,
  Endpoint,
  Group,
  HammockState,
  Variant,
  VariantResponse,
} from "@/core/model";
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

function locate(
  state: HammockState,
  groupId: string,
  endpointId: string,
): { group: Group; endpoint: Endpoint; index: number } | null {
  const group = state.groups.find((candidate) => candidate.id === groupId);
  if (!group) return null;
  const index = group.endpoints.findIndex(
    (candidate) => candidate.id === endpointId,
  );
  const endpoint = group.endpoints[index];
  return endpoint ? { group, endpoint, index } : null;
}

function touch(group: Group): void {
  group.updatedAt = Date.now();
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

function cloneVariant(variant: Variant): Variant {
  return {
    ...variant,
    id: nanoid(),
    conditions: variant.conditions
      ? cloneConditionGroup(variant.conditions)
      : null,
    response: structuredClone(variant.response),
  };
}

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
  variant.response.body = { type: "json", content: input.response.body };
  const endpoint = createEndpoint({
    method: input.method,
    url: input.url,
    urlMatch: "path",
    variants: [variant],
    activeVariantId: variant.id,
  });
  const saved = await mutate((draft) => {
    const group = draft.groups.find((candidate) => candidate.id === groupId);
    if (!group) return;
    group.endpoints.push(endpoint);
    touch(group);
  });
  return saved ? endpoint.id : null;
}

export async function updateEndpoint(
  groupId: string,
  endpointId: string,
  patch: Partial<
    Pick<
      Endpoint,
      "name" | "method" | "url" | "urlMatch" | "enabled" | "selection"
    >
  >,
): Promise<boolean> {
  return mutate((draft) => {
    const found = locate(draft, groupId, endpointId);
    if (!found) return;
    Object.assign(found.endpoint, patch);
    touch(found.group);
  });
}

export async function duplicateEndpoint(
  groupId: string,
  endpointId: string,
): Promise<string | null> {
  let copyId: string | null = null;
  const saved = await mutate((draft) => {
    const found = locate(draft, groupId, endpointId);
    if (!found) return;
    const copy = cloneEndpoint(found.endpoint);
    copyId = copy.id;
    found.group.endpoints.splice(found.index + 1, 0, copy);
    touch(found.group);
  });
  return saved ? copyId : null;
}

export async function deleteEndpoint(
  groupId: string,
  endpointId: string,
): Promise<boolean> {
  const saved = await mutate((draft) => {
    const found = locate(draft, groupId, endpointId);
    if (!found) return;
    found.group.endpoints.splice(found.index, 1);
    touch(found.group);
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
    const found = locate(draft, groupId, endpointId);
    if (!found) return;
    const target = direction === "up" ? found.index - 1 : found.index + 1;
    if (target < 0 || target >= found.group.endpoints.length) return;
    const [endpoint] = found.group.endpoints.splice(found.index, 1);
    if (endpoint) found.group.endpoints.splice(target, 0, endpoint);
    touch(found.group);
  });
}

export async function addVariant(
  groupId: string,
  endpointId: string,
  name: string,
): Promise<string | null> {
  const variant = createVariant(name.trim() || "Variant");
  const saved = await mutate((draft) => {
    const found = locate(draft, groupId, endpointId);
    if (!found) return;
    found.endpoint.variants.push(variant);
    touch(found.group);
  });
  return saved ? variant.id : null;
}

export async function renameVariant(
  groupId: string,
  endpointId: string,
  variantId: string,
  name: string,
): Promise<boolean> {
  const next = name.trim();
  if (!next) return false;
  return updateVariant(groupId, endpointId, variantId, (variant) => {
    variant.name = next;
  });
}

export async function updateVariant(
  groupId: string,
  endpointId: string,
  variantId: string,
  patch: (variant: Variant) => void,
): Promise<boolean> {
  return mutate((draft) => {
    const found = locate(draft, groupId, endpointId);
    const variant = found?.endpoint.variants.find(
      (candidate) => candidate.id === variantId,
    );
    if (!found || !variant) return;
    patch(variant);
    touch(found.group);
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
    const found = locate(draft, groupId, endpointId);
    if (!found) return;
    const index = found.endpoint.variants.findIndex(
      (candidate) => candidate.id === variantId,
    );
    const source = found.endpoint.variants[index];
    if (!source) return;
    const copy = cloneVariant(source);
    copy.name = `${source.name} copy`;
    copyId = copy.id;
    found.endpoint.variants.splice(index + 1, 0, copy);
    touch(found.group);
  });
  return saved ? copyId : null;
}

export async function deleteVariant(
  groupId: string,
  endpointId: string,
  variantId: string,
): Promise<boolean> {
  return mutate((draft) => {
    const found = locate(draft, groupId, endpointId);
    if (!found || found.endpoint.variants.length <= 1) return;
    const index = found.endpoint.variants.findIndex(
      (candidate) => candidate.id === variantId,
    );
    if (index === -1) return;
    found.endpoint.variants.splice(index, 1);
    if (found.endpoint.activeVariantId === variantId) {
      found.endpoint.activeVariantId = found.endpoint.variants[0]!.id;
    }
    touch(found.group);
  });
}

export async function setActiveVariant(
  groupId: string,
  endpointId: string,
  variantId: string,
): Promise<boolean> {
  return mutate((draft) => {
    const found = locate(draft, groupId, endpointId);
    if (
      !found ||
      !found.endpoint.variants.some((variant) => variant.id === variantId)
    ) {
      return;
    }
    found.endpoint.activeVariantId = variantId;
    touch(found.group);
  });
}
