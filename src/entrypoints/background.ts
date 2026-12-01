/**
 * Service worker: script registration (SPEC §2.3), hit counters (SPEC §8.1)
 * and the toolbar badge (SPEC §8.2).
 */

import { browser } from "wxt/browser";

import { migrate } from "@/core/migrate";
import type { HammockState } from "@/core/model";
import { isPortMessage } from "@/runtime/messages";
import { syncContentScripts } from "@/runtime/registration";
import {
  clearTabHits,
  loadTabHits,
  pruneHitTotals,
  queueHit,
  tabIdFromKey,
  totalHits,
} from "@/storage/hits-repo";
import { STATE_KEY, subscribeState } from "@/storage/state-repo";

// DESIGN accents: cobalt for counts, muted for the disabled state.
const BADGE_ACCENT = "#2b59c3";
const BADGE_MUTED = "#8c8b86";

let settingsEnabled: boolean | null = null;

async function readState(): Promise<HammockState> {
  const raw = (await browser.storage.local.get(STATE_KEY))[STATE_KEY];
  return migrate(raw).state;
}

async function enabled(): Promise<boolean> {
  if (settingsEnabled === null) {
    try {
      settingsEnabled = (await readState()).settings.enabled;
    } catch {
      settingsEnabled = true;
    }
  }
  return settingsEnabled;
}

async function updateBadge(tabId: number): Promise<void> {
  try {
    if (!(await enabled())) {
      await browser.action.setBadgeText({ tabId, text: "off" });
      await browser.action.setBadgeBackgroundColor({
        tabId,
        color: BADGE_MUTED,
      });
      return;
    }

    const totals = await loadTabHits(tabId);
    const count = totalHits(totals);
    await browser.action.setBadgeText({
      tabId,
      text: count === 0 ? "" : count > 999 ? "999+" : String(count),
    });
    await browser.action.setBadgeBackgroundColor({
      tabId,
      color: BADGE_ACCENT,
    });
  } catch {
    // The tab may have closed between the query and the update.
  }
}

async function refreshAllBadges(): Promise<void> {
  try {
    const tabs = await browser.tabs.query({});
    await Promise.all(
      tabs.map((tab) =>
        tab.id === undefined ? Promise.resolve() : updateBadge(tab.id),
      ),
    );
  } catch {
    // A transient tabs/action failure must not break the worker.
  }
}

function endpointIds(state: HammockState): Set<string> {
  const ids = new Set<string>();
  for (const group of state.groups) {
    for (const endpoint of group.endpoints) ids.add(endpoint.id);
  }
  return ids;
}

function applyState(state: HammockState): void {
  settingsEnabled = state.settings.enabled;
  void refreshAllBadges();
  void pruneHitTotals(endpointIds(state));
}

export default defineBackground(() => {
  const sync = () => {
    void syncContentScripts();
  };

  const initialize = async () => {
    try {
      applyState(await readState());
    } catch {
      // A corrupt state must not stop registration or the badge.
    }
    sync();
    await refreshAllBadges();
  };

  browser.runtime.onInstalled.addListener(() => {
    sync();
    void initialize();
  });
  browser.runtime.onStartup.addListener(() => {
    sync();
    void initialize();
  });
  browser.permissions.onAdded.addListener(sync);
  browser.permissions.onRemoved.addListener(sync);
  subscribeState((state) => {
    sync();
    applyState(state);
  });

  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== "hammock-tab") return;
    const tabId = port.sender?.tab?.id ?? null;
    if (tabId !== null) void updateBadge(tabId);

    port.onMessage.addListener((message: unknown) => {
      if (!isPortMessage(message)) return;
      queueHit(tabId, message.hit);
    });
  });

  // A new document resets this tab's counters (SPEC §8.1).
  browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status !== "loading") return;
    void clearTabHits(tabId).then(() => updateBadge(tabId));
  });

  // Counter writes (and resets from the UI) refresh the badge.
  browser.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "session") return;
    for (const key of Object.keys(changes)) {
      const tabId = tabIdFromKey(key);
      if (tabId !== null) void updateBadge(tabId);
    }
  });

  initialize();
});
