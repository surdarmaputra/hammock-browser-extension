/**
 * WebSocket client that connects the service worker to `hammock-mcp`
 * (SPEC §12.3). The extension cannot listen on a port, so it dials the local
 * server, answers its requests and keeps the MV3 worker alive with pings.
 */

import { browser, type Browser } from "wxt/browser";

import {
  AGENT_PROTOCOL_VERSION,
  AGENT_WS_PATH,
  ServerMessageSchema,
  type ExtensionMessage,
} from "@/core/agent/protocol";
import type { AgentSettings, AgentStatus } from "@/core/agent/settings";
import {
  loadAgentSettings,
  subscribeAgentSettings,
  writeAgentStatus,
} from "@/storage/agent-repo";
import { dispatchAgentRequest } from "./dispatch";

const PING_INTERVAL_MS = 20_000;
const RETRY_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 30_000] as const;
const RECONNECT_PERIOD_MINUTES = 0.5;

/** Alarm that wakes a suspended worker while the server is unreachable. */
export const RECONNECT_ALARM = "hammock-agent-reconnect";

interface Connection {
  ws: WebSocket;
  ping: number | null;
}

let started = false;
let settings: AgentSettings | null = null;
let connection: Connection | null = null;
let retryTimer: number | null = null;
let attempt = 0;

function makeStatus(
  state: AgentStatus["state"],
  port: number,
  error?: string,
): AgentStatus {
  return {
    state,
    port,
    updatedAt: Date.now(),
    ...(error === undefined ? {} : { error }),
  };
}

function record(status: AgentStatus): void {
  void writeAgentStatus(status).catch(() => undefined);
}

function clearRetryTimer(): void {
  if (retryTimer === null) return;
  self.clearTimeout(retryTimer);
  retryTimer = null;
}

function clearReconnectAlarm(): Promise<void> {
  return browser.alarms.clear(RECONNECT_ALARM).then(
    () => undefined,
    () => undefined,
  );
}

async function ensureReconnectAlarm(): Promise<void> {
  try {
    if (await browser.alarms.get(RECONNECT_ALARM)) return;
    await browser.alarms.create(RECONNECT_ALARM, {
      periodInMinutes: RECONNECT_PERIOD_MINUTES,
    });
  } catch {
    // An unusable alarms API must not break the connection itself.
  }
}

function disconnect(): void {
  const current = connection;
  connection = null;
  if (current === null) return;

  self.clearInterval(current.ping ?? undefined);
  current.ws.onopen = null;
  current.ws.onmessage = null;
  current.ws.onclose = null;
  current.ws.onerror = null;
  try {
    current.ws.close();
  } catch {
    // A socket that is already closed is fine.
  }
}

function send(ws: WebSocket, message: ExtensionMessage): void {
  if (ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(message));
  } catch {
    // The close handler schedules the retry.
  }
}

async function answerRequest(
  current: Connection,
  data: unknown,
): Promise<void> {
  if (typeof data !== "string") return;

  let raw: unknown;
  try {
    raw = JSON.parse(data);
  } catch {
    return;
  }

  const parsed = ServerMessageSchema.safeParse(raw);
  if (!parsed.success || parsed.data.type !== "request") return;

  const { id, method, params } = parsed.data;
  const response = await dispatchAgentRequest(method, params);
  if (connection !== current) return;

  if (response.ok) {
    send(current.ws, {
      type: "response",
      id,
      ok: true,
      result: response.result,
    });
  } else {
    send(current.ws, {
      type: "response",
      id,
      ok: false,
      error: response.error,
    });
  }
}

function scheduleRetry(port: number, error: string): void {
  clearRetryTimer();
  if (settings === null || !settings.enabled || settings.port !== port) return;

  const index = Math.min(attempt, RETRY_DELAYS_MS.length - 1);
  const delay = RETRY_DELAYS_MS[index] ?? RETRY_DELAYS_MS[0];
  attempt += 1;

  record(makeStatus("connecting", port, error));
  void ensureReconnectAlarm();

  retryTimer = self.setTimeout(() => {
    retryTimer = null;
    const desired = settings;
    if (desired === null || !desired.enabled || desired.port !== port) return;
    open(desired);
  }, delay);
}

function open(next: AgentSettings): void {
  disconnect();
  clearRetryTimer();

  const port = next.port;
  record(makeStatus("connecting", port));

  let ws: WebSocket;
  try {
    ws = new WebSocket(`ws://127.0.0.1:${port}${AGENT_WS_PATH}`);
  } catch (error) {
    scheduleRetry(port, error instanceof Error ? error.message : String(error));
    return;
  }

  const current: Connection = { ws, ping: null };
  connection = current;

  ws.onopen = () => {
    if (connection !== current) return;
    attempt = 0;
    void clearReconnectAlarm();
    send(ws, {
      type: "hello",
      protocolVersion: AGENT_PROTOCOL_VERSION,
      extensionVersion: browser.runtime.getManifest().version,
    });
    current.ping = self.setInterval(() => {
      send(ws, { type: "ping" });
    }, PING_INTERVAL_MS);
    record(makeStatus("connected", port));
  };

  ws.onmessage = (event: MessageEvent) => {
    void answerRequest(current, event.data);
  };

  ws.onclose = (event: CloseEvent) => {
    if (connection !== current) return;
    connection = null;
    self.clearInterval(current.ping ?? undefined);
    if (settings === null || !settings.enabled || settings.port !== port) {
      return;
    }
    scheduleRetry(port, event.reason || "Connection closed");
  };

  ws.onerror = () => {
    // WebSocket errors are always followed by a close event.
  };
}

function applySettings(next: AgentSettings): void {
  const previous = settings;
  settings = next;

  if (!next.enabled) {
    attempt = 0;
    clearRetryTimer();
    disconnect();
    void clearReconnectAlarm();
    record(makeStatus("off", next.port));
    return;
  }

  // Same target already connected or retrying; nothing to do.
  if (
    previous !== null &&
    previous.enabled &&
    previous.port === next.port &&
    (connection !== null || retryTimer !== null)
  ) {
    return;
  }

  attempt = 0;
  open(next);
}

/**
 * Start the agent client in the service worker: load settings, react to
 * enable/disable/port changes and connect while enabled. Idempotent per
 * worker lifetime; never throws.
 */
export function startAgentClient(): void {
  if (started) return;
  started = true;

  subscribeAgentSettings(applySettings);
  void loadAgentSettings()
    .then((loaded) => {
      if (settings === null) applySettings(loaded);
    })
    .catch(() => undefined);
}

/**
 * Retried connection for the reconnect alarm: a suspended worker wakes, loads
 * its settings and dials the server again.
 */
export function handleAgentAlarm(alarm: Browser.alarms.Alarm): void {
  if (alarm.name !== RECONNECT_ALARM) return;

  void (async () => {
    try {
      if (settings === null) settings = await loadAgentSettings();
      const desired = settings;
      if (desired === null) return;
      if (!desired.enabled) {
        await clearReconnectAlarm();
        return;
      }
      if (connection !== null && connection.ws.readyState === WebSocket.OPEN) {
        return;
      }
      open(desired);
    } catch {
      // A wake-up retry must never reject out of the worker.
    }
  })();
}
