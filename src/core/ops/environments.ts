import { nanoid } from "nanoid";

import type { Environment, HammockState, Variable } from "../model";
import { BASE_URL_KEY } from "./groups";
import { findEnvironment, findGroup } from "./locate";

function buildEnvironment(name: string, baseUrl: string): Environment {
  const variables: Variable[] = [];
  const value = baseUrl.trim();
  if (value) {
    variables.push({
      id: nanoid(),
      key: BASE_URL_KEY,
      value,
      enabled: true,
    });
  }
  return { id: nanoid(), name, variables };
}

export function addEnvironment(
  draft: HammockState,
  groupId: string,
  name: string,
  baseUrl: string,
): Environment {
  const group = findGroup(draft, groupId);
  const environment = buildEnvironment(name.trim() || "Environment", baseUrl);
  group.environments.push(environment);
  group.activeEnvironmentId = environment.id;
  group.updatedAt = Date.now();
  return environment;
}

export function renameEnvironment(
  draft: HammockState,
  groupId: string,
  environmentId: string,
  name: string,
): void {
  const next = name.trim();
  if (!next) return;
  const { group, environment } = findEnvironment(draft, groupId, environmentId);
  if (environment.name === next) return;
  environment.name = next;
  group.updatedAt = Date.now();
}

export function deleteEnvironment(
  draft: HammockState,
  groupId: string,
  environmentId: string,
): void {
  const { group, environment } = findEnvironment(draft, groupId, environmentId);
  const index = group.environments.indexOf(environment);
  group.environments.splice(index, 1);
  if (group.activeEnvironmentId === environmentId) {
    group.activeEnvironmentId = group.environments[0]?.id ?? null;
  }
  group.updatedAt = Date.now();
}

export function setActiveEnvironment(
  draft: HammockState,
  groupId: string,
  environmentId: string,
): void {
  const { group, environment } = findEnvironment(draft, groupId, environmentId);
  group.activeEnvironmentId = environment.id;
}

export function setEnvironmentBaseUrl(
  draft: HammockState,
  groupId: string,
  environmentId: string,
  value: string,
): void {
  const next = value.trim();
  const { environment } = findEnvironment(draft, groupId, environmentId);
  const existing = environment.variables.find(
    (variable) => variable.key === BASE_URL_KEY,
  );
  if (!next) {
    environment.variables = environment.variables.filter(
      (variable) => variable.key !== BASE_URL_KEY,
    );
    return;
  }
  if (existing) {
    existing.value = next;
    existing.enabled = true;
    return;
  }
  environment.variables.push({
    id: nanoid(),
    key: BASE_URL_KEY,
    value: next,
    enabled: true,
  });
}

export function setEnvironmentVariables(
  draft: HammockState,
  groupId: string,
  environmentId: string,
  variables: Variable[],
): void {
  const { environment } = findEnvironment(draft, groupId, environmentId);
  environment.variables = [
    ...environment.variables.filter(
      (variable) => variable.key === BASE_URL_KEY,
    ),
    ...variables.filter((variable) => variable.key !== BASE_URL_KEY),
  ];
}
