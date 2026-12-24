/**
 * Page console output for resolved requests (SPEC §8.3, console part).
 *
 * Runs in the page's MAIN world. `hits` prints one collapsed group per
 * mocked response; `verbose` adds passthrough and unmatched lines. Logging
 * never touches request storage.
 */

import { nanoid } from "nanoid";

import type { CompiledRuleset } from "@/core/compile";
import type { MockRequest } from "@/core/match/resolve";
import { isNdjson } from "@/core/ndjson";
import {
  MESSAGE_SOURCE,
  postPageMessage,
  REQUEST_BODY_LIMIT,
  RESPONSE_BODY_LIMIT,
  type RequestLogEntry,
  type RequestLogOutcome,
} from "@/runtime/messages";

type LogLevel = CompiledRuleset["logLevel"];

export interface HitLogContext {
  groupName: string;
  endpointName: string;
  variantName: string;
  reason: string;
  request: MockRequest;
}

export interface HitLogResponse {
  status: number | null;
  headers?: Headers;
  body?: BodyInit | null;
  failure?: string;
}

function accentColor(): string {
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "#6c93f0"
    : "#2b59c3";
}

function labelStyle(): string {
  return `color:${accentColor()};font-weight:600`;
}

function displayUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}

function statusText(status: number | null, failure?: string): string {
  if (status !== null) return String(status);
  return failure !== undefined ? `failed (${failure})` : "failed";
}

function bodyText(body: BodyInit | null | undefined): unknown {
  if (body === null || body === undefined) return "";
  if (typeof body === "string") return body;
  if (body instanceof Uint8Array) {
    return new TextDecoder().decode(body);
  }
  return "[binary body]";
}

function requestBody(request: MockRequest): unknown {
  switch (request.body.kind) {
    case "none":
      return "";
    case "json":
      return request.body.value;
    case "form":
      return request.body.fields;
    case "text":
      return request.body.raw;
    case "binary":
      return "[binary body]";
  }
}

function headersObject(headers: Headers | undefined): Record<string, string> {
  return headers === undefined ? {} : Object.fromEntries(headers.entries());
}

/** One collapsed group per mocked response (SPEC §8.3). */
export function logHit(
  logLevel: LogLevel,
  context: HitLogContext,
  response: HitLogResponse,
  durationMs: number,
): void {
  if (logLevel === "off") return;

  const summary = `${context.request.method} ${displayUrl(context.request.url)} -> ${statusText(response.status, response.failure)} ${context.variantName} ${Math.round(durationMs)}ms`;

  console.groupCollapsed("%cHammock%c " + summary, labelStyle(), "");
  console.log("Group:", context.groupName);
  console.log("Endpoint:", context.endpointName);
  console.log("Variant:", context.variantName);
  console.log("Reason:", context.reason);

  console.groupCollapsed("Request");
  console.log("Method:", context.request.method);
  console.log("URL:", context.request.url);
  console.log("Headers:", context.request.headers);
  console.log("Body:", requestBody(context.request));
  console.groupEnd();

  console.groupCollapsed("Response");
  console.log("Status:", response.status ?? response.failure ?? "failed");
  console.log("Headers:", headersObject(response.headers));
  console.log("Body:", bodyText(response.body));
  console.groupEnd();

  console.groupEnd();
}

/** Verbose-only line for a passthrough variant (SPEC §8.3). */
export function logPassthrough(
  logLevel: LogLevel,
  method: string,
  url: string,
  status: number | null,
  durationMs: number,
): void {
  if (logLevel !== "verbose") return;
  console.debug(
    "%cHammock%c " +
      `${method} ${displayUrl(url)} -> ${statusText(status)} passthrough ${Math.round(durationMs)}ms`,
    labelStyle(),
    "",
  );
}

/** Verbose-only line for a request no endpoint matched (SPEC §8.3). */
export function logUnmatched(
  logLevel: LogLevel,
  method: string,
  url: string,
): void {
  if (logLevel !== "verbose") return;
  console.debug(
    "%cHammock%c " + `${method} ${displayUrl(url)} -> unmatched`,
    labelStyle(),
    "",
  );
}

/**
 * Whether a Log view is open for this tab (SPEC §8.3). Unmatched requests are
 * only captured while true; mocked and passthrough entries are always kept.
 */
let requestLogActive = false;

export function setRequestLogActive(active: boolean): void {
  requestLogActive = active;
}

export function isRequestLogActive(): boolean {
  return requestLogActive;
}

/** Truncate a text body to `limit` UTF-8 bytes (SPEC §8.3). */
export function truncateBodyText(text: string, limit: number): string {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length <= limit) return text;
  return new TextDecoder().decode(bytes.slice(0, limit));
}

/** Text representation of a request body, or `null` for binary/none. */
export function requestBodyText(request: MockRequest): string | null {
  switch (request.body.kind) {
    case "none":
    case "binary":
      return null;
    case "json":
      return request.body.raw;
    case "text":
      return request.body.raw;
    case "form": {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(request.body.fields)) {
        for (const item of Array.isArray(value) ? value : [value]) {
          params.append(key, item);
        }
      }
      return params.toString();
    }
  }
}

/** A mock response body as text, or `null` when it has no text form. */
export function mockBodyText(body: BodyInit | null | undefined): string | null {
  if (body === null || body === undefined) return null;
  if (typeof body === "string") return body;
  if (body instanceof Uint8Array) return new TextDecoder().decode(body);
  return null;
}

export function headersRecord(
  headers: Headers | undefined,
): Record<string, string> {
  return headers === undefined ? {} : Object.fromEntries(headers.entries());
}

/** Parse the raw header block of a native XHR (`getAllResponseHeaders()`). */
export function parseRawHeaders(raw: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const separator = line.indexOf(":");
    if (separator <= 0) continue;
    headers[line.slice(0, separator).trim().toLowerCase()] = line
      .slice(separator + 1)
      .trim();
  }
  return headers;
}

export function isTextualContentType(contentType: string | null): boolean {
  return (
    contentType !== null &&
    /json|text\/|xml|javascript|html|x-www-form-urlencoded/i.test(contentType)
  );
}

export interface CapturedBody {
  /** `null` for binary bodies and failed reads. */
  text: string | null;
  /** See `RequestLogEntry.lineOffsetsMs`; only for NDJSON. */
  lineOffsetsMs?: number[];
}

export interface CapturedResponse {
  headers: Record<string, string>;
  body: Promise<CapturedBody>;
}

/**
 * Start reading a real response without consuming it (SPEC §8.3): the clone
 * is taken synchronously, the text is read in the background.
 */
export function captureResponse(response: Response): CapturedResponse {
  const headers = headersRecord(response.headers);
  const contentType = response.headers.get("content-type");
  const none = { headers, body: Promise.resolve({ text: null }) };
  if (!isTextualContentType(contentType)) return none;
  let clone: Response;
  try {
    clone = response.clone();
  } catch {
    return none;
  }
  return { headers, body: readBody(clone, contentType ?? "") };
}

async function readBody(
  response: Response,
  contentType: string,
): Promise<CapturedBody> {
  if (response.body === null) return { text: "" };
  const startedAt = performance.now();
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const lineOffsetsMs: number[] = [];
  let text = "";
  let line = "";

  const append = (chunk: string): void => {
    text += chunk;
    const parts = chunk.split("\n");
    const offset = Math.round(performance.now() - startedAt);
    parts.forEach((part, index) => {
      line += part;
      if (index === parts.length - 1) return;
      if (line.trim() !== "") lineOffsetsMs.push(offset);
      line = "";
    });
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      append(decoder.decode(value, { stream: true }));
    }
    // The server may not terminate the last line.
    text += decoder.decode();
    if (line.trim() !== "") {
      lineOffsetsMs.push(Math.round(performance.now() - startedAt));
    }
  } catch {
    // A stream the page aborts still shows the lines it received.
    if (!isNdjson(text, contentType)) return { text: null };
  }
  return isNdjson(text, contentType) ? { text, lineOffsetsMs } : { text };
}

export interface RequestLogFields {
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
  lineOffsetsMs?: number[];
  durationMs: number;
}

/** Truncate the bodies and hand one entry to the bridge (SPEC §8.3). */
export function sendRequestLog(fields: RequestLogFields): void {
  const entry: RequestLogEntry = {
    id: nanoid(10),
    at: fields.at,
    method: fields.method,
    url: fields.url,
    requestHeaders: fields.requestHeaders,
    requestBody:
      fields.requestBody === null
        ? null
        : truncateBodyText(fields.requestBody, REQUEST_BODY_LIMIT),
    outcome: fields.outcome,
    groupId: fields.groupId,
    endpointId: fields.endpointId,
    variantId: fields.variantId,
    status: fields.status,
    responseHeaders: fields.responseHeaders,
    responseBody:
      fields.responseBody === null
        ? null
        : truncateBodyText(fields.responseBody, RESPONSE_BODY_LIMIT),
    ...(fields.lineOffsetsMs === undefined
      ? {}
      : { lineOffsetsMs: fields.lineOffsetsMs }),
    durationMs: fields.durationMs,
  };
  postPageMessage({ source: MESSAGE_SOURCE, type: "request", entry });
}
