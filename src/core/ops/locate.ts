import type {
  Endpoint,
  Environment,
  Group,
  HammockState,
  Variant,
} from "../model";
import { OpError } from "./errors";

export function findGroup(state: HammockState, groupId: string): Group {
  const group = state.groups.find((candidate) => candidate.id === groupId);
  if (!group) throw new OpError("not_found", `group ${groupId} not found`);
  return group;
}

export function findEnvironment(
  state: HammockState,
  groupId: string,
  environmentId: string,
): { group: Group; environment: Environment } {
  const group = findGroup(state, groupId);
  const environment = group.environments.find(
    (candidate) => candidate.id === environmentId,
  );
  if (!environment) {
    throw new OpError("not_found", `environment ${environmentId} not found`);
  }
  return { group, environment };
}

export function findEndpoint(
  state: HammockState,
  groupId: string,
  endpointId: string,
): { group: Group; endpoint: Endpoint; index: number } {
  const group = findGroup(state, groupId);
  const index = group.endpoints.findIndex(
    (candidate) => candidate.id === endpointId,
  );
  if (index === -1) {
    throw new OpError("not_found", `endpoint ${endpointId} not found`);
  }
  return { group, endpoint: group.endpoints[index]!, index };
}

export function findVariant(
  state: HammockState,
  groupId: string,
  endpointId: string,
  variantId: string,
): { group: Group; endpoint: Endpoint; variant: Variant; index: number } {
  const { group, endpoint } = findEndpoint(state, groupId, endpointId);
  const index = endpoint.variants.findIndex(
    (candidate) => candidate.id === variantId,
  );
  if (index === -1) {
    throw new OpError("not_found", `variant ${variantId} not found`);
  }
  return { group, endpoint, variant: endpoint.variants[index]!, index };
}
