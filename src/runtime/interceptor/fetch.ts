/**
 * `window.fetch` mock (SPEC §7.1, §4.2, §4.5).
 *
 * Runs in the page's MAIN world: no extension APIs, only what the page has.
 */

import { resolveRequest, type MockRequest } from "@/core/match/resolve";
import { normalizeRequestUrl } from "@/core/match/url";
import type { ReadyGate } from "./ready";
import { buildMockParts, responseDelayMs, type MockParts } from "./respond";

export function installFetchMock(gate: ReadyGate): void {
  const originalFetch = window.fetch;
  // Resolved hits per endpoint for this page lifetime (SPEC §4.5).
  const hitCounts = new Map<string, number>();

  async function hammockFetch(
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> {
    const signal =
      init?.signal ?? (input instanceof Request ? input.signal : null);
    if (signal?.aborted) throw signal.reason;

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

    const variant = resolution.variant;
    const outcome = variant.response;

    if (outcome.kind === "mock") {
      await abortableDelay(responseDelayMs(outcome.delay), signal);
      const parts = buildMockParts(
        { ...variant, response: outcome },
        resolution.endpoint,
        request,
      );
      return toResponse(parts, request.url);
    }

    await abortableDelay(responseDelayMs(outcome.delay), signal);

    if (outcome.kind === "passthrough") {
      return originalFetch.call(window, input, init);
    }
    if (outcome.failure === "network-error") {
      throw new TypeError("Failed to fetch");
    }
    if (outcome.failure === "abort") {
      throw new DOMException("The user aborted a request.", "AbortError");
    }
    // A simulated timeout hangs until the caller aborts (SPEC §7.1).
    return neverSettles(signal);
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

/**
 * Wait `ms`, rejecting with the signal's reason if it aborts first (SPEC §7.1).
 */
function abortableDelay(ms: number, signal: AbortSignal | null): Promise<void> {
  if (ms <= 0) {
    return signal?.aborted ? Promise.reject(signal.reason) : Promise.resolve();
  }

  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const onAbort = (): void => {
    clearTimeout(timer);
    reject(signal?.reason);
  };
  const timer = setTimeout(() => {
    signal?.removeEventListener("abort", onAbort);
    resolve();
  }, ms);
  signal?.addEventListener("abort", onAbort, { once: true });
  if (signal?.aborted) onAbort();
  return promise;
}

/** A promise that only rejects, when the caller aborts (SPEC §7.1). */
function neverSettles(signal: AbortSignal | null): Promise<never> {
  if (signal === null) return new Promise<never>(() => {});

  const { promise, reject } = Promise.withResolvers<never>();
  const onAbort = (): void => reject(signal.reason);
  signal.addEventListener("abort", onAbort, { once: true });
  if (signal.aborted) onAbort();
  return promise;
}
