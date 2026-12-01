import { nanoid } from "nanoid";
import { z } from "zod";

import type { Group, HammockState, Variable } from "../model";
import { OpError } from "./errors";
import { findEnvironment, findGroup } from "./locate";

export const VariableScopeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("global") }),
  z.object({ kind: z.literal("group"), groupId: z.string() }),
  z.object({
    kind: z.literal("environment"),
    groupId: z.string(),
    environmentId: z.string(),
  }),
]);
export type VariableScope = z.infer<typeof VariableScopeSchema>;

export interface VariableInput {
  key: string;
  value: string;
  enabled?: boolean;
}

interface VariableTarget {
  variables: Variable[];
  /** The owning group for group and environment scopes. */
  group: Group | null;
}

function findScope(state: HammockState, scope: VariableScope): VariableTarget {
  switch (scope.kind) {
    case "global":
      return { variables: state.globalVariables, group: null };
    case "group": {
      const group = findGroup(state, scope.groupId);
      return { variables: group.variables, group };
    }
    case "environment": {
      const { group, environment } = findEnvironment(
        state,
        scope.groupId,
        scope.environmentId,
      );
      return { variables: environment.variables, group };
    }
  }
}

function touch(target: VariableTarget): void {
  if (target.group) target.group.updatedAt = Date.now();
}

export function setVariables(
  draft: HammockState,
  scope: VariableScope,
  variables: Variable[],
): void {
  const target = findScope(draft, scope);
  target.variables.splice(
    0,
    target.variables.length,
    ...variables.map((variable) => ({ ...variable })),
  );
  touch(target);
}

export function upsertVariable(
  draft: HammockState,
  scope: VariableScope,
  input: VariableInput,
): Variable {
  const target = findScope(draft, scope);
  let variable = target.variables.find(
    (candidate) => candidate.key === input.key,
  );
  if (variable) {
    variable.value = input.value;
    if (input.enabled !== undefined) variable.enabled = input.enabled;
  } else {
    variable = {
      id: nanoid(),
      key: input.key,
      value: input.value,
      enabled: input.enabled ?? true,
    };
    target.variables.push(variable);
  }
  touch(target);
  return variable;
}

export function deleteVariable(
  draft: HammockState,
  scope: VariableScope,
  key: string,
): void {
  const target = findScope(draft, scope);
  const index = target.variables.findIndex((variable) => variable.key === key);
  if (index === -1) {
    throw new OpError("not_found", `variable ${key} not found`);
  }
  target.variables.splice(index, 1);
  touch(target);
}
