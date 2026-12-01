import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import {
  createDefaultState,
  createEndpoint,
  createGroup,
} from "@/core/defaults";
import type { HammockState } from "@/core/model";
import {
  CORRUPT_STATE_KEY_PREFIX,
  STATE_KEY,
  loadState,
  subscribeState,
  updateState,
} from "./state-repo";

function validState(): HammockState {
  const state = createDefaultState();
  const group = createGroup("Payments");
  group.endpoints.push(createEndpoint({ url: "/api/pay", method: "GET" }));
  state.groups.push(group);
  return state;
}

describe("state repository", () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it("returns defaults when storage is empty", async () => {
    await expect(loadState()).resolves.toEqual(createDefaultState());

    const stored = await fakeBrowser.storage.local.get(null);
    expect(Object.keys(stored)).toEqual([]);
  });

  it("copies corrupt data aside and returns defaults", async () => {
    const corrupt = {
      schemaVersion: 1,
      settings: { enabled: "not-a-boolean" },
      globalVariables: [],
      groups: [],
    };
    await fakeBrowser.storage.local.set({ [STATE_KEY]: corrupt });

    await expect(loadState()).resolves.toEqual(createDefaultState());

    const stored = await fakeBrowser.storage.local.get(null);
    const corruptKeys = Object.keys(stored).filter((key) =>
      key.startsWith(CORRUPT_STATE_KEY_PREFIX),
    );
    expect(corruptKeys).toHaveLength(1);
    expect(corruptKeys[0]!).toMatch(/^hammock:state:corrupt-\d+$/);
    expect(stored[corruptKeys[0]!]).toEqual(corrupt);

    await expect(loadState()).resolves.toEqual(createDefaultState());
    const afterSecondLoad = await fakeBrowser.storage.local.get(null);
    expect(
      Object.keys(afterSecondLoad).filter((key) =>
        key.startsWith(CORRUPT_STATE_KEY_PREFIX),
      ),
    ).toHaveLength(1);
  });

  it("applies a mutation and persists the validated state", async () => {
    const seeded = validState();
    await fakeBrowser.storage.local.set({ [STATE_KEY]: seeded });

    const updated = await updateState((draft) => {
      draft.groups[0]!.name = "Renamed";
      draft.settings.logLevel = "verbose";
    });

    expect(updated.groups[0]!.name).toBe("Renamed");
    await expect(loadState()).resolves.toEqual(updated);
  });

  it("throws and writes nothing when the mutation breaks the schema", async () => {
    const seeded = validState();
    await fakeBrowser.storage.local.set({ [STATE_KEY]: seeded });

    await expect(
      updateState((draft) => {
        draft.groups[0]!.endpoints[0]!.activeVariantId = "missing";
      }),
    ).rejects.toThrow();

    const stored = await fakeBrowser.storage.local.get(STATE_KEY);
    expect(stored[STATE_KEY]!).toEqual(seeded);

    await expect(
      updateState((draft) => {
        draft.settings.logLevel = "off";
      }),
    ).resolves.toMatchObject({ settings: { logLevel: "off" } });
  });

  it("serialises concurrent updates", async () => {
    const state = createDefaultState();
    state.groups.push(createGroup("Start"));
    await fakeBrowser.storage.local.set({ [STATE_KEY]: state });

    await Promise.all([
      updateState((draft) => {
        draft.groups[0]!.name += "-a";
      }),
      updateState((draft) => {
        draft.groups[0]!.name += "-b";
      }),
    ]);

    await expect(loadState()).resolves.toMatchObject({
      groups: [{ name: "Start-a-b" }],
    });
  });

  it("notifies subscribers about external writes until unsubscribed", async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeState(listener);

    const next = validState();
    next.settings.logLevel = "verbose";
    await fakeBrowser.storage.local.set({ [STATE_KEY]: next });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]![0]).toEqual(next);

    await fakeBrowser.storage.local.set({ "hammock:hits": { total: 1 } });
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    await fakeBrowser.storage.local.set({
      [STATE_KEY]: createDefaultState(),
    });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
