/**
 * `window.fetch` mock (SPEC §7.1, §4.2, §4.5).
 *
 * Runs in the page's MAIN world: no extension APIs, only what the page has.
 */

import { resolveRequest } from "@/core/match/resolve";
import { postPageMessage } from "@/runtime/messages";
import {
  captureResponse,
  headersRecord,
  isRequestLogActive,
  isTextualContentType,
  logHit,
  logPassthrough,
  logUnmatched,
  mockBodyText,
  requestBodyText,
  sendRequestLog,
} from "./log";
import type { ReadyGate } from "./ready";
import { mockRequestFromFetch } from "./request-info";
import {
  buildMockParts,
  responseDelayMs,
  type MockParts,
  type StreamPlan,
} from "./respond";
import {
  createStreamPlayer,
  type StreamOptions,
  type StreamPlayer,
} from "./stream";

export function installFetchMock(gate: ReadyGate): void {
  const originalFetch = window.fetch;
  // Resolved hits per endpoint for this page lifetime (SPEC §4.5).
  const hitCounts = new Map<string, number>();

  async function hammockFetch(
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> {
    const startedAt = performance.now();
    const at = Date.now();
    const signal =
      init?.signal ?? (input instanceof Request ? input.signal : null);
    if (signal?.aborted) throw signal.reason;

    const ruleset = await gate.wait();
    const logOpen = isRequestLogActive();
    const compiled =
      ruleset !== null && ruleset.endpoints.length > 0 ? ruleset : null;
    if (compiled === null && !logOpen) {
      return originalFetch.call(window, input, init);
    }

    const request = await mockRequestFromFetch(input, init);
    const resolution =
      compiled === null
        ? ({ kind: "none" } as const)
        : resolveRequest(compiled, request, {
            hitCount: (endpointId) => hitCounts.get(endpointId) ?? 0,
            random: Math.random,
          });
    if (resolution.kind === "none") {
      if (compiled !== null) {
        logUnmatched(compiled.logLevel, request.method, request.url);
      }
      let response: Response;
      try {
        response = await originalFetch.call(window, input, init);
      } catch (error) {
        if (logOpen) {
          sendRequestLog({
            at,
            method: request.method,
            url: request.url,
            requestHeaders: request.headers,
            requestBody: requestBodyText(request),
            outcome: "unmatched",
            groupId: null,
            endpointId: null,
            variantId: null,
            status: null,
            responseHeaders: {},
            responseBody: null,
            durationMs: Math.round(performance.now() - startedAt),
          });
        }
        throw error;
      }
      if (logOpen) {
        const captured = captureResponse(response);
        const durationMs = Math.round(performance.now() - startedAt);
        void captured.body.then(({ text, lineOffsetsMs }) =>
          sendRequestLog({
            at,
            method: request.method,
            url: request.url,
            requestHeaders: request.headers,
            requestBody: requestBodyText(request),
            outcome: "unmatched",
            groupId: null,
            endpointId: null,
            variantId: null,
            status: response.status,
            responseHeaders: captured.headers,
            responseBody: text,
            lineOffsetsMs,
            durationMs,
          }),
        );
      }
      return response;
    }

    // A null ruleset always resolves to `none` above.
    if (compiled === null) throw new Error("Hammock: missing ruleset.");

    const resolved = hitCounts.get(resolution.endpoint.endpointId) ?? 0;
    hitCounts.set(resolution.endpoint.endpointId, resolved + 1);

    const variant = resolution.variant;
    const outcome = variant.response;
    const hit = {
      groupId: resolution.endpoint.groupId,
      endpointId: resolution.endpoint.endpointId,
      variantId: variant.id,
      method: request.method,
      url: request.url,
    };
    const logContext = {
      groupName: resolution.endpoint.groupName,
      endpointName: resolution.endpoint.endpointName,
      variantName: variant.name,
      reason: resolution.reason,
      request,
    };

    if (outcome.kind === "mock") {
      await abortableDelay(responseDelayMs(outcome.delay), signal);
      const parts = buildMockParts(
        { ...variant, response: outcome },
        resolution.endpoint,
        request,
        resolution.params,
      );
      const elapsedMs = (): number => Math.round(performance.now() - startedAt);
      postPageMessage({
        source: "hammock",
        type: "hit",
        hit: {
          ...hit,
          status: parts.status,
          durationMs: elapsedMs(),
          at: Date.now(),
        },
      });
      const logMock = (body: MockParts["body"]): void => {
        const durationMs = elapsedMs();
        logHit(
          compiled.logLevel,
          logContext,
          { status: parts.status, headers: parts.headers, body },
          durationMs,
        );
        sendRequestLog({
          at,
          method: request.method,
          url: request.url,
          requestHeaders: request.headers,
          requestBody: requestBodyText(request),
          outcome: "mocked",
          groupId: hit.groupId,
          endpointId: hit.endpointId,
          variantId: hit.variantId,
          status: parts.status,
          responseHeaders: headersRecord(parts.headers),
          responseBody: isTextualContentType(parts.headers.get("content-type"))
            ? mockBodyText(body)
            : null,
          durationMs,
        });
      };

      if (parts.stream !== null) {
        const body = streamBody(
          parts.stream,
          {
            endpointId: hit.endpointId,
            method: request.method,
            url: request.url,
          },
          signal,
          logMock,
        );
        return toResponse({ ...parts, body }, request.url);
      }
      logMock(parts.body);
      return toResponse(parts, request.url);
    }

    if (outcome.kind === "passthrough") {
      await abortableDelay(responseDelayMs(outcome.delay), signal);
      try {
        const response = await originalFetch.call(window, input, init);
        const durationMs = Math.round(performance.now() - startedAt);
        postPageMessage({
          source: "hammock",
          type: "hit",
          hit: {
            ...hit,
            status: response.status,
            durationMs,
            at: Date.now(),
          },
        });
        logPassthrough(
          compiled.logLevel,
          request.method,
          request.url,
          response.status,
          durationMs,
        );
        const captured = captureResponse(response);
        void captured.body.then(({ text, lineOffsetsMs }) =>
          sendRequestLog({
            at,
            method: request.method,
            url: request.url,
            requestHeaders: request.headers,
            requestBody: requestBodyText(request),
            outcome: "passthrough",
            groupId: hit.groupId,
            endpointId: hit.endpointId,
            variantId: hit.variantId,
            status: response.status,
            responseHeaders: captured.headers,
            responseBody: text,
            lineOffsetsMs,
            durationMs,
          }),
        );
        return response;
      } catch (error) {
        const durationMs = Math.round(performance.now() - startedAt);
        postPageMessage({
          source: "hammock",
          type: "hit",
          hit: { ...hit, status: null, durationMs, at: Date.now() },
        });
        logPassthrough(
          compiled.logLevel,
          request.method,
          request.url,
          null,
          durationMs,
        );
        sendRequestLog({
          at,
          method: request.method,
          url: request.url,
          requestHeaders: request.headers,
          requestBody: requestBodyText(request),
          outcome: "passthrough",
          groupId: hit.groupId,
          endpointId: hit.endpointId,
          variantId: hit.variantId,
          status: null,
          responseHeaders: {},
          responseBody: null,
          durationMs,
        });
        throw error;
      }
    }

    await abortableDelay(responseDelayMs(outcome.delay), signal);
    const durationMs = Math.round(performance.now() - startedAt);
    postPageMessage({
      source: "hammock",
      type: "hit",
      hit: { ...hit, status: null, durationMs, at: Date.now() },
    });
    logHit(
      compiled.logLevel,
      logContext,
      { status: null, failure: outcome.failure },
      durationMs,
    );
    sendRequestLog({
      at,
      method: request.method,
      url: request.url,
      requestHeaders: request.headers,
      requestBody: requestBodyText(request),
      outcome: "mocked",
      groupId: hit.groupId,
      endpointId: hit.endpointId,
      variantId: hit.variantId,
      status: null,
      responseHeaders: {},
      responseBody: null,
      durationMs,
    });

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

/** Response body that a stream player writes into (SPEC §7.4). */
function streamBody(
  plan: StreamPlan,
  request: StreamOptions["request"],
  signal: AbortSignal | null,
  onSettled: (sent: string) => void,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let player: StreamPlayer | null = null;
  let failWhenRead = false;

  return new ReadableStream<Uint8Array>({
    start(controller) {
      const fail = (): void => controller.error(new TypeError("network error"));
      const abort = (): void => {
        player?.stop();
        controller.error(signal?.reason);
      };
      player = createStreamPlayer({
        plan,
        request,
        sink: {
          write: (chunk) => controller.enqueue(encoder.encode(chunk)),
          close: () => {
            signal?.removeEventListener("abort", abort);
            controller.close();
          },
          fail: () => {
            // `error()` discards queued lines, so let the page read them.
            if ((controller.desiredSize ?? 0) >= 1) fail();
            else failWhenRead = true;
          },
        },
        onSettled,
      });
      signal?.addEventListener("abort", abort, { once: true });
      player.start();
    },
    pull(controller) {
      if (failWhenRead) controller.error(new TypeError("network error"));
    },
    cancel() {
      player?.stop();
    },
  });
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
