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

export type PageMessage =
  | {
      source: typeof MESSAGE_SOURCE;
      type: "ruleset";
      ruleset: CompiledRuleset;
    }
  | { source: typeof MESSAGE_SOURCE; type: "hit"; hit: HitEvent }
  | { source: typeof MESSAGE_SOURCE; type: "request"; entry: RequestLogEntry }
  | { source: typeof MESSAGE_SOURCE; type: "log-active"; active: boolean };

/** Interceptor and bridge -> background. */
export type PortMessage =
  { type: "hit"; hit: HitEvent } | { type: "request"; entry: RequestLogEntry };

/** Background -> bridge: whether a Log view watches this tab (SPEC §8.3). */
export type BackgroundPortMessage = { type: "log"; active: boolean };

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
  return false;
}

/** Narrow a background -> bridge port payload. */
export function isBackgroundPortMessage(
  value: unknown,
): value is BackgroundPortMessage {
  if (typeof value !== "object" || value === null) return false;
  const message = value as Partial<BackgroundPortMessage>;
  return message.type === "log" && typeof message.active === "boolean";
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
