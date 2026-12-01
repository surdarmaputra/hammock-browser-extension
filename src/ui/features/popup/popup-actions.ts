import type { Endpoint, HammockState } from "@/core/model";
import { updateState } from "@/storage/state-repo";

function findEndpoint(
  draft: HammockState,
  groupId: string,
  endpointId: string,
): Endpoint | undefined {
  return draft.groups
    .find((group) => group.id === groupId)
    ?.endpoints.find((endpoint) => endpoint.id === endpointId);
}

/** The popup writes through the state repo; the store sees the change. */
export async function setEndpointEnabled(
  groupId: string,
  endpointId: string,
  enabled: boolean,
): Promise<void> {
  await updateState((draft) => {
    const endpoint = findEndpoint(draft, groupId, endpointId);
    if (!endpoint) return;
    endpoint.enabled = enabled;
  });
}

export async function setActiveVariant(
  groupId: string,
  endpointId: string,
  variantId: string,
): Promise<void> {
  await updateState((draft) => {
    const endpoint = findEndpoint(draft, groupId, endpointId);
    if (!endpoint) return;
    if (!endpoint.variants.some((variant) => variant.id === variantId)) return;
    endpoint.activeVariantId = variantId;
  });
}
