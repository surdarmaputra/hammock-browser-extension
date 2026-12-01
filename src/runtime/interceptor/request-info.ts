/**
 * Build the `MockRequest` shape from page requests (SPEC §4.2, §4.5).
 *
 * Shared by the fetch and XHR mocks so conditions and templates see the same
 * body: JSON parsed, forms (FormData and urlencoded) as fields, text raw and
 * everything else as binary.
 */

import type { MockRequest, RequestBody } from "@/core/match/resolve";
import { normalizeRequestUrl } from "@/core/match/url";

export type XhrBody = Document | XMLHttpRequestBodyInit | null;

/** Build the request shape `resolveRequest` expects from `fetch` (SPEC §4.5). */
export async function mockRequestFromFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<MockRequest> {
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
    body: await fetchBody(isRequest ? input : undefined, init, headers),
  };
}

/** Build the request shape `resolveRequest` expects from XHR (SPEC §4.5). */
export function mockRequestFromXhr(
  method: string,
  url: string,
  headers: Record<string, string>,
  body: XhrBody,
): MockRequest {
  return {
    method: method.toUpperCase(),
    url: normalizeRequestUrl(url, location.href),
    headers,
    cookies: readCookies(),
    body: requestBodyFromXhr(body, headers),
  };
}

async function fetchBody(
  request: Request | undefined,
  init: RequestInit | undefined,
  headers: Record<string, string>,
): Promise<RequestBody> {
  if (init?.body !== undefined && init.body !== null) {
    return bodyFromInit(init.body, headers);
  }
  if (request === undefined) return { kind: "none" };
  return bodyFromRequest(request, headers);
}

async function bodyFromInit(
  body: BodyInit,
  headers: Record<string, string>,
): Promise<RequestBody> {
  if (typeof body === "string") return textBody(body, headers);
  if (body instanceof URLSearchParams) {
    return { kind: "form", fields: fieldsFromSearchParams(body) };
  }
  if (body instanceof FormData) {
    return { kind: "form", fields: fieldsFromFormData(body) };
  }
  if (body instanceof Blob) {
    if (!isTextual(body.type)) return { kind: "binary" };
    try {
      return textBody(await body.text(), headers);
    } catch {
      return { kind: "binary" };
    }
  }
  // ArrayBuffers, views and streams stay binary: reading a stream here would
  // consume the body the caller still needs for a passthrough.
  return { kind: "binary" };
}

async function bodyFromRequest(
  request: Request,
  headers: Record<string, string>,
): Promise<RequestBody> {
  if (request.body === null) return { kind: "none" };

  const contentType = (headers["content-type"] ?? "").toLowerCase();
  let clone: Request;
  try {
    clone = request.clone();
  } catch {
    return { kind: "binary" };
  }

  if (contentType.includes("multipart/form-data")) {
    try {
      return {
        kind: "form",
        fields: fieldsFromFormData(await clone.formData()),
      };
    } catch {
      return { kind: "binary" };
    }
  }
  if (!isTextual(contentType)) return { kind: "binary" };

  try {
    return textBody(await clone.text(), headers);
  } catch {
    return { kind: "binary" };
  }
}

function requestBodyFromXhr(
  body: XhrBody,
  headers: Record<string, string>,
): RequestBody {
  if (body === null || body === undefined) return { kind: "none" };
  if (typeof body === "string") return textBody(body, headers);
  if (body instanceof URLSearchParams) {
    return { kind: "form", fields: fieldsFromSearchParams(body) };
  }
  if (body instanceof FormData) {
    return { kind: "form", fields: fieldsFromFormData(body) };
  }
  if (body instanceof Document) {
    return { kind: "text", raw: new XMLSerializer().serializeToString(body) };
  }
  return { kind: "binary" };
}

/** JSON and urlencoded strings are parsed; everything textual stays raw. */
function textBody(raw: string, headers: Record<string, string>): RequestBody {
  const contentType = (headers["content-type"] ?? "").toLowerCase();
  if (contentType.includes("json")) {
    try {
      return { kind: "json", value: JSON.parse(raw), raw };
    } catch {
      return { kind: "text", raw };
    }
  }
  if (contentType.includes("application/x-www-form-urlencoded")) {
    return {
      kind: "form",
      fields: fieldsFromSearchParams(new URLSearchParams(raw)),
    };
  }
  return { kind: "text", raw };
}

function fieldsFromSearchParams(
  params: URLSearchParams,
): Record<string, string | string[]> {
  const fields: Record<string, string | string[]> = {};
  params.forEach((value, key) => appendField(fields, key, value));
  return fields;
}

function fieldsFromFormData(
  formData: FormData,
): Record<string, string | string[]> {
  const fields: Record<string, string | string[]> = {};
  formData.forEach((value, key) => {
    if (typeof value !== "string") return;
    appendField(fields, key, value);
  });
  return fields;
}

function appendField(
  fields: Record<string, string | string[]>,
  key: string,
  value: string,
): void {
  const previous = fields[key];
  if (previous === undefined) {
    fields[key] = value;
  } else if (Array.isArray(previous)) {
    previous.push(value);
  } else {
    fields[key] = [previous, value];
  }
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

/** Whether a body with this MIME type can be represented as text. */
function isTextual(mime: string): boolean {
  return /json|text\/|xml|javascript|html|x-www-form-urlencoded/i.test(mime);
}
