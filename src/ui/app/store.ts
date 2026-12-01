import { nanoid } from "nanoid";
import { create } from "zustand";
import { browser } from "wxt/browser";

import { createGroup as createGroupModel } from "@/core/defaults";
import type {
  ConditionGroup,
  Environment,
  Group,
  HammockState,
  Variable,
} from "@/core/model";
import {
  loadStateWithRecovery,
  subscribeState,
  updateState,
} from "@/storage/state-repo";

/** Session-only selection: UI state, not part of the synced document. */
export const SELECTED_GROUP_KEY = "hammock:ui:selected-group";

export const BASE_URL_KEY = "baseUrl";
export const DEFAULT_BASE_URL = "http://localhost:3000";
export const DEFAULT_SITE = "http://localhost/*";
/** Fallback name for a group created without one. */
export const DEFAULT_GROUP_NAME = "Untitled group";

export type GroupDirection = "up" | "down";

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

function buildGroup(name: string): Group {
  const group = createGroupModel(name);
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

  const findEnvironment = (
    group: Group | undefined,
    environmentId: string,
  ): Environment | undefined =>
    group?.environments.find((environment) => environment.id === environmentId);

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
      await mutate((draft) => {
        draft.settings.enabled = enabled;
      });
    },

    createGroup: async (name) => {
      const group = buildGroup(name.trim() || DEFAULT_GROUP_NAME);
      if (!(await mutate((draft) => void draft.groups.push(group)))) {
        return null;
      }
      get().selectGroup(group.id);
      return group.id;
    },

    renameGroup: async (id, name) => {
      const next = name.trim();
      if (!next) return;
      await mutate((draft) => {
        const group = draft.groups.find((candidate) => candidate.id === id);
        if (!group || group.name === next) return;
        group.name = next;
        group.updatedAt = Date.now();
      });
    },

    duplicateGroup: async (id) => {
      const source = get().state?.groups.find((group) => group.id === id);
      if (!source) return null;
      const copy = cloneGroup(source);
      if (!(await mutate((draft) => void draft.groups.push(copy)))) {
        return null;
      }
      get().selectGroup(copy.id);
      return copy.id;
    },

    deleteGroup: async (id) => {
      const groups = get().state?.groups ?? [];
      const index = groups.findIndex((group) => group.id === id);
      if (index === -1) return;
      if (!(await mutate((draft) => void draft.groups.splice(index, 1)))) {
        return;
      }
      const remaining = get().state?.groups ?? [];
      const next = remaining[Math.min(index, remaining.length - 1)];
      get().selectGroup(next?.id ?? null);
    },

    moveGroup: async (id, direction) => {
      await mutate((draft) => {
        const index = draft.groups.findIndex((group) => group.id === id);
        if (index === -1) return;
        const target = direction === "up" ? index - 1 : index + 1;
        if (target < 0 || target >= draft.groups.length) return;
        const [group] = draft.groups.splice(index, 1);
        if (group) draft.groups.splice(target, 0, group);
      });
    },

    setGroupEnabled: async (id, enabled) => {
      await mutate((draft) => {
        const group = draft.groups.find((candidate) => candidate.id === id);
        if (!group) return;
        group.enabled = enabled;
        group.updatedAt = Date.now();
      });
    },

    addSite: async (groupId, site) => {
      await mutate((draft) => {
        const group = draft.groups.find(
          (candidate) => candidate.id === groupId,
        );
        if (!group || group.sites.includes(site)) return;
        group.sites.push(site);
        group.updatedAt = Date.now();
      });
    },

    removeSite: async (groupId, site) => {
      await mutate((draft) => {
        const group = draft.groups.find(
          (candidate) => candidate.id === groupId,
        );
        if (!group) return;
        group.sites = group.sites.filter((candidate) => candidate !== site);
        group.updatedAt = Date.now();
      });
    },

    addEnvironment: async (groupId, name, baseUrl) => {
      const environment = buildEnvironment(
        name.trim() || "Environment",
        baseUrl,
      );
      let added = false;
      await mutate((draft) => {
        const group = draft.groups.find(
          (candidate) => candidate.id === groupId,
        );
        if (!group) return;
        group.environments.push(environment);
        group.activeEnvironmentId = environment.id;
        group.updatedAt = Date.now();
        added = true;
      });
      return added ? environment.id : null;
    },

    renameEnvironment: async (groupId, environmentId, name) => {
      const next = name.trim();
      if (!next) return;
      await mutate((draft) => {
        const group = draft.groups.find(
          (candidate) => candidate.id === groupId,
        );
        const environment = findEnvironment(group, environmentId);
        if (!group || !environment || environment.name === next) return;
        environment.name = next;
        group.updatedAt = Date.now();
      });
    },

    deleteEnvironment: async (groupId, environmentId) => {
      await mutate((draft) => {
        const group = draft.groups.find(
          (candidate) => candidate.id === groupId,
        );
        if (!group) return;
        const index = group.environments.findIndex(
          (environment) => environment.id === environmentId,
        );
        if (index === -1) return;
        group.environments.splice(index, 1);
        if (group.activeEnvironmentId === environmentId) {
          group.activeEnvironmentId = group.environments[0]?.id ?? null;
        }
        group.updatedAt = Date.now();
      });
    },

    setActiveEnvironment: async (groupId, environmentId) => {
      await mutate((draft) => {
        const group = draft.groups.find(
          (candidate) => candidate.id === groupId,
        );
        if (
          !group ||
          !group.environments.some(
            (environment) => environment.id === environmentId,
          )
        ) {
          return;
        }
        group.activeEnvironmentId = environmentId;
      });
    },

    setEnvironmentBaseUrl: async (groupId, environmentId, value) => {
      const next = value.trim();
      await mutate((draft) => {
        const group = draft.groups.find(
          (candidate) => candidate.id === groupId,
        );
        const environment = findEnvironment(group, environmentId);
        if (!environment) return;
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
        } else {
          environment.variables.push({
            id: nanoid(),
            key: BASE_URL_KEY,
            value: next,
            enabled: true,
          });
        }
      });
    },

    setEnvironmentVariables: async (groupId, environmentId, variables) => {
      await mutate((draft) => {
        const group = draft.groups.find(
          (candidate) => candidate.id === groupId,
        );
        const environment = findEnvironment(group, environmentId);
        if (!environment) return;
        environment.variables = [
          ...environment.variables.filter(
            (variable) => variable.key === BASE_URL_KEY,
          ),
          ...variables.filter((variable) => variable.key !== BASE_URL_KEY),
        ];
      });
    },
  };
});
