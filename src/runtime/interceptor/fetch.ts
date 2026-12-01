/**
 * `window.fetch` mock (SPEC §7.1, §4.2, §4.5).
 *
 * Runs in the page's MAIN world: no extension APIs, only what the page has.
 */

import { resolveRequest, type MockRequest } from "@/core/match/resolve";
import { normalizeRequestUrl } from "@/core/match/url";
import type { ReadyGate } from "./ready";
import {
  buildMockParts,
  isMockVariant,
  responseDelayMs,
  type MockParts,
} from "./respond";

export function installFetchMock(gate: ReadyGate): void {
  const originalFetch = window.fetch;
  // Resolved hits per endpoint for this page lifetime (SPEC §4.5).
  const hitCounts = new Map<string, number>();

  async function hammockFetch(
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> {
    const ruleset = await gate.wait();
    if (ruleset === null || ruleset.endpoints.length === 0) {
      return originalFetch.call(window, input, init);
    }

    const request = mockRequestFromFetch(input, init);
    const resolution = resolveRequest(ruleset, request, {
      hitCount: (endpointId) => hitCounts.get(endpointId) ?? 0,
      random: Math.random,
    });
    if (resolution.kind === "none") {
      return originalFetch.call(window, input, init);
    }

    const resolved = hitCounts.get(resolution.endpoint.endpointId) ?? 0;
    hitCounts.set(resolution.endpoint.endpointId, resolved + 1);

    if (!isMockVariant(resolution.variant)) {
      // Passthrough and failure variants arrive in LES-409.
      return originalFetch.call(window, input, init);
    }

    await waitFor(responseDelayMs(resolution.variant.response.delay));
    const parts = buildMockParts(
      resolution.variant,
      resolution.endpoint,
      request,
    );
    return toResponse(parts, request.url);
  }

  // Libraries sniff these to detect a patched fetch (SPEC §7.1).
  Object.defineProperty(hammockFetch, "name", { value: originalFetch.name });
  Object.defineProperty(hammockFetch, "length", {
    value: originalFetch.length,
  });
  hammockFetch.toString = () => Function.prototype.toString.call(originalFetch);

  window.fetch = hammockFetch as typeof window.fetch;
}

/** Build the request shape `resolveRequest` expects (SPEC §4.2, §4.5). */
export function mockRequestFromFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): MockRequest {
  const isRequest = input instanceof Request;
  const url = normalizeRequestUrl(
    isRequest ? input.url : String(input),
    location.href,
  );
  const method = (
    init?.method ?? (isRequest ? input.method : "GET")
  ).toUpperCase();
  const headers = collectHeaders(
    init?.headers ?? (isRequest ? input.headers : undefined),
  );

  return {
    method,
    url,
    headers,
    cookies: readCookies(),
    // Request bodies are read in the conditions/XHR issues (SPEC §4.5).
    body: { kind: "none" },
  };
}

function collectHeaders(
  source: HeadersInit | undefined,
): Record<string, string> {
  const headers: Record<string, string> = {};
  new Headers(source).forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });
  return headers;
}

function readCookies(): Record<string, string> {
  const cookies: Record<string, string> = {};
  for (const part of document.cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name) cookies[name] = rest.join("=");
  }
  return cookies;
}

function toResponse(parts: MockParts, url: string): Response {
  const response = new Response(parts.body, {
    status: parts.status,
    statusText: parts.statusText,
    headers: parts.headers,
  });
  // `Response` would otherwise report the caller's URL and type (SPEC §7.1).
  Object.defineProperty(response, "url", { value: url });
  Object.defineProperty(response, "redirected", { value: false });
  Object.defineProperty(response, "type", { value: "basic" });
  return response;
}

function waitFor(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}
