/**
 * Turn a `mock` variant into the parts of a page response (SPEC §7.1).
 *
 * Kept free of `fetch`/`XMLHttpRequest` so the XHR mocker (SPEC §7.2) can
 * reuse it.
 */

import type { CompiledEndpoint } from "@/core/compile";
import { lineDelay, ndjsonText, type NdjsonBody } from "@/core/ndjson";
import type { Delay, Variant, VariantResponse } from "@/core/model";
import type { MockRequest } from "@/core/match/resolve";
import { renderRequestTemplate, type TemplateContext } from "@/core/template";

/** A variant whose response is a mock; the runtime narrows before calling. */
export type MockVariant = Variant & {
  response: Extract<VariantResponse, { kind: "mock" }>;
};

export interface MockParts {
  status: number;
  statusText: string;
  headers: Headers;
  /** The whole body, also when `stream` delivers it line by line. */
  body: BodyInit | null;
  stream: StreamPlan | null;
}

/** How to deliver an NDJSON body (SPEC §7.4). */
export interface StreamPlan {
  lines: { render: () => string; delay: Delay }[];
  playback: "auto" | "manual";
  end: "close" | "error" | "open";
}

/** Statuses that must not carry a body (SPEC §7.1). */
const NULL_BODY_STATUSES = new Set([204, 205, 304]);

const DEFAULT_CONTENT_TYPES: Record<string, string> = {
  json: "application/json",
  text: "text/plain",
  html: "text/html",
  xml: "application/xml",
  ndjson: "application/x-ndjson",
};

/** Standard reason phrases; `""` in a variant means "use the standard one". */
const REASON_PHRASES: Record<number, string> = {
  100: "Continue",
  101: "Switching Protocols",
  200: "OK",
  201: "Created",
  202: "Accepted",
  203: "Non-Authoritative Information",
  204: "No Content",
  205: "Reset Content",
  206: "Partial Content",
  207: "Multi-Status",
  208: "Already Reported",
  226: "IM Used",
  300: "Multiple Choices",
  301: "Moved Permanently",
  302: "Found",
  303: "See Other",
  304: "Not Modified",
  305: "Use Proxy",
  307: "Temporary Redirect",
  308: "Permanent Redirect",
  400: "Bad Request",
  401: "Unauthorized",
  402: "Payment Required",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  406: "Not Acceptable",
  407: "Proxy Authentication Required",
  408: "Request Timeout",
  409: "Conflict",
  410: "Gone",
  411: "Length Required",
  412: "Precondition Failed",
  413: "Content Too Large",
  414: "URI Too Long",
  415: "Unsupported Media Type",
  416: "Range Not Satisfiable",
  417: "Expectation Failed",
  418: "I'm a teapot",
  421: "Misdirected Request",
  422: "Unprocessable Content",
  423: "Locked",
  424: "Failed Dependency",
  425: "Too Early",
  426: "Upgrade Required",
  428: "Precondition Required",
  429: "Too Many Requests",
  431: "Request Header Fields Too Large",
  451: "Unavailable For Legal Reasons",
  500: "Internal Server Error",
  501: "Not Implemented",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
  505: "HTTP Version Not Supported",
  506: "Variant Also Negotiates",
  507: "Insufficient Storage",
  508: "Loop Detected",
  510: "Not Extended",
  511: "Network Authentication Required",
};

/** Build the status, headers and body of a mock response (SPEC §7.1). */
export function buildMockParts(
  variant: MockVariant,
  endpoint: CompiledEndpoint,
  req: MockRequest,
  params: Record<string, string>,
): MockParts {
  const context: TemplateContext = {
    variables: endpoint.variables,
    request: req,
    params,
  };

  const {
    status,
    statusText,
    headers: variantHeaders,
    body,
  } = variant.response;
  const headers = new Headers();
  for (const header of variantHeaders) {
    if (!header.enabled) continue;
    headers.set(header.key, renderRequestTemplate(header.value, context).text);
  }

  const contentType =
    body.type === "binary" ? body.mimeType : DEFAULT_CONTENT_TYPES[body.type];
  if (contentType !== undefined && !headers.has("content-type")) {
    headers.set("content-type", contentType);
  }

  const hasBody = !NULL_BODY_STATUSES.has(status);
  return {
    status,
    statusText: statusText || (REASON_PHRASES[status] ?? ""),
    headers,
    body: hasBody ? renderBody(body, context) : null,
    stream:
      hasBody && body.type === "ndjson" ? streamPlan(body, context) : null,
  };
}

/** Delay before the response is delivered (SPEC §3 `Delay`). */
export function responseDelayMs(delay: Delay): number {
  if (delay.mode === "none") return 0;
  if (delay.mode === "fixed") return Math.max(0, delay.ms);
  const min = Math.max(0, delay.minMs);
  const span = Math.max(0, delay.maxMs - min);
  return min + Math.random() * span;
}

function streamPlan(body: NdjsonBody, context: TemplateContext): StreamPlan {
  return {
    lines: body.lines.map((line) => ({
      // Rendered when sent, so `{{$now}}` differs between lines.
      render: () => `${renderRequestTemplate(line.text, context).text}\n`,
      delay: lineDelay(body, line),
    })),
    playback: body.playback,
    end: body.end,
  };
}

function renderBody(
  body: MockVariant["response"]["body"],
  context: TemplateContext,
): BodyInit | null {
  if (body.type === "empty") return null;
  if (body.type === "binary") return decodeBase64(body.base64);
  if (body.type === "ndjson") {
    return body.lines.length === 0
      ? ""
      : `${renderRequestTemplate(ndjsonText(body), context).text}\n`;
  }
  return renderRequestTemplate(body.content, context).text;
}

function decodeBase64(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}
