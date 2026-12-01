import { create } from "zustand";

import type { HammockState, Variable } from "@/core/model";
import { updateState } from "@/storage/state-repo";

interface VariablesMutationStore {
  error: string | null;
}

/**
 * Feature-local save state. Variable edits write through `state-repo` so the
 * view stays in this feature and every context receives the change.
 */
export const useVariablesMutationStore = create<VariablesMutationStore>(() => ({
  error: null,
}));

function copy(variables: Variable[]): Variable[] {
  return variables.map((variable) => ({ ...variable }));
}

async function mutate(fn: (draft: HammockState) => void): Promise<boolean> {
  try {
    await updateState(fn);
    useVariablesMutationStore.setState({ error: null });
    return true;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    useVariablesMutationStore.setState({
      error: `Could not save changes: ${detail}`,
    });
    return false;
  }
}

export function saveGlobalVariables(variables: Variable[]): Promise<boolean> {
  return mutate((draft) => {
    draft.globalVariables = copy(variables);
  });
}

export function saveGroupVariables(
  groupId: string,
  variables: Variable[],
): Promise<boolean> {
  return mutate((draft) => {
    const group = draft.groups.find((candidate) => candidate.id === groupId);
    if (!group) return;
    group.variables = copy(variables);
    group.updatedAt = Date.now();
  });
}

export function saveEnvironmentVariables(
  groupId: string,
  environmentId: string,
  variables: Variable[],
): Promise<boolean> {
  return mutate((draft) => {
    const group = draft.groups.find((candidate) => candidate.id === groupId);
    const environment = group?.environments.find(
      (candidate) => candidate.id === environmentId,
    );
    if (!group || !environment) return;
    environment.variables = copy(variables);
    group.updatedAt = Date.now();
  });
}
