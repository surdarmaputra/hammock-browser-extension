import { nanoid } from "nanoid";

import { createGroup as createEmptyGroup } from "../defaults";
import type {
  ConditionGroup,
  Environment,
  Group,
  HammockState,
  Variable,
} from "../model";
import { findGroup } from "./locate";

export const BASE_URL_KEY = "baseUrl";
export const DEFAULT_BASE_URL = "http://localhost:3000";
export const DEFAULT_SITE = "http://localhost/*";
/** Fallback name for a group created without one. */
export const DEFAULT_GROUP_NAME = "Untitled group";

export type GroupDirection = "up" | "down";

function buildGroup(name: string): Group {
  const group = createEmptyGroup(name);
  const environment: Environment = {
    id: nanoid(),
    name: "local",
    variables: [
      {
        id: nanoid(),
        key: BASE_URL_KEY,
        value: DEFAULT_BASE_URL,
        enabled: true,
      },
    ],
  };
  group.sites = [DEFAULT_SITE];
  group.environments = [environment];
  group.activeEnvironmentId = environment.id;
  return group;
}

function cloneVariables(variables: Variable[]): Variable[] {
  return variables.map((variable) => ({ ...variable, id: nanoid() }));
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

function cloneGroup(source: Group): Group {
  const environmentIds = new Map<string, string>();
  const environments = source.environments.map((environment) => {
    const id = nanoid();
    environmentIds.set(environment.id, id);
    return {
      ...environment,
      id,
      variables: cloneVariables(environment.variables),
    };
  });

  const variantIds = new Map<string, string>();
  const endpoints = source.endpoints.map((endpoint) => {
    const variants = endpoint.variants.map((variant) => {
      const id = nanoid();
      variantIds.set(variant.id, id);
      return {
        ...variant,
        id,
        conditions: variant.conditions
          ? cloneConditionGroup(variant.conditions)
          : null,
      };
    });
    return {
      ...endpoint,
      id: nanoid(),
      tags: [...endpoint.tags],
      variants,
      activeVariantId:
        variantIds.get(endpoint.activeVariantId) ?? variants[0]!.id,
    };
  });

  const now = Date.now();
  return {
    ...source,
    id: nanoid(),
    name: `${source.name} copy`,
    sites: [...source.sites],
    variables: cloneVariables(source.variables),
    environments,
    activeEnvironmentId: source.activeEnvironmentId
      ? (environmentIds.get(source.activeEnvironmentId) ??
        environments[0]?.id ??
        null)
      : (environments[0]?.id ?? null),
    endpoints,
    createdAt: now,
    updatedAt: now,
  };
}

export function createGroup(draft: HammockState, name: string): Group {
  const group = buildGroup(name.trim() || DEFAULT_GROUP_NAME);
  draft.groups.push(group);
  return group;
}

export function renameGroup(
  draft: HammockState,
  groupId: string,
  name: string,
): void {
  const next = name.trim();
  if (!next) return;
  const group = findGroup(draft, groupId);
  if (group.name === next) return;
  group.name = next;
  group.updatedAt = Date.now();
}

export function duplicateGroup(draft: HammockState, groupId: string): Group {
  const copy = cloneGroup(findGroup(draft, groupId));
  draft.groups.push(copy);
  return copy;
}

export function deleteGroup(draft: HammockState, groupId: string): void {
  const group = findGroup(draft, groupId);
  const index = draft.groups.indexOf(group);
  draft.groups.splice(index, 1);
}

export function moveGroup(
  draft: HammockState,
  groupId: string,
  direction: GroupDirection,
): void {
  const group = findGroup(draft, groupId);
  const index = draft.groups.indexOf(group);
  const target = direction === "up" ? index - 1 : index + 1;
  if (target < 0 || target >= draft.groups.length) return;
  draft.groups.splice(index, 1);
  draft.groups.splice(target, 0, group);
}

export function setGroupEnabled(
  draft: HammockState,
  groupId: string,
  enabled: boolean,
): void {
  const group = findGroup(draft, groupId);
  group.enabled = enabled;
  group.updatedAt = Date.now();
}

export function addSite(
  draft: HammockState,
  groupId: string,
  pattern: string,
): void {
  const group = findGroup(draft, groupId);
  if (group.sites.includes(pattern)) return;
  group.sites.push(pattern);
  group.updatedAt = Date.now();
}

export function removeSite(
  draft: HammockState,
  groupId: string,
  pattern: string,
): void {
  const group = findGroup(draft, groupId);
  group.sites = group.sites.filter((candidate) => candidate !== pattern);
  group.updatedAt = Date.now();
}
