/**
 * Page console output for resolved requests (SPEC §8.3, console part).
 *
 * Runs in the page's MAIN world. `hits` prints one collapsed group per
 * mocked response; `verbose` adds passthrough and unmatched lines. Logging
 * never touches request storage.
 */

import type { CompiledRuleset } from "@/core/compile";
import type { MockRequest } from "@/core/match/resolve";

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
