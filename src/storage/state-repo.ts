import { browser } from "wxt/browser";
import { migrate, type MigrateResult } from "@/core/migrate";
import { HammockStateSchema, type HammockState } from "@/core/model";

export const STATE_KEY = "hammock:state";
export const CORRUPT_STATE_KEY_PREFIX = `${STATE_KEY}:corrupt-`;

/**
 * Load the stored state and its migration outcome; empty storage yields
 * defaults, corrupt data is backed up and reported as `recovered`.
 */
export async function loadStateWithRecovery(): Promise<MigrateResult> {
  const raw = (await browser.storage.local.get(STATE_KEY))[STATE_KEY];
  const { state, recovered } = migrate(raw);
  if (recovered) {
    // Copy the unreadable value aside, then repair the live key so later
    // loads do not create another copy.
    await browser.storage.local.set({
      [`${CORRUPT_STATE_KEY_PREFIX}${Date.now()}`]: raw,
      [STATE_KEY]: state,
    });
  }
  return { state, recovered };
}

/** Load the stored state; empty storage yields defaults, corrupt data is backed up. */
export async function loadState(): Promise<HammockState> {
  const { state } = await loadStateWithRecovery();
  return state;
}

// Serialise read-modify-write cycles so concurrent updates cannot clobber
// each other.
let updateQueue: Promise<unknown> = Promise.resolve();

/**
 * Apply a mutation to a copy of the stored state, validate the result and
 * persist it. Throws (and writes nothing) when the mutation produces invalid
 * data.
 */
export function updateState(
  fn: (draft: HammockState) => void,
): Promise<HammockState> {
  const pending = updateQueue.then(async () => {
    const draft = structuredClone(await loadState());
    fn(draft);
    const state = HammockStateSchema.parse(draft);
    await browser.storage.local.set({ [STATE_KEY]: state });
    return state;
  });
  updateQueue = pending.catch(() => undefined);
  return pending;
}

/** Notify on state writes from any context. Returns an unsubscribe function. */
export function subscribeState(cb: (state: HammockState) => void): () => void {
  const listener: Parameters<
    typeof browser.storage.onChanged.addListener
  >[0] = (changes, areaName) => {
    if (areaName !== "local") return;
    const change = changes[STATE_KEY];
    if (!change) return;
    cb(migrate(change.newValue).state);
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
