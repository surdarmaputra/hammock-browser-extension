import { create } from "zustand";

import type { HammockState, Variable } from "@/core/model";
import { setVariables } from "@/core/ops/variables";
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
  return mutate((draft) => setVariables(draft, { kind: "global" }, variables));
}

export function saveGroupVariables(
  groupId: string,
  variables: Variable[],
): Promise<boolean> {
  return mutate((draft) =>
    setVariables(draft, { kind: "group", groupId }, variables),
  );
}

export function saveEnvironmentVariables(
  groupId: string,
  environmentId: string,
  variables: Variable[],
): Promise<boolean> {
  return mutate((draft) =>
    setVariables(
      draft,
      { kind: "environment", groupId, environmentId },
      variables,
    ),
  );
}
