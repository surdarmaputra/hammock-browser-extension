/**
 * Preview computation for `#/test` (SPEC §10 "Test a request").
 *
 * Runs the same pipeline as the page runtime — `compileRuleset`,
 * `resolveRequest`, the condition engine and response templating — without
 * sending a request. Pure apart from `Math.random` for random selection, so
 * the view can recompute on every keystroke.
 */

import {
  compileRuleset,
  type CompiledEndpoint,
  type CompiledRuleset,
} from "@/core/compile";
import { evaluate } from "@/core/conditions";
import type { HammockState, Variant } from "@/core/model";
import { describeStream } from "@/core/ndjson";
import type { UrlMatcher } from "@/core/match/url";
import { normalizeRequestUrl } from "@/core/match/url";
import type {
  MockRequest,
  RequestBody,
  Resolution,
} from "@/core/match/resolve";
import { resolveRequest } from "@/core/match/resolve";
import {
  buildMockParts,
  type MockVariant,
} from "@/runtime/interceptor/respond";

/** The form rows are structurally `KeyValueRow` from the UI kit. */
export interface TestHeaderRow {
  key: string;
  value: string;
  enabled: boolean;
}

export interface TestRequestForm {
  /** Page whose groups and sites the request is resolved for. */
  pageUrl: string;
  method: string;
  /** Absolute or relative to `pageUrl` (SPEC §4.2). */
  url: string;
  headers: TestHeaderRow[];
  body: string;
}

export interface VariantTrace {
  variantId: string;
  variantName: string;
  pass: boolean;
  /** Condition engine lines, prefixed `pass:` or `fail:` (SPEC §6). */
  lines: string[];
}

export type PreviewResponse =
  | {
      kind: "mock";
      status: number;
      statusText: string;
      headers: Array<[string, string]>;
      body: string;
      /** How an NDJSON body plays; `null` for other bodies. */
      stream: string | null;
    }
  | { kind: "passthrough" }
  | { kind: "failure"; failure: "network-error" | "timeout" | "abort" };

export interface MatchCandidate {
  groupName: string;
  endpointName: string;
  method: string;
  pattern: string;
  /** Leading literal path segments shared with the request. */
  sharedSegments: number;
}

export type TestPreview =
  | { kind: "empty" }
  | { kind: "invalid"; message: string }
  | { kind: "disabled" }
  | { kind: "no-match"; candidates: MatchCandidate[] }
  | {
      kind: "matched";
      groupName: string;
      endpointName: string;
      method: string;
      pattern: string;
      variantName: string;
      reason: string;
      trace: VariantTrace[];
      response: PreviewResponse;
    };

/**
 * Concrete page URL for a group site pattern: `https://*.a.dev/*` becomes
 * `https://a.dev/`, which is a valid base for relative request URLs.
 */
export function pageUrlForSite(site: string): string {
  const match = /^([a-z*][a-z0-9+.-]*):\/\/([^/]*)(\/.*)$/i.exec(site.trim());
  if (match === null) return site.trim();

  const scheme = (match[1] ?? "").toLowerCase() === "*" ? "https" : match[1];
  const host = (match[2] ?? "").replace(/^\*\./, "");
  const path = (match[3] ?? "/").split("*")[0] || "/";

  if (scheme === undefined || host === "" || host === "*") {
    return "https://example.com/";
  }
  return `${scheme}://${host}${path.startsWith("/") ? path : `/${path}`}`;
}

/** Enabled, non-empty rows as runtime-style lower-cased headers. */
export function headersFromRows(rows: TestHeaderRow[]): Record<string, string> {
  const headers: Record<string, string> = {};
  const source = rows
    .filter((row) => row.enabled && row.key.trim() !== "")
    .map((row) => [row.key.trim(), row.value] as [string, string]);

  // `Headers` combines repeated keys and validates names exactly like fetch.
  new Headers(source).forEach((value, key) => {
    headers[key] = value;
  });
  return headers;
}

/**
 * Build the `MockRequest` the interceptor would hand to `resolveRequest`
 * (SPEC §4.5). `error` is set when the form cannot be turned into a request.
 */
export function buildTestRequest(form: TestRequestForm): {
  request: MockRequest | null;
  error: string | null;
} {
  const pageUrl = form.pageUrl.trim();
  const url = form.url.trim();
  if (pageUrl === "" || url === "") return { request: null, error: null };

  try {
    new URL(pageUrl);
  } catch {
    return { request: null, error: "Page URL is not a valid URL." };
  }

  let absolute: string;
  try {
    absolute = normalizeRequestUrl(url, pageUrl);
  } catch {
    return { request: null, error: "Request URL is not a valid URL." };
  }

  let headers: Record<string, string>;
  try {
    headers = headersFromRows(form.headers);
  } catch {
    return { request: null, error: "A request header is not valid." };
  }

  return {
    request: {
      method: form.method.toUpperCase(),
      url: absolute,
      headers,
      cookies: cookiesFromHeaders(headers),
      body: requestBodyFromText(form.body, headers),
    },
    error: null,
  };
}

/** `MockRequest` body from the editor text, matching SPEC §4.5 semantics. */
export function requestBodyFromText(
  raw: string,
  headers: Record<string, string>,
): RequestBody {
  if (raw.trim() === "") return { kind: "none" };

  const contentType = (headers["content-type"] ?? "").toLowerCase();
  if (contentType.includes("json")) {
    try {
      return { kind: "json", value: JSON.parse(raw), raw };
    } catch {
      return { kind: "text", raw };
    }
  }
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const fields: Record<string, string | string[]> = {};
    for (const [key, value] of new URLSearchParams(raw)) {
      const previous = fields[key];
      if (previous === undefined) fields[key] = value;
      else if (Array.isArray(previous)) previous.push(value);
      else fields[key] = [previous, value];
    }
    return { kind: "form", fields };
  }
  return { kind: "text", raw };
}

/** The preview has no `document.cookie`, so the `cookie` header stands in. */
function cookiesFromHeaders(
  headers: Record<string, string>,
): Record<string, string> {
  const cookies: Record<string, string> = {};
  for (const part of (headers.cookie ?? "").split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name) cookies[name] = rest.join("=");
  }
  return cookies;
}

/** The resolution plus the rendered result, or why nothing matched. */
export function previewTestRequest(
  state: HammockState,
  form: TestRequestForm,
): TestPreview {
  const { request, error } = buildTestRequest(form);
  if (error !== null) return { kind: "invalid", message: error };
  if (request === null) return { kind: "empty" };

  const ruleset = compileRuleset(state, form.pageUrl.trim());
  if (!ruleset.enabled) return { kind: "disabled" };

  const resolution = resolveRequest(ruleset, request, {
    hitCount: () => 0,
    random: Math.random,
  });
  if (resolution.kind === "none") {
    return {
      kind: "no-match",
      candidates: nearestCandidates(ruleset, request),
    };
  }

  return describeResolution(resolution.endpoint, resolution, request);
}

function describeResolution(
  endpoint: CompiledEndpoint,
  resolution: Extract<Resolution, { kind: "variant" }>,
  request: MockRequest,
): TestPreview {
  try {
    return {
      kind: "matched",
      groupName: endpoint.groupName,
      endpointName: endpoint.endpointName,
      method: endpoint.method,
      pattern: patternText(endpoint.matcher),
      variantName: resolution.variant.name,
      reason: resolution.reason,
      trace: traceFor(endpoint, resolution.variant, request, resolution.params),
      response: renderedResponse(
        endpoint,
        resolution.variant,
        request,
        resolution.params,
      ),
    };
  } catch {
    return {
      kind: "invalid",
      message: "The matched response could not be rendered.",
    };
  }
}

/**
 * Conditions the resolver evaluated: every conditional variant up to and
 * including the chosen one, or all of them when an unconditional variant won.
 */
function traceFor(
  endpoint: CompiledEndpoint,
  chosen: Variant,
  request: MockRequest,
  params: Record<string, string>,
): VariantTrace[] {
  const traces: VariantTrace[] = [];
  for (const variant of endpoint.variants) {
    if (variant.conditions === null) continue;
    const evaluation = evaluate(
      variant.conditions,
      request,
      params,
      0,
      endpoint.variables,
    );
    traces.push({
      variantId: variant.id,
      variantName: variant.name,
      pass: evaluation.pass,
      lines: evaluation.trace,
    });
    if (variant.id === chosen.id) break;
  }
  return traces;
}

function renderedResponse(
  endpoint: CompiledEndpoint,
  variant: Variant,
  request: MockRequest,
  params: Record<string, string>,
): PreviewResponse {
  if (variant.response.kind === "passthrough") {
    return { kind: "passthrough" };
  }
  if (variant.response.kind === "failure") {
    return { kind: "failure", failure: variant.response.failure };
  }

  const parts = buildMockParts(
    variant as MockVariant,
    endpoint,
    request,
    params,
  );

  return {
    kind: "mock",
    status: parts.status,
    statusText: parts.statusText,
    headers: Array.from(parts.headers.entries()),
    body:
      parts.body === null
        ? ""
        : typeof parts.body === "string"
          ? parts.body
          : "[binary body]",
    stream:
      parts.stream !== null && variant.response.body.type === "ndjson"
        ? describeStream(variant.response.body)
        : null,
  };
}

/**
 * Up to three endpoints with a compatible method, closest by shared literal
 * path prefix, then ruleset order (SPEC §10).
 */
export function nearestCandidates(
  ruleset: CompiledRuleset,
  request: MockRequest,
): MatchCandidate[] {
  const method = request.method.toUpperCase();
  const requestSegments = pathSegments(request.url);

  return ruleset.endpoints
    .map((endpoint, index) => ({
      endpoint,
      index,
      sharedSegments: sharedLiteralPrefix(endpoint.matcher, requestSegments),
    }))
    .filter(
      ({ endpoint }) => endpoint.method === "ANY" || endpoint.method === method,
    )
    .sort((a, b) => b.sharedSegments - a.sharedSegments || a.index - b.index)
    .slice(0, 3)
    .map(({ endpoint, sharedSegments }) => ({
      groupName: endpoint.groupName,
      endpointName: endpoint.endpointName,
      method: endpoint.method,
      pattern: patternText(endpoint.matcher),
      sharedSegments,
    }));
}

function pathSegments(url: string): string[] {
  try {
    return new URL(url).pathname.split("/").filter(Boolean);
  } catch {
    return [];
  }
}

function sharedLiteralPrefix(
  matcher: UrlMatcher,
  requestSegments: string[],
): number {
  if (matcher.kind !== "path") return 0;

  let shared = 0;
  for (let index = 0; index < matcher.segments.length; index += 1) {
    const token = matcher.segments[index];
    if (
      token === undefined ||
      token === "**" ||
      token === "*" ||
      token.startsWith(":")
    ) {
      break;
    }
    if (token !== requestSegments[index]) break;
    shared += 1;
  }
  return shared;
}

export function patternText(matcher: UrlMatcher): string {
  if (matcher.kind === "regex") return `/${matcher.source}/`;
  const path = `/${matcher.segments.join("/")}`;
  return matcher.origin === null ? path : `${matcher.origin}${path}`;
}
