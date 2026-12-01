import { z } from "zod";

import {
  EndpointMethodSchema,
  EnvironmentSchema,
  VariableSchema,
  type Endpoint,
  type Group,
  type HammockState,
} from "../model";
import { OpError } from "../ops/errors";
import { findGroup } from "../ops/locate";

/** What an agent needs to choose a group without loading its endpoints. */
export const GroupSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  sites: z.array(z.string()),
  activeEnvironment: z.object({ id: z.string(), name: z.string() }).nullable(),
  endpointCount: z.number(),
  enabledEndpointCount: z.number(),
});
export type GroupSummary = z.infer<typeof GroupSummarySchema>;

/**
 * Endpoint summary. `urlMatch`, `selection` and the active variant are the
 * fields that decide whether and how the endpoint answers a request.
 */
export const EndpointSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  method: EndpointMethodSchema,
  url: z.string(),
  urlMatch: z.enum(["path", "regex"]),
  selection: z.enum(["active", "sequence", "random"]),
  tags: z.array(z.string()),
  activeVariant: z.object({ id: z.string(), name: z.string() }),
  variantCount: z.number(),
});
export type EndpointSummary = z.infer<typeof EndpointSummarySchema>;

/** One group with the state an agent needs to read or edit its mocks. */
export const GroupDetailSchema = GroupSummarySchema.extend({
  variables: z.array(VariableSchema),
  environments: z.array(EnvironmentSchema),
  endpoints: z.array(EndpointSummarySchema),
});
export type GroupDetail = z.infer<typeof GroupDetailSchema>;

/** Summary plus its owning group, so a search hit is directly addressable. */
export const FoundEndpointSummarySchema = EndpointSummarySchema.extend({
  groupId: z.string(),
  groupName: z.string(),
});
export type FoundEndpointSummary = z.infer<typeof FoundEndpointSummarySchema>;

export const FindEndpointsFilterSchema = z.object({
  query: z.string().optional(),
  method: EndpointMethodSchema.optional(),
  groupId: z.string().optional(),
  enabled: z.boolean().optional(),
});
export type FindEndpointsFilter = z.infer<typeof FindEndpointsFilterSchema>;

function activeVariantOf(endpoint: Endpoint) {
  const variant = endpoint.variants.find(
    (candidate) => candidate.id === endpoint.activeVariantId,
  );
  if (!variant) {
    throw new OpError(
      "invalid",
      `endpoint ${endpoint.id} has no active variant ${endpoint.activeVariantId}`,
    );
  }
  return variant;
}

export function toEndpointSummary(endpoint: Endpoint): EndpointSummary {
  const activeVariant = activeVariantOf(endpoint);
  return {
    id: endpoint.id,
    name: endpoint.name,
    enabled: endpoint.enabled,
    method: endpoint.method,
    url: endpoint.url,
    urlMatch: endpoint.urlMatch,
    selection: endpoint.selection,
    tags: [...endpoint.tags],
    activeVariant: { id: activeVariant.id, name: activeVariant.name },
    variantCount: endpoint.variants.length,
  };
}

export function toGroupSummary(group: Group): GroupSummary {
  const activeEnvironment =
    group.environments.find(
      (environment) => environment.id === group.activeEnvironmentId,
    ) ?? null;

  return {
    id: group.id,
    name: group.name,
    enabled: group.enabled,
    sites: [...group.sites],
    activeEnvironment:
      activeEnvironment === null
        ? null
        : { id: activeEnvironment.id, name: activeEnvironment.name },
    endpointCount: group.endpoints.length,
    enabledEndpointCount: group.endpoints.filter((endpoint) => endpoint.enabled)
      .length,
  };
}

export function toGroupDetail(group: Group): GroupDetail {
  return {
    ...toGroupSummary(group),
    variables: group.variables,
    environments: group.environments,
    endpoints: group.endpoints.map(toEndpointSummary),
  };
}

/**
 * Search endpoints across groups. Filters combine with AND; `query` is a
 * case-insensitive substring of the endpoint name or URL. An unknown
 * `groupId` throws `OpError("not_found")`, like every other lookup.
 */
export function findEndpoints(
  state: HammockState,
  filter: FindEndpointsFilter,
): FoundEndpointSummary[] {
  const groups =
    filter.groupId === undefined
      ? state.groups
      : [findGroup(state, filter.groupId)];
  const query = filter.query?.toLowerCase();

  return groups.flatMap((group) =>
    group.endpoints
      .filter((endpoint) => {
        if (filter.method !== undefined && endpoint.method !== filter.method) {
          return false;
        }
        if (
          filter.enabled !== undefined &&
          endpoint.enabled !== filter.enabled
        ) {
          return false;
        }
        if (query === undefined || query === "") return true;
        return (
          endpoint.url.toLowerCase().includes(query) ||
          endpoint.name.toLowerCase().includes(query)
        );
      })
      .map((endpoint) => ({
        ...toEndpointSummary(endpoint),
        groupId: group.id,
        groupName: group.name,
      })),
  );
}
