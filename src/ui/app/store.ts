import { create } from "zustand";
import { browser } from "wxt/browser";

import type { HammockState, Variable } from "@/core/model";
import {
  addEnvironment,
  deleteEnvironment,
  renameEnvironment,
  setActiveEnvironment,
  setEnvironmentBaseUrl,
  setEnvironmentVariables,
} from "@/core/ops/environments";
import {
  addSite,
  createGroup,
  deleteGroup,
  duplicateGroup,
  moveGroup,
  removeSite,
  renameGroup,
  setGroupEnabled,
  type GroupDirection,
} from "@/core/ops/groups";
import { setGlobalEnabled } from "@/core/ops/settings";
import {
  loadStateWithRecovery,
  subscribeState,
  updateState,
} from "@/storage/state-repo";

export type { GroupDirection };

/** Session-only selection: UI state, not part of the synced document. */
export const SELECTED_GROUP_KEY = "hammock:ui:selected-group";

export interface AppStore {
  status: "idle" | "loading" | "ready" | "failed";
  state: HammockState | null;
  /** True when the stored state was corrupt and replaced by defaults. */
  recovered: boolean;
  error: string | null;
  selectedGroupId: string | null;
  initialize: () => void;
  selectGroup: (id: string | null) => void;
  setSettingsEnabled: (enabled: boolean) => Promise<void>;
  createGroup: (name: string) => Promise<string | null>;
  renameGroup: (id: string, name: string) => Promise<void>;
  duplicateGroup: (id: string) => Promise<string | null>;
  deleteGroup: (id: string) => Promise<void>;
  moveGroup: (id: string, direction: GroupDirection) => Promise<void>;
  setGroupEnabled: (id: string, enabled: boolean) => Promise<void>;
  addSite: (groupId: string, site: string) => Promise<void>;
  removeSite: (groupId: string, site: string) => Promise<void>;
  addEnvironment: (
    groupId: string,
    name: string,
    baseUrl: string,
  ) => Promise<string | null>;
  renameEnvironment: (
    groupId: string,
    environmentId: string,
    name: string,
  ) => Promise<void>;
  deleteEnvironment: (groupId: string, environmentId: string) => Promise<void>;
  setActiveEnvironment: (
    groupId: string,
    environmentId: string,
  ) => Promise<void>;
  setEnvironmentBaseUrl: (
    groupId: string,
    environmentId: string,
    value: string,
  ) => Promise<void>;
  setEnvironmentVariables: (
    groupId: string,
    environmentId: string,
    variables: Variable[],
  ) => Promise<void>;
}

function resolveSelected(
  state: HammockState,
  current: string | null,
): string | null {
  if (current !== null && state.groups.some((group) => group.id === current)) {
    return current;
  }
  return state.groups[0]?.id ?? null;
}

async function readSelectedGroupId(): Promise<string | null> {
  try {
    const stored = (await browser.storage.session.get(SELECTED_GROUP_KEY))[
      SELECTED_GROUP_KEY
    ];
    return typeof stored === "string" ? stored : null;
  } catch {
    return null;
  }
}

async function writeSelectedGroupId(id: string | null): Promise<void> {
  try {
    if (id === null) {
      await browser.storage.session.remove(SELECTED_GROUP_KEY);
    } else {
      await browser.storage.session.set({ [SELECTED_GROUP_KEY]: id });
    }
  } catch {
    // Session storage is best effort: the selection is UI-only.
  }
}

let hydration: Promise<void> | null = null;

export const useAppStore = create<AppStore>()((set, get) => {
  const apply = (next: HammockState) => {
    const previous = get().selectedGroupId;
    const selected = resolveSelected(next, previous);
    set({ state: next, selectedGroupId: selected });
    if (selected !== previous) void writeSelectedGroupId(selected);
  };

  const mutate = async (
    fn: (draft: HammockState) => void,
  ): Promise<boolean> => {
    set({ error: null });
    try {
      apply(await updateState(fn));
      return true;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      set({ error: `Could not save changes: ${detail}` });
      return false;
    }
  };

  return {
    status: "idle",
    state: null,
    recovered: false,
    error: null,
    selectedGroupId: null,

    initialize: () => {
      if (hydration) return;
      set({ status: "loading" });
      hydration = (async () => {
        const [storedSelection, loaded] = await Promise.all([
          readSelectedGroupId(),
          loadStateWithRecovery(),
        ]);
        const selected = resolveSelected(loaded.state, storedSelection);
        set({
          state: loaded.state,
          recovered: loaded.recovered,
          selectedGroupId: selected,
          status: "ready",
        });
        if (selected !== storedSelection) {
          void writeSelectedGroupId(selected);
        }
        subscribeState(apply);
      })().catch((error: unknown) => {
        hydration = null;
        const detail = error instanceof Error ? error.message : String(error);
        set({
          status: "failed",
          error: `Could not load Hammock state: ${detail}`,
        });
      });
    },

    selectGroup: (id) => {
      const groups = get().state?.groups ?? [];
      if (id !== null && !groups.some((group) => group.id === id)) return;
      set({ selectedGroupId: id });
      void writeSelectedGroupId(id);
    },

    setSettingsEnabled: async (enabled) => {
      await mutate((draft) => setGlobalEnabled(draft, enabled));
    },

    createGroup: async (name) => {
      let id = "";
      const saved = await mutate((draft) => {
        id = createGroup(draft, name).id;
      });
      if (!saved || !id) return null;
      get().selectGroup(id);
      return id;
    },

    renameGroup: async (id, name) => {
      await mutate((draft) => renameGroup(draft, id, name));
    },

    duplicateGroup: async (id) => {
      let copyId = "";
      const saved = await mutate((draft) => {
        copyId = duplicateGroup(draft, id).id;
      });
      if (!saved || !copyId) return null;
      get().selectGroup(copyId);
      return copyId;
    },

    deleteGroup: async (id) => {
      const groups = get().state?.groups ?? [];
      const index = groups.findIndex((group) => group.id === id);
      if (index === -1) return;
      if (!(await mutate((draft) => deleteGroup(draft, id)))) return;
      const remaining = get().state?.groups ?? [];
      const next = remaining[Math.min(index, remaining.length - 1)];
      get().selectGroup(next?.id ?? null);
    },

    moveGroup: async (id, direction) => {
      await mutate((draft) => moveGroup(draft, id, direction));
    },

    setGroupEnabled: async (id, enabled) => {
      await mutate((draft) => setGroupEnabled(draft, id, enabled));
    },

    addSite: async (groupId, site) => {
      await mutate((draft) => addSite(draft, groupId, site));
    },

    removeSite: async (groupId, site) => {
      await mutate((draft) => removeSite(draft, groupId, site));
    },

    addEnvironment: async (groupId, name, baseUrl) => {
      let id = "";
      const saved = await mutate((draft) => {
        id = addEnvironment(draft, groupId, name, baseUrl).id;
      });
      return saved && id ? id : null;
    },

    renameEnvironment: async (groupId, environmentId, name) => {
      await mutate((draft) =>
        renameEnvironment(draft, groupId, environmentId, name),
      );
    },

    deleteEnvironment: async (groupId, environmentId) => {
      await mutate((draft) => deleteEnvironment(draft, groupId, environmentId));
    },

    setActiveEnvironment: async (groupId, environmentId) => {
      await mutate((draft) =>
        setActiveEnvironment(draft, groupId, environmentId),
      );
    },

    setEnvironmentBaseUrl: async (groupId, environmentId, value) => {
      await mutate((draft) =>
        setEnvironmentBaseUrl(draft, groupId, environmentId, value),
      );
    },

    setEnvironmentVariables: async (groupId, environmentId, variables) => {
      await mutate((draft) =>
        setEnvironmentVariables(draft, groupId, environmentId, variables),
      );
    },
  };
});
