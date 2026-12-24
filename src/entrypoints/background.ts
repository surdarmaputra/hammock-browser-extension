/**
 * Service worker: script registration (SPEC §2.3), hit counters (SPEC §8.1)
 * and the toolbar badge (SPEC §8.2).
 */

import { browser, type Browser } from "wxt/browser";

import { migrate } from "@/core/migrate";
import type { HammockState } from "@/core/model";
import { handleAgentAlarm, startAgentClient } from "@/runtime/agent/client";
import {
  isLogControlMessage,
  isPortMessage,
  isRequestLogEntry,
  isStreamControlMessage,
  REQUEST_LOG_LIMIT,
  tabLogKey,
  type BackgroundPortMessage,
  type RequestLogEntry,
} from "@/runtime/messages";
import { syncContentScripts } from "@/runtime/registration";
import {
  clearTabHits,
  loadTabHits,
  pruneHitTotals,
  queueHit,
  tabIdFromKey,
  totalHits,
} from "@/storage/hits-repo";
import {
  putStream,
  removeDocumentStreams,
  removeStream,
} from "@/storage/streams-repo";
import { STATE_KEY, subscribeState } from "@/storage/state-repo";

// DESIGN accents: cobalt for counts, muted for the disabled state.
const BADGE_ACCENT = "#2b59c3";
const BADGE_MUTED = "#8c8b86";

let settingsEnabled: boolean | null = null;

/** Live `hammock-tab` ports per tab, for the Log view watch signal. */
const tabPorts = new Map<number, Set<Browser.runtime.Port>>();
/** Tabs with a Log view open; unmatched requests are captured only there. */
const watchedTabs = new Set<number>();

/** Serialise log reads/writes so appends cannot race each other. */
let logQueue: Promise<unknown> = Promise.resolve();

function enqueueLog<T>(operation: () => Promise<T>): Promise<T> {
  const next = logQueue.then(operation, operation);
  logQueue = next.catch(() => undefined);
  return next;
}

function appendRequestLog(tabId: number, entry: RequestLogEntry): void {
  void enqueueLog(async () => {
    const key = tabLogKey(tabId);
    const raw = (await browser.storage.session.get(key))[key];
    const entries = Array.isArray(raw) ? raw.filter(isRequestLogEntry) : [];
    entries.push(entry);
    if (entries.length > REQUEST_LOG_LIMIT) {
      entries.splice(0, entries.length - REQUEST_LOG_LIMIT);
    }
    await writeRequestLog(key, entries);
  }).catch(() => undefined);
}

/**
 * Keep the newest entries when session storage rejects a write for quota:
 * large captured bodies can fill the 10 MB session budget before the
 * 200-entry cap.
 */
async function writeRequestLog(
  key: string,
  entries: RequestLogEntry[],
): Promise<void> {
  let next = entries;
  for (;;) {
    try {
      await browser.storage.session.set({ [key]: next });
      return;
    } catch {
      if (next.length <= 1) return;
      next = next.slice(Math.ceil(next.length / 2));
    }
  }
}

function clearRequestLog(tabId: number): Promise<void> {
  return enqueueLog(() =>
    browser.storage.session.remove(tabLogKey(tabId)),
  ).catch(() => undefined);
}

function broadcast(tabId: number, message: BackgroundPortMessage): void {
  for (const port of tabPorts.get(tabId) ?? []) {
    try {
      port.postMessage(message);
    } catch {
      // The port closed between the lookup and the post.
    }
  }
}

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

  // The toolbar icon opens the side panel (SPEC §10).
  void browser.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch(() => undefined);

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
  browser.alarms.onAlarm.addListener(handleAgentAlarm);
  startAgentClient();
  subscribeState((state) => {
    sync();
    applyState(state);
  });

  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== "hammock-tab") return;
    const tabId = port.sender?.tab?.id ?? null;
    const documentId = port.sender?.documentId ?? "";

    if (tabId !== null) {
      const ports = tabPorts.get(tabId) ?? new Set<Browser.runtime.Port>();
      ports.add(port);
      tabPorts.set(tabId, ports);
      port.onDisconnect.addListener(() => {
        ports.delete(port);
        if (ports.size === 0) tabPorts.delete(tabId);
        removeDocumentStreams(documentId);
      });
      try {
        port.postMessage({ type: "log", active: watchedTabs.has(tabId) });
      } catch {
        // A port that closes immediately still hits onDisconnect.
      }
      void updateBadge(tabId);
    }

    port.onMessage.addListener((message: unknown) => {
      if (!isPortMessage(message)) return;
      if (message.type === "hit") {
        queueHit(tabId, message.hit);
        return;
      }
      if (tabId === null) return;
      switch (message.type) {
        case "request":
          appendRequestLog(tabId, message.entry);
          return;
        case "stream":
          putStream({ ...message.stream, tabId, documentId });
          return;
        case "stream-end":
          removeStream(message.id);
      }
    });
  });

  // The Log view tells the background which tab it watches (SPEC §8.3).
  browser.runtime.onMessage.addListener((message: unknown) => {
    if (isStreamControlMessage(message)) {
      const { tabId, id, action } = message;
      broadcast(tabId, { type: "stream-control", id, action });
      return;
    }
    if (!isLogControlMessage(message)) return;
    if (message.type === "hammock:log-clear") {
      void clearRequestLog(message.tabId);
      return;
    }
    if (message.active) watchedTabs.add(message.tabId);
    else watchedTabs.delete(message.tabId);
    broadcast(message.tabId, { type: "log", active: message.active });
  });

  // A new document resets this tab's counters (SPEC §8.1).
  browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status !== "loading") return;
    void clearTabHits(tabId).then(() => updateBadge(tabId));
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    watchedTabs.delete(tabId);
    tabPorts.delete(tabId);
    void clearRequestLog(tabId);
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
