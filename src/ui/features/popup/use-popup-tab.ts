import { useEffect, useState } from "react";
import { browser } from "wxt/browser";

export interface PopupTabState {
  status: "loading" | "ready" | "unavailable";
  /** `null` when the popup was opened without an active tab. */
  tabId: number | null;
  windowId: number | null;
  /** The page URL the popup lists groups for; `null` when unreadable. */
  url: string | null;
  error: string | null;
}

const LOADING: PopupTabState = {
  status: "loading",
  tabId: null,
  windowId: null,
  url: null,
  error: null,
};

/**
 * Resolve the tab the popup describes. `popup.html?tab=<id>` overrides the
 * active tab (E2E and pop-out, SPEC §10).
 */
export function usePopupTab(): PopupTabState {
  const [tab, setTab] = useState<PopupTabState>(LOADING);

  useEffect(() => {
    let active = true;

    const resolveTab = async (): Promise<PopupTabState> => {
      const requested = new URLSearchParams(window.location.search).get("tab");
      const requestedId =
        requested !== null && /^\d+$/.test(requested)
          ? Number(requested)
          : null;

      const resolved =
        requestedId === null
          ? (await browser.tabs.query({ active: true, currentWindow: true }))[0]
          : await browser.tabs.get(requestedId);

      if (!resolved) {
        return {
          ...LOADING,
          status: "unavailable",
          tabId: requestedId,
          error: "No active tab.",
        };
      }

      return {
        status: "ready",
        tabId: resolved.id ?? requestedId,
        windowId: resolved.windowId ?? null,
        url: resolved.url ?? null,
        error: null,
      };
    };

    resolveTab()
      .then((next) => {
        if (active) setTab(next);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setTab({
          ...LOADING,
          status: "unavailable",
          error: error instanceof Error ? error.message : String(error),
        });
      });

    return () => {
      active = false;
    };
  }, []);

  return tab;
}
