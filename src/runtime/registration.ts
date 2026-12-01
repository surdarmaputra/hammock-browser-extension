/**
 * Content script registration (SPEC §2.3). Runs in the service worker only.
 */

import { browser } from "wxt/browser";
import { migrate } from "@/core/migrate";
import type { HammockState } from "@/core/model";
import { STATE_KEY } from "@/storage/state-repo";

export const INTERCEPTOR_SCRIPT_ID = "hammock-interceptor";
export const BRIDGE_SCRIPT_ID = "hammock-bridge";

const CONTENT_SCRIPTS = [
  {
    id: INTERCEPTOR_SCRIPT_ID,
    js: ["content-scripts/interceptor.js"],
    world: "MAIN" as const,
  },
  {
    id: BRIDGE_SCRIPT_ID,
    js: ["content-scripts/bridge.js"],
  },
];

let queue: Promise<void> = Promise.resolve();
let appliedMatches: string | null = null;

/**
 * Re-sync the runtime content scripts with the stored state. Serialised so
 * concurrent triggers cannot interleave unregister/register calls.
 */
export function syncContentScripts(): Promise<void> {
  const next = queue.then(runSync);
  queue = next.catch(() => undefined);
  return next;
}

async function runSync(): Promise<void> {
  const state = await readState();
  const matches = await grantedSites(state);

  // Endpoint edits do not change where the scripts run; skip that churn.
  const signature = JSON.stringify(matches);
  if (signature === appliedMatches) return;

  const registered = await browser.scripting.getRegisteredContentScripts();
  const owned = registered
    .map((script) => script.id)
    .filter((id) => CONTENT_SCRIPTS.some((script) => script.id === id));
  if (owned.length > 0) {
    await browser.scripting.unregisterContentScripts({ ids: owned });
  }

  if (matches.length > 0) {
    await browser.scripting.registerContentScripts(
      CONTENT_SCRIPTS.map((script) => ({
        ...script,
        matches,
        runAt: "document_start" as const,
        allFrames: true,
        persistAcrossSessions: true,
      })),
    );
  }
  appliedMatches = signature;
}

/**
 * Read the state without `loadState`'s corrupt-data repair: registration must
 * never rewrite storage, or the UI would miss the recovery notice.
 */
async function readState(): Promise<HammockState> {
  const raw = (await browser.storage.local.get(STATE_KEY))[STATE_KEY];
  return migrate(raw).state;
}

/** Sites of enabled groups that this extension may inject into. */
async function grantedSites(state: HammockState): Promise<string[]> {
  const sites = new Set<string>();
  for (const group of state.groups) {
    if (!group.enabled) continue;
    for (const site of group.sites) {
      if (site !== "") sites.add(site);
    }
  }

  const granted = await Promise.all(
    [...sites].map(async (site) => {
      try {
        return (await browser.permissions.contains({ origins: [site] }))
          ? site
          : null;
      } catch {
        // A malformed pattern in stored state must never break registration.
        return null;
      }
    }),
  );
  return granted.filter((site): site is string => site !== null);
}
