/**
 * Page <-> bridge and bridge <-> background messages (SPEC §2.4), plus the
 * request-log entry and its storage key (SPEC §8.3).
 */

import type { CompiledRuleset } from "@/core/compile";

export const MESSAGE_SOURCE = "hammock";
export const TAB_PORT_NAME = "hammock-tab";
export const TAB_LOG_PREFIX = "hammock:log:";
/** Newest last; older entries are dropped (SPEC §8.3). */
export const REQUEST_LOG_LIMIT = 200;
/** Request bodies are text only, truncated to 64 KB (SPEC §8.3). */
export const REQUEST_BODY_LIMIT = 64 * 1024;
/** Response bodies are text only, truncated to 1 MB (SPEC §8.3). */
export const RESPONSE_BODY_LIMIT = 1024 * 1024;

export type RequestLogOutcome = "mocked" | "passthrough" | "unmatched";

/** One request the page made (SPEC §8.3). */
export interface RequestLogEntry {
  id: string;
  /** Epoch ms when the request started. */
  at: number;
  method: string;
  url: string;
  requestHeaders: Record<string, string>;
  requestBody: string | null;
  outcome: RequestLogOutcome;
  groupId: string | null;
  endpointId: string | null;
  variantId: string | null;
  status: number | null;
  responseHeaders: Record<string, string>;
  responseBody: string | null;
  /**
   * Real NDJSON responses read by `fetch` only: ms from the response headers
   * to each non-blank line, so a mock can replay the timing.
   */
  lineOffsetsMs?: number[];
  durationMs: number;
}

export interface HitEvent {
  groupId: string;
  endpointId: string;
  variantId: string;
  method: string;
  url: string;
  /** `null` for failure variants. */
  status: number | null;
  durationMs: number;
  /** Epoch ms. */
  at: number;
}

/** An NDJSON mock that is still open in a page (SPEC §7.4). */
export interface OpenStream {
  id: string;
  endpointId: string;
  method: string;
  url: string;
  /** Lines sent so far. */
  sent: number;
  total: number;
  paused: boolean;
}

const STREAM_ACTIONS = ["pause", "resume", "next", "finish", "drop"] as const;
export type StreamAction = (typeof STREAM_ACTIONS)[number];

export type PageMessage =
  | {
      source: typeof MESSAGE_SOURCE;
      type: "ruleset";
      ruleset: CompiledRuleset;
    }
  | { source: typeof MESSAGE_SOURCE; type: "hit"; hit: HitEvent }
  | { source: typeof MESSAGE_SOURCE; type: "request"; entry: RequestLogEntry }
  | { source: typeof MESSAGE_SOURCE; type: "log-active"; active: boolean }
  | { source: typeof MESSAGE_SOURCE; type: "stream"; stream: OpenStream }
  | { source: typeof MESSAGE_SOURCE; type: "stream-end"; id: string }
  | {
      source: typeof MESSAGE_SOURCE;
      type: "stream-control";
      id: string;
      action: StreamAction;
    };

/** Interceptor and bridge -> background. */
export type PortMessage =
  | { type: "hit"; hit: HitEvent }
  | { type: "request"; entry: RequestLogEntry }
  | { type: "stream"; stream: OpenStream }
  | { type: "stream-end"; id: string };

/**
 * Background -> bridge: whether a Log view watches this tab (SPEC §8.3), or
 * an action for an open stream (SPEC §7.4).
 */
export type BackgroundPortMessage =
  | { type: "log"; active: boolean }
  | { type: "stream-control"; id: string; action: StreamAction };

/** Extension UI -> background: act on an open stream (SPEC §7.4). */
export interface StreamControlMessage {
  type: "hammock:stream-control";
  tabId: number;
  id: string;
  action: StreamAction;
}

/** Extension UI -> background: start/stop watching, or clear the log. */
export type LogControlMessage =
  | { type: "hammock:log-watch"; tabId: number; active: boolean }
  | { type: "hammock:log-clear"; tabId: number };

export function tabLogKey(tabId: number): string {
  return `${TAB_LOG_PREFIX}${tabId}`;
}

function isHitEvent(value: unknown): value is HitEvent {
  if (typeof value !== "object" || value === null) return false;
  const hit = value as Partial<HitEvent>;
  return (
    typeof hit.groupId === "string" &&
    typeof hit.endpointId === "string" &&
    typeof hit.variantId === "string" &&
    typeof hit.method === "string" &&
    typeof hit.url === "string" &&
    (hit.status === null || typeof hit.status === "number") &&
    typeof hit.durationMs === "number" &&
    typeof hit.at === "number"
  );
}

export function isOpenStream(value: unknown): value is OpenStream {
  if (typeof value !== "object" || value === null) return false;
  const stream = value as Partial<OpenStream>;
  return (
    typeof stream.id === "string" &&
    typeof stream.endpointId === "string" &&
    typeof stream.method === "string" &&
    typeof stream.url === "string" &&
    typeof stream.sent === "number" &&
    typeof stream.total === "number" &&
    typeof stream.paused === "boolean"
  );
}

function isStreamAction(value: unknown): value is StreamAction {
  return (STREAM_ACTIONS as readonly unknown[]).includes(value);
}

function isStringRecord(value: unknown): value is Record<string, string> {
  if (typeof value !== "object" || value === null) return false;
  return Object.values(value).every((item) => typeof item === "string");
}

function isNullableId(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

export function isRequestLogEntry(value: unknown): value is RequestLogEntry {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Partial<RequestLogEntry>;
  return (
    typeof entry.id === "string" &&
    typeof entry.at === "number" &&
    typeof entry.method === "string" &&
    typeof entry.url === "string" &&
    isStringRecord(entry.requestHeaders) &&
    isNullableId(entry.requestBody) &&
    (entry.outcome === "mocked" ||
      entry.outcome === "passthrough" ||
      entry.outcome === "unmatched") &&
    isNullableId(entry.groupId) &&
    isNullableId(entry.endpointId) &&
    isNullableId(entry.variantId) &&
    (entry.status === null || typeof entry.status === "number") &&
    isStringRecord(entry.responseHeaders) &&
    isNullableId(entry.responseBody) &&
    (entry.lineOffsetsMs === undefined ||
      (Array.isArray(entry.lineOffsetsMs) &&
        entry.lineOffsetsMs.every((offset) => typeof offset === "number"))) &&
    typeof entry.durationMs === "number"
  );
}

/** Narrow an arbitrary `message` event payload to a page -> bridge message. */
export function isPageMessage(value: unknown): value is PageMessage {
  if (typeof value !== "object" || value === null) return false;
  const message = value as Partial<PageMessage>;
  if (message.source !== MESSAGE_SOURCE) return false;
  if (message.type === "ruleset") {
    return "ruleset" in message;
  }
  if (message.type === "hit") {
    return "hit" in message && isHitEvent(message.hit);
  }
  if (message.type === "request") {
    return "entry" in message && isRequestLogEntry(message.entry);
  }
  if (message.type === "log-active") {
    return "active" in message && typeof message.active === "boolean";
  }
  if (message.type === "stream") {
    return "stream" in message && isOpenStream(message.stream);
  }
  if (message.type === "stream-end") {
    return "id" in message && typeof message.id === "string";
  }
  if (message.type === "stream-control") {
    return (
      "id" in message &&
      typeof message.id === "string" &&
      "action" in message &&
      isStreamAction(message.action)
    );
  }
  return false;
}

/** Narrow a `chrome.runtime` port payload from the bridge. */
export function isPortMessage(value: unknown): value is PortMessage {
  if (typeof value !== "object" || value === null) return false;
  const message = value as Partial<PortMessage>;
  if (message.type === "hit")
    return "hit" in message && isHitEvent(message.hit);
  if (message.type === "request") {
    return "entry" in message && isRequestLogEntry(message.entry);
  }
  if (message.type === "stream") {
    return "stream" in message && isOpenStream(message.stream);
  }
  if (message.type === "stream-end") {
    return "id" in message && typeof message.id === "string";
  }
  return false;
}

/** Narrow a background -> bridge port payload. */
export function isBackgroundPortMessage(
  value: unknown,
): value is BackgroundPortMessage {
  if (typeof value !== "object" || value === null) return false;
  const message = value as Partial<BackgroundPortMessage>;
  if (message.type === "log") return typeof message.active === "boolean";
  return (
    message.type === "stream-control" &&
    typeof message.id === "string" &&
    isStreamAction(message.action)
  );
}

/** Narrow a UI -> background stream action. */
export function isStreamControlMessage(
  value: unknown,
): value is StreamControlMessage {
  if (typeof value !== "object" || value === null) return false;
  const message = value as Partial<StreamControlMessage>;
  return (
    message.type === "hammock:stream-control" &&
    typeof message.tabId === "number" &&
    typeof message.id === "string" &&
    isStreamAction(message.action)
  );
}

/** Narrow a UI -> background request-log control message. */
export function isLogControlMessage(
  value: unknown,
): value is LogControlMessage {
  if (typeof value !== "object" || value === null) return false;
  const message = value as Partial<LogControlMessage>;
  if (
    typeof message.tabId !== "number" ||
    !Number.isInteger(message.tabId) ||
    message.tabId < 0
  ) {
    return false;
  }
  if (message.type === "hammock:log-watch") {
    return "active" in message && typeof message.active === "boolean";
  }
  return message.type === "hammock:log-clear";
}

/** Post a message to the page, visible in both worlds (SPEC §2.4). */
export function postPageMessage(message: PageMessage): void {
  window.postMessage(message, location.origin);
}
