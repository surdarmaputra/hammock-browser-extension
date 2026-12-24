import { nanoid } from "nanoid";
import { z } from "zod";

import {
  HTTP_METHODS,
  type Body,
  type Endpoint,
  type Header,
  type HttpMethod,
  type Variant,
} from "@/core/model";
import { isNdjsonContentType, ndjsonBodyFrom } from "@/core/ndjson";
import type { ImportResult } from "./types";

/** A body larger than this is not imported; the variant keeps an empty body. */
export const MAX_BODY_BYTES = 1024 * 1024;

const HarHeaderSchema = z.object({
  name: z.string(),
  value: z.string(),
});

const HarContentSchema = z.object({
  mimeType: z.string().optional(),
  encoding: z.string().optional(),
  text: z.string().optional(),
  size: z.number().optional(),
});
type HarContent = z.infer<typeof HarContentSchema>;

const HarEntrySchema = z.object({
  _resourceType: z.string().optional(),
  request: z.object({
    method: z.string(),
    url: z.string(),
  }),
  response: z.object({
    status: z.number(),
    statusText: z.string().optional(),
    headers: z.array(HarHeaderSchema).optional(),
    content: HarContentSchema.optional(),
  }),
});
type HarEntry = z.infer<typeof HarEntrySchema>;

const HarArchiveSchema = z.object({
  log: z.object({ entries: z.array(z.unknown()) }),
});

/**
 * The content types that identify an API call when the HAR has no
 * `_resourceType` (Firefox and some exporters omit it). HTML, CSS and
 * JavaScript are text too, so only JSON and plain text count here.
 */
const API_MIME_TYPE =
  /^(?:application\/(?:[\w.+-]+\+)?json|text\/json|text\/plain)(?:;|$)/i;

/**
 * Response headers that describe the recorded transfer and would corrupt a
 * mock served from the decoded body. Everything else (content-type included)
 * is kept.
 */
const TRANSFER_HEADERS = new Set([
  "connection",
  "content-encoding",
  "content-length",
  "keep-alive",
  "proxy-connection",
  "transfer-encoding",
]);

interface Candidate {
  entry: HarEntry;
  method: HttpMethod;
  url: URL;
}

interface EndpointBucket {
  origin: string;
  method: HttpMethod;
  path: string;
  variants: Variant[];
  variantKeys: Set<string>;
  variantNames: Set<string>;
}

function describeInvalid(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "The file is not a valid HAR archive.";
  const path = issue.path.join(".");
  return path
    ? `The file is not a valid HAR archive at ${path}: ${issue.message}.`
    : `The file is not a valid HAR archive: ${issue.message}.`;
}

function parseMethod(value: string): HttpMethod | null {
  const method = value.toUpperCase();
  return (HTTP_METHODS as readonly string[]).includes(method)
    ? (method as HttpMethod)
    : null;
}

/**
 * A HAR records XHR/fetch under `_resourceType`. Without it, fall back to the
 * response content type so a HAR from another exporter still imports its API
 * calls.
 */
function isApiCall(entry: HarEntry): boolean {
  const resourceType = entry._resourceType?.trim().toLowerCase();
  if (resourceType === "xhr" || resourceType === "fetch") return true;
  return API_MIME_TYPE.test(entry.response.content?.mimeType?.trim() ?? "");
}

/** Matching ignores a trailing slash, so `/users/` and `/users` share a URL. */
function normalizePath(pathname: string): string {
  if (pathname === "/" || !pathname.endsWith("/")) return pathname || "/";
  return pathname.replace(/\/+$/, "") || "/";
}

function isTextMime(mimeType: string): boolean {
  const mime = mimeType.split(";")[0]!.trim().toLowerCase();
  if (!mime) return true;
  return (
    mime.startsWith("text/") ||
    mime.endsWith("+json") ||
    mime.endsWith("+xml") ||
    mime === "application/json" ||
    mime === "application/xml" ||
    mime === "application/javascript" ||
    mime === "application/x-javascript" ||
    mime === "application/ecmascript"
  );
}

function textBody(content: string, mimeType: string): Body {
  return (
    ndjsonBodyFrom(content, mimeType) ?? {
      type: textBodyType(mimeType),
      content,
    }
  );
}

function textBodyType(mimeType: string): "json" | "html" | "xml" | "text" {
  const mime = mimeType.toLowerCase();
  if (mime.includes("json")) return "json";
  if (mime.includes("html")) return "html";
  if (mime.includes("xml")) return "xml";
  return "text";
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.ceil(bytes / 1024))} KB`;
}

function decodeBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function fileNameFor(url: string): string {
  try {
    const segment = new URL(url).pathname.split("/").filter(Boolean).pop();
    return segment ? decodeURIComponent(segment) : "response.bin";
  } catch {
    return "response.bin";
  }
}

interface MappedBody {
  body: Body;
  warning: string | null;
}

function tooLargeBody(bytes: number, request: string): MappedBody {
  return {
    body: { type: "empty" },
    warning: `Skipped the ${formatBytes(bytes)} response body for ${request} (over 1 MB).`,
  };
}

/**
 * Decode a HAR `content` into a variant body. Base64 content is decoded; a
 * body over the limit is skipped, leaving the variant with an empty body and
 * a warning.
 */
function mapBody(
  content: HarContent | undefined,
  url: string,
  request: string,
): MappedBody {
  if (!content || content.text === undefined) {
    return { body: { type: "empty" }, warning: null };
  }

  const mimeType = content.mimeType?.trim() ?? "";
  if (content.size !== undefined && content.size > MAX_BODY_BYTES) {
    return tooLargeBody(content.size, request);
  }

  if (content.encoding?.toLowerCase() === "base64") {
    let bytes: Uint8Array;
    try {
      bytes = decodeBase64(content.text);
    } catch {
      return {
        body: { type: "empty" },
        warning: `Skipped an unreadable base64 body for ${request}.`,
      };
    }
    if (bytes.byteLength > MAX_BODY_BYTES) {
      return tooLargeBody(bytes.byteLength, request);
    }
    if (!isTextMime(mimeType) && !isNdjsonContentType(mimeType)) {
      return {
        body: {
          type: "binary",
          base64: content.text,
          mimeType: mimeType || "application/octet-stream",
          fileName: fileNameFor(url),
        },
        warning: null,
      };
    }
    return {
      body: textBody(new TextDecoder().decode(bytes), mimeType),
      warning: null,
    };
  }

  const byteLength = new TextEncoder().encode(content.text).byteLength;
  if (byteLength > MAX_BODY_BYTES) {
    return tooLargeBody(byteLength, request);
  }
  return {
    body: textBody(content.text, mimeType),
    warning: null,
  };
}

function mapHeaders(headers: HarEntry["response"]["headers"]): Header[] {
  return (headers ?? [])
    .filter(
      (header) =>
        header.name.trim() !== "" &&
        !TRANSFER_HEADERS.has(header.name.trim().toLowerCase()),
    )
    .map((header) => ({
      id: nanoid(),
      key: header.name,
      value: header.value,
      enabled: true,
    }));
}

function uniqueVariantName(base: string, used: Set<string>): string {
  if (!used.has(base)) return base;
  let index = 2;
  while (used.has(`${base} (${index})`)) index += 1;
  return `${base} (${index})`;
}

/**
 * Parse a HAR 1.2 archive (SPEC §9). Every distinct response (status + body)
 * for one method and path becomes a variant; the origin of the imported calls
 * becomes `{{baseUrl}}` in a single environment.
 */
export async function parseHar(text: string): Promise<ImportResult> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("The file is not valid JSON.");
  }

  const archive = HarArchiveSchema.safeParse(raw);
  if (!archive.success) {
    throw new Error(describeInvalid(archive.error));
  }

  const warnings: string[] = [];
  const candidates: Candidate[] = [];
  let malformed = 0;
  let unanswered = 0;

  for (const rawEntry of archive.data.log.entries) {
    const parsed = HarEntrySchema.safeParse(rawEntry);
    if (!parsed.success) {
      malformed += 1;
      continue;
    }
    const entry = parsed.data;
    if (!isApiCall(entry)) continue;

    const method = parseMethod(entry.request.method);
    let url: URL;
    try {
      url = new URL(entry.request.url);
    } catch {
      malformed += 1;
      continue;
    }
    if (
      method === null ||
      (url.protocol !== "http:" && url.protocol !== "https:")
    ) {
      continue;
    }
    if (entry.response.status < 100) {
      unanswered += 1;
      continue;
    }

    candidates.push({ entry, method, url });
  }

  if (malformed > 0) {
    warnings.push(
      malformed === 1
        ? "Skipped 1 entry that is not a valid HAR entry."
        : `Skipped ${malformed} entries that are not valid HAR entries.`,
    );
  }
  if (unanswered > 0) {
    warnings.push(
      unanswered === 1
        ? "Skipped 1 request that received no response."
        : `Skipped ${unanswered} requests that received no response.`,
    );
  }

  if (candidates.length === 0) {
    throw new Error(
      "The HAR file contains no XHR or fetch requests to import.",
    );
  }

  const originCounts = new Map<string, number>();
  for (const candidate of candidates) {
    originCounts.set(
      candidate.url.origin,
      (originCounts.get(candidate.url.origin) ?? 0) + 1,
    );
  }
  let primaryOrigin = "";
  let primaryCount = -1;
  for (const [origin, count] of originCounts) {
    if (count > primaryCount) {
      primaryOrigin = origin;
      primaryCount = count;
    }
  }

  const buckets = new Map<string, EndpointBucket>();
  for (const { entry, method, url } of candidates) {
    const path = normalizePath(url.pathname);
    const key = `${url.origin}\n${method}\n${path}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        origin: url.origin,
        method,
        path,
        variants: [],
        variantKeys: new Set(),
        variantNames: new Set(),
      };
      buckets.set(key, bucket);
    }

    const request = `${method} ${url.href}`;
    const mapped = mapBody(entry.response.content, url.href, request);
    if (mapped.warning) warnings.push(mapped.warning);

    const status = entry.response.status;
    const statusText = entry.response.statusText ?? "";
    const dedupeKey = `${status}\n${JSON.stringify(mapped.body)}`;
    if (bucket.variantKeys.has(dedupeKey)) continue;
    bucket.variantKeys.add(dedupeKey);

    const name = uniqueVariantName(
      `${status} ${statusText}`.trim(),
      bucket.variantNames,
    );
    bucket.variantNames.add(name);
    bucket.variants.push({
      id: nanoid(),
      name,
      conditions: null,
      response: {
        kind: "mock",
        status,
        statusText,
        headers: mapHeaders(entry.response.headers),
        body: mapped.body,
        delay: { mode: "none" },
      },
    });
  }

  const endpoints: Endpoint[] = [];
  for (const bucket of buckets.values()) {
    const endpointUrl =
      bucket.origin === primaryOrigin
        ? `{{baseUrl}}${bucket.path}`
        : `${bucket.origin}${bucket.path}`;
    const firstVariant = bucket.variants[0]!;
    endpoints.push({
      id: nanoid(),
      name: `${bucket.method} ${bucket.path}`,
      enabled: true,
      method: bucket.method,
      url: endpointUrl,
      urlMatch: "path",
      tags: [],
      selection: "active",
      activeVariantId: firstVariant.id,
      variants: bucket.variants,
    });
  }

  const otherOrigins = [...originCounts.entries()].filter(
    ([origin]) => origin !== primaryOrigin,
  );
  if (otherOrigins.length > 0) {
    const total = otherOrigins.reduce((sum, [, count]) => sum + count, 0);
    warnings.push(
      `{{baseUrl}} is ${primaryOrigin}; ${total === 1 ? "1 request" : `${total} requests`} from ${otherOrigins
        .map(([origin]) => origin)
        .join(", ")} keep absolute URLs.`,
    );
  }

  const hostname = new URL(primaryOrigin).hostname || "HAR import";
  return {
    groupName: hostname,
    endpoints,
    environments: [
      {
        id: nanoid(),
        name: hostname,
        variables: [
          {
            id: nanoid(),
            key: "baseUrl",
            value: primaryOrigin,
            enabled: true,
          },
        ],
      },
    ],
    variables: [],
    warnings,
  };
}
