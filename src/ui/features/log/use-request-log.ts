/**
 * Session request log for one tab (SPEC §8.3): resolve the tab the Log view
 * describes, read `session:hammock:log:<tabId>` and keep the background's
 * unmatched-request capture enabled while the view is open.
 */

import { useCallback, useEffect, useState } from "react";
import { browser } from "wxt/browser";

import {
  isRequestLogEntry,
  tabLogKey,
  type LogControlMessage,
  type RequestLogEntry,
} from "@/runtime/messages";

export type LogStatus = "loading" | "ready" | "unavailable";

export interface RequestLogState {
  status: LogStatus;
  tabId: number | null;
  entries: RequestLogEntry[];
  /** Why no tab could be resolved, when `status` is `unavailable`. */
  message: string | null;
  clear: () => void;
}

const NO_TAB_MESSAGE =
  "Open the Hammock side panel on the page whose requests you want to log.";

export function parseLogEntries(raw: unknown): RequestLogEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRequestLogEntry);
}

function requestedTabId(): number | null {
  const requested = new URLSearchParams(window.location.search).get("tab");
  return requested !== null && /^\d+$/.test(requested)
    ? Number(requested)
    : null;
}

interface ResolvedTab {
  status: LogStatus;
  tabId: number | null;
  message: string | null;
}

async function resolveTab(): Promise<ResolvedTab> {
  const requested = requestedTabId();
  try {
    if (requested !== null) {
      const tab = await browser.tabs.get(requested);
      return tab.id === undefined
        ? { status: "unavailable", tabId: requested, message: NO_TAB_MESSAGE }
        : { status: "ready", tabId: tab.id, message: null };
    }

    const [active] = await browser.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (active?.id === undefined) {
      return { status: "unavailable", tabId: null, message: NO_TAB_MESSAGE };
    }
    // The dashboard is itself a tab; a Log view there has no page to read.
    if (active.url?.startsWith("chrome-extension://")) {
      return { status: "unavailable", tabId: null, message: NO_TAB_MESSAGE };
    }
    return { status: "ready", tabId: active.id, message: null };
  } catch {
    return { status: "unavailable", tabId: null, message: NO_TAB_MESSAGE };
  }
}

function sendControl(message: LogControlMessage): void {
  // The background may be gone during an extension reload.
  void browser.runtime.sendMessage(message).catch(() => undefined);
}

export function useRequestLog(): RequestLogState {
  const [tab, setTab] = useState<ResolvedTab>({
    status: "loading",
    tabId: null,
    message: null,
  });
  const [entries, setEntries] = useState<RequestLogEntry[]>([]);

  useEffect(() => {
    let active = true;
    void resolveTab().then((next) => {
      if (active) setTab(next);
    });
    return () => {
      active = false;
    };
  }, []);

  // The side panel is per window: follow the active tab unless pinned by `?tab`.
  useEffect(() => {
    if (requestedTabId() !== null) return;
    const listener = () => {
      void resolveTab().then(setTab);
    };
    browser.tabs.onActivated.addListener(listener);
    return () => browser.tabs.onActivated.removeListener(listener);
  }, []);

  const tabId = tab.tabId;

  useEffect(() => {
    if (tabId === null) return;
    let active = true;
    setEntries([]);
    const key = tabLogKey(tabId);

    const apply = (raw: unknown) => {
      if (active) setEntries(parseLogEntries(raw));
    };

    void browser.storage.session.get(key).then(
      (stored) => apply(stored[key]),
      () => apply(undefined),
    );

    const listener: Parameters<
      typeof browser.storage.onChanged.addListener
    >[0] = (changes, areaName) => {
      if (areaName !== "session") return;
      if (changes[key]) apply(changes[key].newValue);
    };
    browser.storage.onChanged.addListener(listener);

    const watch = () =>
      sendControl({ type: "hammock:log-watch", tabId, active: true });
    const unwatch = () =>
      sendControl({ type: "hammock:log-watch", tabId, active: false });
    watch();
    window.addEventListener("pagehide", unwatch);

    return () => {
      active = false;
      browser.storage.onChanged.removeListener(listener);
      window.removeEventListener("pagehide", unwatch);
      unwatch();
    };
  }, [tabId]);

  const clear = useCallback(() => {
    if (tabId === null) return;
    setEntries([]);
    sendControl({ type: "hammock:log-clear", tabId });
  }, [tabId]);

  return {
    status: tab.status,
    tabId,
    entries,
    message: tab.message,
    clear,
  };
}
