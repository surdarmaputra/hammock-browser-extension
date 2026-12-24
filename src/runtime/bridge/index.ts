/**
 * ISOLATED-world entry: compile the ruleset for this frame and hand it to the
 * interceptor; forward hit events to the background (SPEC §2.2, §2.4).
 */

import { browser, type Browser } from "wxt/browser";

import { compileRuleset } from "@/core/compile";
import { loadState, subscribeState } from "@/storage/state-repo";
import {
  isBackgroundPortMessage,
  isPageMessage,
  postPageMessage,
  TAB_PORT_NAME,
  type PortMessage,
} from "../messages";

const PORT_RECONNECT_MS = 250;
const MAX_QUEUED_MESSAGES = 200;

let port: Browser.runtime.Port | null = null;
const outbox: PortMessage[] = [];
let logActive = false;

/** Tell the interceptor whether a Log view watches this tab (SPEC §8.3). */
function postLogActive(): void {
  postPageMessage({
    source: "hammock",
    type: "log-active",
    active: logActive,
  });
}

function flushOutbox(): void {
  if (port === null) return;
  while (outbox.length > 0) {
    const message = outbox[0];
    if (message === undefined) break;
    try {
      port.postMessage(message);
    } catch {
      return;
    }
    outbox.shift();
  }
}

function connectPort(): void {
  if (port !== null) return;
  try {
    const connected = browser.runtime.connect({ name: TAB_PORT_NAME });
    port = connected;
    connected.onMessage.addListener((message: unknown) => {
      if (!isBackgroundPortMessage(message)) return;
      if (message.type === "stream-control") {
        postPageMessage({
          source: "hammock",
          type: "stream-control",
          id: message.id,
          action: message.action,
        });
        return;
      }
      logActive = message.active;
      postLogActive();
    });
    connected.onDisconnect.addListener(() => {
      if (port !== connected) return;
      port = null;
      setTimeout(connectPort, PORT_RECONNECT_MS);
    });
    flushOutbox();
  } catch {
    // The extension context was invalidated (reload/update); this content
    // script cannot reach the background any more.
    port = null;
  }
}

function sendToBackground(message: PortMessage): void {
  if (port === null) connectPort();
  if (port === null) {
    outbox.push(message);
    if (outbox.length > MAX_QUEUED_MESSAGES) outbox.shift();
    return;
  }
  try {
    port.postMessage(message);
  } catch {
    port = null;
    outbox.push(message);
    if (outbox.length > MAX_QUEUED_MESSAGES) outbox.shift();
    connectPort();
  }
}

export function startBridge(): void {
  connectPort();

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (!isPageMessage(event.data)) return;
    if (event.data.type === "hit") {
      sendToBackground({ type: "hit", hit: event.data.hit });
      return;
    }
    if (event.data.type === "request") {
      sendToBackground({ type: "request", entry: event.data.entry });
      return;
    }
    if (event.data.type === "stream") {
      sendToBackground({ type: "stream", stream: event.data.stream });
      return;
    }
    if (event.data.type === "stream-end") {
      sendToBackground({ type: "stream-end", id: event.data.id });
    }
  });

  const postRuleset = async () => {
    try {
      const state = await loadState();
      postPageMessage({
        source: "hammock",
        type: "ruleset",
        ruleset: compileRuleset(state, location.href),
      });
    } catch (error) {
      console.warn("Hammock: could not post the ruleset", error);
    }
  };

  // The MAIN-world listener may begin after this script; the follow-up post
  // closes that gap, and is harmless once the interceptor is listening.
  void postRuleset();
  setTimeout(() => void postRuleset(), 0);
  // Close the same listener-start gap for the Log view state.
  postLogActive();
  setTimeout(postLogActive, 0);
  subscribeState(() => void postRuleset());
}
