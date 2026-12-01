import { nanoid } from "nanoid";

import type {
  ConditionGroup,
  Endpoint,
  Environment,
  Group,
  HammockState,
  Variable,
  Variant,
  VariantResponse,
} from "@/core/model";
import {
  endpointKey,
  type ImportDecisions,
  type ImportResult,
  type ImportTarget,
} from "./types";

function cloneConditionGroup(conditions: ConditionGroup): ConditionGroup {
  return {
    id: nanoid(),
    op: conditions.op,
    items: conditions.items.map((item) =>
      "op" in item ? cloneConditionGroup(item) : { ...item, id: nanoid() },
    ),
  };
}

function cloneResponse(response: VariantResponse): VariantResponse {
  if (response.kind !== "mock") {
    return { ...response, delay: structuredClone(response.delay) };
  }
  return {
    ...response,
    headers: response.headers.map((header) => ({
      ...header,
      id: nanoid(),
    })),
    body: structuredClone(response.body),
    delay: structuredClone(response.delay),
  };
}

function cloneVariant(variant: Variant): Variant {
  return {
    ...variant,
    id: nanoid(),
    conditions: variant.conditions
      ? cloneConditionGroup(variant.conditions)
      : null,
    response: cloneResponse(variant.response),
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
    tags: [...endpoint.tags],
    variants,
    activeVariantId: (
      variants[activeIndex < 0 ? 0 : activeIndex] ?? variants[0]!
    ).id,
  };
}

function cloneVariables(variables: Variable[]): Variable[] {
  return variables.map((variable) => ({ ...variable, id: nanoid() }));
}

function cloneEnvironment(environment: Environment): Environment {
  return {
    ...environment,
    id: nanoid(),
    variables: cloneVariables(environment.variables),
  };
}

/** Append incoming variants whose name is not present in the target. */
function mergeEndpointVariants(target: Endpoint, incoming: Endpoint): Endpoint {
  const names = new Set(target.variants.map((variant) => variant.name));
  const additions = incoming.variants
    .filter((variant) => !names.has(variant.name))
    .map(cloneVariant);
  if (additions.length === 0) return target;
  return { ...target, variants: [...target.variants, ...additions] };
}

function importIntoNewGroup(
  state: HammockState,
  result: ImportResult,
  now: number,
): HammockState {
  const environments = result.environments.map(cloneEnvironment);
  const group: Group = {
    id: nanoid(),
    name: result.groupName.trim() || "Imported group",
    enabled: true,
    sites: [],
    variables: cloneVariables(result.variables),
    environments,
    activeEnvironmentId: environments[0]?.id ?? null,
    endpoints: result.endpoints.map(cloneEndpoint),
    createdAt: now,
    updatedAt: now,
  };
  return { ...state, groups: [...state.groups, group] };
}

/**
 * Add imported environments under new names and variables under new keys;
 * existing entries win, so a merge never overwrites the target group's data.
 */
function mergeGroupScoped(
  group: Group,
  result: ImportResult,
): Pick<Group, "variables" | "environments" | "activeEnvironmentId"> {
  const variableKeys = new Set(group.variables.map((variable) => variable.key));
  const variables = [...group.variables];
  for (const variable of result.variables) {
    if (variableKeys.has(variable.key)) continue;
    variableKeys.add(variable.key);
    variables.push({ ...variable, id: nanoid() });
  }

  const environmentNames = new Set(
    group.environments.map((environment) => environment.name),
  );
  const environments = [...group.environments];
  for (const environment of result.environments) {
    if (environmentNames.has(environment.name)) continue;
    environmentNames.add(environment.name);
    environments.push(cloneEnvironment(environment));
  }

  const active = group.environments.some(
    (environment) => environment.id === group.activeEnvironmentId,
  );
  return {
    variables,
    environments,
    activeEnvironmentId: active
      ? group.activeEnvironmentId
      : (environments[0]?.id ?? null),
  };
}

function importIntoExistingGroup(
  state: HammockState,
  result: ImportResult,
  groupId: string,
  decisions: ImportDecisions,
  now: number,
): HammockState {
  const groupIndex = state.groups.findIndex((group) => group.id === groupId);
  const group = state.groups[groupIndex];
  if (!group) return state;

  const endpoints = [...group.endpoints];
  for (const incoming of result.endpoints) {
    const key = endpointKey(incoming);
    const existingIndex = endpoints.findIndex(
      (endpoint) => endpointKey(endpoint) === key,
    );
    if (existingIndex === -1) {
      endpoints.push(cloneEndpoint(incoming));
      continue;
    }

    const decision = decisions[key] ?? "skip";
    const existing = endpoints[existingIndex]!;
    if (decision === "replace") {
      endpoints[existingIndex] = cloneEndpoint(incoming);
    } else if (decision === "merge") {
      endpoints[existingIndex] = mergeEndpointVariants(existing, incoming);
    }
  }

  const next: Group = {
    ...group,
    ...mergeGroupScoped(group, result),
    endpoints,
    updatedAt: now,
  };
  return {
    ...state,
    groups: state.groups.map((candidate, index) =>
      index === groupIndex ? next : candidate,
    ),
  };
}

/**
 * Apply one importer result to the stored state (SPEC §9). Pure: the input
 * state and result are never mutated. Imported IDs are regenerated so a file
 * can be imported repeatedly without clashing with existing data.
 *
 * `decisions` only matter for an existing target: an endpoint conflicts when
 * the group already has the same method and URL. A missing decision skips the
 * conflicting endpoint.
 */
export function applyImport(
  state: HammockState,
  result: ImportResult,
  target: ImportTarget,
  decisions: ImportDecisions = {},
): HammockState {
  const now = Date.now();
  return target.kind === "new"
    ? importIntoNewGroup(state, result, now)
    : importIntoExistingGroup(state, result, target.groupId, decisions, now);
}
