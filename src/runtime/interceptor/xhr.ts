/**
 * `window.XMLHttpRequest` mock (SPEC §7.2, §4.5).
 *
 * Runs in the page's MAIN world: no extension APIs, only what the page has.
 * The patched class extends the original so `instanceof XMLHttpRequest`,
 * `open`/`send` validation and every untouched request keep native semantics.
 */

import type { CompiledRuleset } from "@/core/compile";
import type { VariantResponse } from "@/core/model";
import type { MockRequest } from "@/core/match/resolve";
import { resolveRequest } from "@/core/match/resolve";
import {
  postPageMessage,
  type HitEvent,
  type RequestLogOutcome,
} from "@/runtime/messages";
import {
  headersRecord,
  isRequestLogActive,
  isTextualContentType,
  logHit,
  logPassthrough,
  logUnmatched,
  mockBodyText,
  parseRawHeaders,
  requestBodyText,
  sendRequestLog,
} from "./log";
import type { ReadyGate } from "./ready";
import { mockRequestFromXhr, type XhrBody } from "./request-info";
import {
  buildMockParts,
  responseDelayMs,
  type MockParts,
  type StreamPlan,
} from "./respond";
import { createStreamPlayer, type StreamPlayer } from "./stream";

type FailureResponse = Extract<VariantResponse, { kind: "failure" }>;

interface PendingHit {
  logLevel: CompiledRuleset["logLevel"];
  groupName: string;
  endpointName: string;
  variantName: string;
  reason: string;
  request: MockRequest;
  hit: Omit<HitEvent, "status" | "durationMs" | "at">;
}

interface PendingLog {
  at: number;
  request: MockRequest;
  outcome: RequestLogOutcome;
  groupId: string | null;
  endpointId: string | null;
  variantId: string | null;
}

export function installXhrMock(gate: ReadyGate): void {
  const Original = window.XMLHttpRequest;
  // Resolved hits per endpoint for this page lifetime (SPEC §4.5).
  const hitCounts = new Map<string, number>();

  class HammockXMLHttpRequest extends Original {
    private hammockMethod = "GET";
    private hammockRawUrl = "";
    private hammockAsync = true;
    private hammockRequestHeaders: Record<string, string> = {};

    private hammockMock = false;
    private hammockPassthrough = false;
    private hammockSent = false;
    private hammockAborted = false;
    private hammockCompleted = false;
    private hammockState = 0;
    private hammockGeneration = 0;

    private hammockStatus = 0;
    private hammockStatusText = "";
    private hammockResponseUrl = "";
    private hammockResponseHeaders = new Headers();
    private hammockBody: Uint8Array<ArrayBuffer> = new Uint8Array();
    private hammockOverrideMime: string | null = null;
    private hammockResponseType: XMLHttpRequestResponseType = "";
    private hammockTimeout = 0;

    private hammockTimers = new Set<number>();
    private hammockTimeoutTimer: number | null = null;

    private hammockStartedAt = 0;
    private hammockStartedAtMs = 0;
    private hammockPendingHit: PendingHit | null = null;
    private hammockPendingLog: PendingLog | null = null;
    private hammockMockParts: MockParts | null = null;
    private hammockFailureKind: string | null = null;
    private hammockStream: StreamPlayer | null = null;

    override get readyState(): number {
      return this.hammockMock ? this.hammockState : super.readyState;
    }

    override get status(): number {
      if (!this.hammockMock) return super.status;
      return this.hammockState >= 2 ? this.hammockStatus : 0;
    }

    override get statusText(): string {
      if (!this.hammockMock) return super.statusText;
      return this.hammockState >= 2 ? this.hammockStatusText : "";
    }

    override get responseURL(): string {
      if (!this.hammockMock) return super.responseURL;
      return this.hammockState >= 2 ? this.hammockResponseUrl : "";
    }

    override get responseType(): XMLHttpRequestResponseType {
      return this.hammockResponseType;
    }

    override set responseType(value: XMLHttpRequestResponseType) {
      if (this.hammockMock && this.hammockState >= 3) {
        throw invalidState("responseType");
      }
      this.hammockResponseType = value;
      super.responseType = value;
    }

    override get timeout(): number {
      return this.hammockTimeout;
    }

    override set timeout(value: number) {
      this.hammockTimeout = value;
      super.timeout = value;
    }

    override get withCredentials(): boolean {
      return super.withCredentials;
    }

    override set withCredentials(value: boolean) {
      if (this.hammockMock && this.hammockSent) {
        throw invalidState("withCredentials");
      }
      super.withCredentials = value;
    }

    override get responseText(): string {
      if (!this.hammockMock) return super.responseText;
      if (
        this.hammockResponseType !== "" &&
        this.hammockResponseType !== "text"
      ) {
        throw invalidState("responseText");
      }
      return this.hammockState >= 3 ? this.hammockText() : "";
    }

    override get responseXML(): Document | null {
      if (!this.hammockMock) return super.responseXML;
      if (
        this.hammockResponseType !== "" &&
        this.hammockResponseType !== "document"
      ) {
        throw invalidState("responseXML");
      }
      return this.hammockState === 4 ? this.hammockDocument() : null;
    }

    override get response(): unknown {
      if (!this.hammockMock) return super.response;
      if (this.hammockState < 3) {
        return this.hammockResponseType === "" ? "" : null;
      }
      // Only text is readable while a response is still loading.
      if (
        this.hammockState < 4 &&
        this.hammockResponseType !== "" &&
        this.hammockResponseType !== "text"
      ) {
        return null;
      }
      switch (this.hammockResponseType) {
        case "":
        case "text":
          return this.hammockText();
        case "json":
          try {
            return JSON.parse(this.hammockText());
          } catch {
            return null;
          }
        case "arraybuffer":
          return this.hammockBody.slice().buffer;
        case "blob":
          return new Blob([this.hammockBody], {
            type: this.hammockMimeType() || "application/octet-stream",
          });
        case "document":
          return this.hammockDocument();
        default:
          return null;
      }
    }

    override open(
      method: string,
      url: string | URL,
      async = true,
      username?: string | null,
      password?: string | null,
    ): void {
      this.hammockReset();
      super.open(method, url, async, username, password);
      this.hammockMethod = String(method).toUpperCase();
      this.hammockRawUrl = String(url);
      this.hammockAsync = async;
    }

    override setRequestHeader(name: string, value: string): void {
      if (this.hammockSent) throw invalidState("setRequestHeader");
      super.setRequestHeader(name, value);
      const key = name.toLowerCase();
      const previous = this.hammockRequestHeaders[key];
      this.hammockRequestHeaders[key] =
        previous === undefined ? value : `${previous}, ${value}`;
    }

    override getResponseHeader(name: string): string | null {
      if (!this.hammockMock) return super.getResponseHeader(name);
      if (this.hammockState < 2) return null;
      return this.hammockResponseHeaders.get(name);
    }

    override getAllResponseHeaders(): string {
      if (!this.hammockMock) return super.getAllResponseHeaders();
      if (this.hammockState < 2) return "";
      let result = "";
      this.hammockResponseHeaders.forEach((value, name) => {
        result += `${name.toLowerCase()}: ${value}\r\n`;
      });
      return result;
    }

    override overrideMimeType(mime: string): void {
      if (this.hammockMock && this.hammockState >= 3) {
        throw invalidState("overrideMimeType");
      }
      this.hammockOverrideMime = mime;
      super.overrideMimeType(mime);
    }

    override send(body: XhrBody = null): void {
      if (this.hammockSent) throw invalidState("send");
      this.hammockSent = true;
      this.hammockState = 1;
      this.hammockStartedAt = performance.now();
      this.hammockStartedAtMs = Date.now();

      // Synchronous XHR cannot emulate an asynchronous mock; keep it native.
      if (!this.hammockAsync) {
        this.hammockPassthrough = true;
        super.send(body);
        return;
      }

      void this.hammockRespond(this.hammockGeneration, body);
    }

    override abort(): void {
      if (this.hammockPassthrough) {
        super.abort();
        return;
      }
      if (this.hammockCompleted) {
        this.hammockState = 0;
        return;
      }
      if (!this.hammockSent) {
        super.abort();
        return;
      }
      // Either the request is mocked and pending, or still waiting at the
      // ready gate; both owe the caller the abort sequence (SPEC §7.2).
      this.hammockMock = true;
      this.hammockAborted = true;
      this.hammockFail("abort");
    }

    private async hammockRespond(
      generation: number,
      body: XhrBody,
    ): Promise<void> {
      const ruleset = await gate.wait();
      if (
        this.hammockAborted ||
        this.hammockCompleted ||
        generation !== this.hammockGeneration
      ) {
        return;
      }

      if (ruleset === null || ruleset.endpoints.length === 0) {
        this.hammockPendingLog = isRequestLogActive()
          ? {
              at: this.hammockStartedAtMs,
              request: mockRequestFromXhr(
                this.hammockMethod,
                this.hammockRawUrl,
                this.hammockRequestHeaders,
                body,
              ),
              outcome: "unmatched",
              groupId: null,
              endpointId: null,
              variantId: null,
            }
          : null;
        this.hammockPass(body);
        return;
      }

      const request = mockRequestFromXhr(
        this.hammockMethod,
        this.hammockRawUrl,
        this.hammockRequestHeaders,
        body,
      );
      const resolution = resolveRequest(ruleset, request, {
        hitCount: (endpointId) => hitCounts.get(endpointId) ?? 0,
        random: Math.random,
      });
      if (resolution.kind === "none") {
        logUnmatched(ruleset.logLevel, request.method, request.url);
        this.hammockPendingLog = isRequestLogActive()
          ? {
              at: this.hammockStartedAtMs,
              request,
              outcome: "unmatched",
              groupId: null,
              endpointId: null,
              variantId: null,
            }
          : null;
        this.hammockPass(body);
        return;
      }

      const resolved = hitCounts.get(resolution.endpoint.endpointId) ?? 0;
      hitCounts.set(resolution.endpoint.endpointId, resolved + 1);

      const variant = resolution.variant;
      const outcome = variant.response;
      this.hammockPendingHit = {
        logLevel: ruleset.logLevel,
        groupName: resolution.endpoint.groupName,
        endpointName: resolution.endpoint.endpointName,
        variantName: variant.name,
        reason: resolution.reason,
        request,
        hit: {
          groupId: resolution.endpoint.groupId,
          endpointId: resolution.endpoint.endpointId,
          variantId: variant.id,
          method: request.method,
          url: request.url,
        },
      };
      this.hammockPendingLog = {
        at: this.hammockStartedAtMs,
        request,
        outcome: outcome.kind === "passthrough" ? "passthrough" : "mocked",
        groupId: resolution.endpoint.groupId,
        endpointId: resolution.endpoint.endpointId,
        variantId: variant.id,
      };

      if (outcome.kind === "mock") {
        this.hammockStartMock(
          buildMockParts(
            { ...variant, response: outcome },
            resolution.endpoint,
            request,
            resolution.params,
          ),
          request.url,
          body,
          responseDelayMs(outcome.delay),
        );
        return;
      }
      if (outcome.kind === "failure") {
        this.hammockStartFailure(outcome, body);
        return;
      }
      // Passthrough variants use the real implementation untouched.
      this.hammockPass(body);
    }

    private hammockPass(body: XhrBody): void {
      if (this.hammockAborted || this.hammockCompleted) return;
      if (this.hammockPendingHit !== null || this.hammockPendingLog !== null) {
        this.addEventListener("loadend", () => this.hammockReportReal(), {
          once: true,
        });
      }
      this.hammockPassthrough = true;
      super.send(body);
    }

    private hammockStartMock(
      parts: MockParts,
      url: string,
      body: XhrBody,
      delayMs: number,
    ): void {
      this.hammockMock = true;
      this.hammockState = 1;
      this.hammockStatus = parts.status;
      this.hammockStatusText = parts.statusText;
      this.hammockResponseUrl = url;
      this.hammockResponseHeaders = parts.headers;
      this.hammockBody = toBytes(parts.body);
      this.hammockMockParts = parts;
      this.hammockDispatchUpload(body);
      this.hammockArmTimeout();
      void this.hammockAfter(delayMs, () => this.hammockDeliver());
    }

    private hammockStartFailure(
      response: FailureResponse,
      body: XhrBody,
    ): void {
      this.hammockMock = true;
      this.hammockState = 1;
      this.hammockResponseUrl = "";
      this.hammockFailureKind = response.failure;
      this.hammockDispatchUpload(body);

      if (response.failure === "timeout") {
        // Without a caller timeout the fetch semantics say "never settles".
        if (this.hammockTimeout <= 0) {
          this.hammockReportFailure("timeout");
          return;
        }
        this.hammockArmTimeout();
        return;
      }

      this.hammockArmTimeout();
      void this.hammockAfter(responseDelayMs(response.delay), () =>
        this.hammockFail(
          response.failure === "network-error" ? "error" : "abort",
        ),
      );
    }

    private async hammockAfter(
      delayMs: number,
      action: () => void,
    ): Promise<void> {
      if (delayMs > 0) await this.hammockWait(delayMs);
      if (this.hammockAborted || this.hammockCompleted) return;
      action();
    }

    private hammockDeliver(): void {
      const parts = this.hammockMockParts;
      const pending = this.hammockPendingHit;
      if (parts !== null && pending !== null) {
        this.hammockPendingHit = null;
        this.hammockMockParts = null;
        this.hammockPostHit(pending, parts.status);
        if (parts.stream !== null) {
          this.hammockStartStream(parts, parts.stream, pending);
          return;
        }
        this.hammockLogMock(pending, parts, parts.body);
      }
      this.hammockClearTimeout();
      this.hammockState = 2;
      this.dispatchEvent(new Event("readystatechange"));
      if (this.hammockAborted || this.hammockCompleted) return;

      this.hammockState = 3;
      this.dispatchEvent(new Event("readystatechange"));
      if (this.hammockAborted || this.hammockCompleted) return;

      const total = this.hammockBody.length;
      this.dispatchProgress("progress", total, total);
      if (this.hammockAborted || this.hammockCompleted) return;
      this.hammockComplete(total);
    }

    /** `total` is 0 when the length was never known, as for a stream. */
    private hammockComplete(total: number): void {
      const loaded = this.hammockBody.length;
      this.hammockState = 4;
      this.dispatchEvent(new Event("readystatechange"));
      if (this.hammockAborted || this.hammockCompleted) return;

      this.dispatchProgress("load", loaded, total);
      this.hammockCompleted = true;
      this.hammockClearTimers();
      this.dispatchProgress("loadend", loaded, total);
    }

    /** Deliver an NDJSON mock line by line (SPEC §7.4). */
    private hammockStartStream(
      parts: MockParts,
      plan: StreamPlan,
      pending: PendingHit,
    ): void {
      this.hammockBody = new Uint8Array();
      const player = createStreamPlayer({
        plan,
        request: {
          endpointId: pending.hit.endpointId,
          method: pending.hit.method,
          url: pending.hit.url,
        },
        sink: {
          write: (chunk) => {
            this.hammockBody = concatBytes(this.hammockBody, toBytes(chunk));
            this.hammockState = 3;
            this.dispatchEvent(new Event("readystatechange"));
            if (this.hammockAborted || this.hammockCompleted) return;
            this.dispatchProgress("progress", this.hammockBody.length, 0);
          },
          close: () => this.hammockComplete(0),
          fail: () => {
            this.hammockBody = new Uint8Array();
            this.hammockFail("error");
          },
        },
        onSettled: (sent) => this.hammockLogMock(pending, parts, sent),
      });
      this.hammockStream = player;
      this.hammockState = 2;
      this.dispatchEvent(new Event("readystatechange"));
      if (this.hammockAborted || this.hammockCompleted) return;
      player.start();
    }

    private hammockFail(type: "error" | "timeout" | "abort"): void {
      if (this.hammockCompleted) return;
      this.hammockReportFailure(this.hammockFailureKind ?? type);
      this.hammockCompleted = true;
      this.hammockClearTimers();
      this.hammockStatus = 0;
      this.hammockStatusText = "";
      this.hammockState = 4;
      this.dispatchEvent(new Event("readystatechange"));
      this.dispatchProgress(type, 0, 0);
      this.dispatchProgress("loadend", 0, 0);
      if (type === "abort") this.hammockState = 0;
    }

    private hammockPostHit(pending: PendingHit, status: number): void {
      postPageMessage({
        source: "hammock",
        type: "hit",
        hit: {
          ...pending.hit,
          status,
          durationMs: Math.round(performance.now() - this.hammockStartedAt),
          at: Date.now(),
        },
      });
    }

    private hammockLogMock(
      pending: PendingHit,
      parts: MockParts,
      body: MockParts["body"],
    ): void {
      const durationMs = Math.round(performance.now() - this.hammockStartedAt);
      logHit(
        pending.logLevel,
        {
          groupName: pending.groupName,
          endpointName: pending.endpointName,
          variantName: pending.variantName,
          reason: pending.reason,
          request: pending.request,
        },
        { status: parts.status, headers: parts.headers, body },
        durationMs,
      );
      this.hammockSendLog({
        status: parts.status,
        headers: headersRecord(parts.headers),
        body: isTextualContentType(parts.headers.get("content-type"))
          ? mockBodyText(body)
          : null,
      });
    }

    private hammockReportFailure(failure: string): void {
      const pending = this.hammockPendingHit;
      if (pending === null) return;
      this.hammockPendingHit = null;
      this.hammockMockParts = null;
      this.hammockFailureKind = null;
      const durationMs = Math.round(performance.now() - this.hammockStartedAt);
      postPageMessage({
        source: "hammock",
        type: "hit",
        hit: { ...pending.hit, status: null, durationMs, at: Date.now() },
      });
      logHit(
        pending.logLevel,
        {
          groupName: pending.groupName,
          endpointName: pending.endpointName,
          variantName: pending.variantName,
          reason: pending.reason,
          request: pending.request,
        },
        { status: null, failure },
        durationMs,
      );
      this.hammockSendLog({ status: null, headers: {}, body: null });
    }

    private hammockReportPassthrough(): void {
      const pending = this.hammockPendingHit;
      if (pending === null) return;
      this.hammockPendingHit = null;
      const durationMs = Math.round(performance.now() - this.hammockStartedAt);
      const status = this.status >= 100 ? this.status : null;
      postPageMessage({
        source: "hammock",
        type: "hit",
        hit: { ...pending.hit, status, durationMs, at: Date.now() },
      });
      logPassthrough(
        pending.logLevel,
        pending.hit.method,
        pending.hit.url,
        status,
        durationMs,
      );
    }

    /** A passthrough or unmatched request settled on the real network. */
    private hammockReportReal(): void {
      this.hammockReportPassthrough();
      if (this.hammockPendingLog === null) return;

      const status = this.status >= 100 ? this.status : null;
      if (status === null) {
        this.hammockSendLog({ status: null, headers: {}, body: null });
        return;
      }

      let headers: Record<string, string>;
      try {
        headers = parseRawHeaders(super.getAllResponseHeaders());
      } catch {
        headers = {};
      }
      let body: string | null = null;
      if (isTextualContentType(headers["content-type"] ?? null)) {
        try {
          body = this.responseText;
        } catch {
          body = null;
        }
      }
      this.hammockSendLog({ status, headers, body });
    }

    private hammockSendLog(response: {
      status: number | null;
      headers: Record<string, string>;
      body: string | null;
    }): void {
      const pending = this.hammockPendingLog;
      if (pending === null) return;
      this.hammockPendingLog = null;
      sendRequestLog({
        at: pending.at,
        method: pending.request.method,
        url: pending.request.url,
        requestHeaders: pending.request.headers,
        requestBody: requestBodyText(pending.request),
        outcome: pending.outcome,
        groupId: pending.groupId,
        endpointId: pending.endpointId,
        variantId: pending.variantId,
        status: response.status,
        responseHeaders: response.headers,
        responseBody: response.body,
        durationMs: Math.round(performance.now() - this.hammockStartedAt),
      });
    }

    private hammockDispatchUpload(body: XhrBody): void {
      if (body === null || body === undefined) return;
      const total = uploadBodyLength(body);
      this.upload.dispatchEvent(
        new ProgressEvent("loadstart", {
          lengthComputable: total > 0,
          loaded: 0,
          total,
        }),
      );
      if (this.hammockAborted || this.hammockCompleted) return;
      this.upload.dispatchEvent(
        new ProgressEvent("progress", {
          lengthComputable: total > 0,
          loaded: total,
          total,
        }),
      );
      this.upload.dispatchEvent(
        new ProgressEvent("load", {
          lengthComputable: total > 0,
          loaded: total,
          total,
        }),
      );
      this.upload.dispatchEvent(
        new ProgressEvent("loadend", {
          lengthComputable: total > 0,
          loaded: total,
          total,
        }),
      );
    }

    private dispatchProgress(
      type: "progress" | "load" | "error" | "timeout" | "abort" | "loadend",
      loaded: number,
      total: number,
    ): void {
      this.dispatchEvent(
        new ProgressEvent(type, {
          lengthComputable: total > 0,
          loaded,
          total,
        }),
      );
    }

    private hammockArmTimeout(): void {
      if (this.hammockTimeout <= 0) return;
      this.hammockTimeoutTimer = window.setTimeout(() => {
        this.hammockTimeoutTimer = null;
        if (this.hammockAborted || this.hammockCompleted) return;
        this.hammockFail("timeout");
      }, this.hammockTimeout);
    }

    private hammockWait(ms: number): Promise<void> {
      const { promise, resolve } = Promise.withResolvers<void>();
      const timer = window.setTimeout(() => {
        this.hammockTimers.delete(timer);
        resolve();
      }, ms);
      this.hammockTimers.add(timer);
      return promise;
    }

    private hammockClearTimeout(): void {
      if (this.hammockTimeoutTimer !== null) {
        window.clearTimeout(this.hammockTimeoutTimer);
        this.hammockTimeoutTimer = null;
      }
    }

    private hammockClearTimers(): void {
      this.hammockClearTimeout();
      const stream = this.hammockStream;
      this.hammockStream = null;
      stream?.stop();
      for (const timer of this.hammockTimers) window.clearTimeout(timer);
      this.hammockTimers.clear();
    }

    private hammockReset(): void {
      this.hammockClearTimers();
      this.hammockGeneration += 1;
      this.hammockMethod = "GET";
      this.hammockRawUrl = "";
      this.hammockAsync = true;
      this.hammockRequestHeaders = {};
      this.hammockMock = false;
      this.hammockPassthrough = false;
      this.hammockSent = false;
      this.hammockAborted = false;
      this.hammockCompleted = false;
      this.hammockState = 0;
      this.hammockStatus = 0;
      this.hammockStatusText = "";
      this.hammockResponseUrl = "";
      this.hammockResponseHeaders = new Headers();
      this.hammockBody = new Uint8Array();
      this.hammockOverrideMime = null;
      this.hammockPendingHit = null;
      this.hammockPendingLog = null;
      this.hammockMockParts = null;
      this.hammockFailureKind = null;
      // Native XHR keeps `responseType` and `timeout` across `open()`; field
      // initializers already give a fresh instance its defaults.
    }

    private hammockText(): string {
      return decode(this.hammockBody, charsetOf(this.hammockMimeType()));
    }

    private hammockMimeType(): string {
      return (
        this.hammockOverrideMime ??
        this.hammockResponseHeaders.get("content-type") ??
        ""
      );
    }

    private hammockDocument(): Document | null {
      const mime = this.hammockMimeType();
      const isDocumentType = this.hammockResponseType === "document";
      if (!isDocumentType && !/xml/i.test(mime)) return null;
      const parserType = /html/i.test(mime)
        ? "text/html"
        : /xml/i.test(mime)
          ? "application/xml"
          : null;
      if (parserType === null) return null;
      const document = new DOMParser().parseFromString(
        this.hammockText(),
        parserType,
      );
      return document.querySelector("parsererror") === null ? document : null;
    }
  }

  // Keep the native constructor metadata; libraries sniff it (SPEC §7.2).
  Object.defineProperty(HammockXMLHttpRequest, "name", {
    value: Original.name,
  });

  window.XMLHttpRequest =
    HammockXMLHttpRequest as unknown as typeof XMLHttpRequest;
}

function toBytes(body: BodyInit | null): Uint8Array<ArrayBuffer> {
  if (body === null) return new Uint8Array();
  if (typeof body === "string") return new TextEncoder().encode(body);
  // `buildMockParts` only produces strings and base64-decoded Uint8Arrays.
  if (body instanceof Uint8Array) return body as Uint8Array<ArrayBuffer>;
  return new Uint8Array();
}

function concatBytes(
  first: Uint8Array,
  second: Uint8Array,
): Uint8Array<ArrayBuffer> {
  const joined = new Uint8Array(first.length + second.length);
  joined.set(first);
  joined.set(second, first.length);
  return joined;
}

function uploadBodyLength(body: XhrBody): number {
  if (typeof body === "string") return new TextEncoder().encode(body).length;
  if (body instanceof Blob) return body.size;
  if (body instanceof URLSearchParams) {
    return new TextEncoder().encode(body.toString()).length;
  }
  if (body instanceof FormData) return 0;
  if (body instanceof ArrayBuffer) return body.byteLength;
  if (ArrayBuffer.isView(body)) return body.byteLength;
  return 0;
}

function charsetOf(mime: string): string {
  const match = /charset=([^;]+)/i.exec(mime);
  return match?.[1]?.trim().replace(/^"|"$/g, "") || "utf-8";
}

function decode(bytes: Uint8Array, charset: string): string {
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

function invalidState(property: string): DOMException {
  return new DOMException(
    `Failed to set '${property}' on 'XMLHttpRequest': the object's state must be OPENED or the request is already sent.`,
    "InvalidStateError",
  );
}
