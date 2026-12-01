import { nanoid } from "nanoid";
import { parse as parseShell, type ParseEntry } from "shell-quote";

import type {
  ConditionGroup,
  Endpoint,
  Environment,
  Header,
  HttpMethod,
  Variant,
} from "@/core/model";
import { HTTP_METHODS } from "@/core/model";
import type { ImportResult } from "./types";

/** One cURL command, parsed into the request it describes (SPEC §9). */
export interface CurlRequest {
  method: HttpMethod;
  /** Absolute URL including the query, with `-G` data appended. */
  url: string;
  headers: { key: string; value: string }[];
  body: string | null;
  warnings: string[];
}

/** A response observed by the import dialog's "capture" option. */
export interface CapturedResponse {
  status: number;
  statusText: string;
  headers: { key: string; value: string }[];
  body: string;
  contentType: string | null;
}

const CURL_NAMES: Record<string, true> = {
  curl: true,
  "curl.exe": true,
};

const VALUE_FLAGS: Record<string, true> = {
  "-X": true,
  "--request": true,
  "-H": true,
  "--header": true,
  "-d": true,
  "--data": true,
  "--data-ascii": true,
  "--data-raw": true,
  "--data-binary": true,
  "--data-urlencode": true,
  "--url": true,
  "-u": true,
  "--user": true,
  "-b": true,
  "--cookie": true,
};

const DATA_FLAGS: Record<string, true> = {
  "-d": true,
  "--data": true,
  "--data-ascii": true,
  "--data-raw": true,
  "--data-binary": true,
  "--data-urlencode": true,
};

/** Valid cURL options that have no effect on the imported endpoint. */
const IGNORED_FLAGS: Record<string, true> = {
  "--compressed": true,
  "--silent": true,
  "-s": true,
  "--show-error": true,
  "-S": true,
  "--insecure": true,
  "-k": true,
  "--location": true,
  "-L": true,
  "--include": true,
  "-i": true,
  "--verbose": true,
  "-v": true,
  "--fail": true,
  "-f": true,
  "--globoff": true,
  "--http1.1": true,
  "--http2": true,
  "--http2-prior-knowledge": true,
  "--raw": true,
  "--path-as-is": true,
  "--no-progress-meter": true,
};

/** Ignored options that consume the next token. */
const IGNORED_VALUE_FLAGS: Record<string, true> = {
  "-o": true,
  "--output": true,
  "-A": true,
  "--user-agent": true,
  "-e": true,
  "--referer": true,
  "-m": true,
  "--max-time": true,
  "--connect-timeout": true,
  "-x": true,
  "--proxy": true,
  "-F": true,
  "--form": true,
  "--form-string": true,
  "-T": true,
  "--upload-file": true,
  "--retry": true,
  "--retry-delay": true,
  "--cacert": true,
  "--cert": true,
  "-E": true,
  "--key": true,
  "--resolve": true,
  "--interface": true,
  "--dns-servers": true,
  "--limit-rate": true,
};

/** Headers fetch refuses to set; capture drops them instead of failing. */
const FORBIDDEN_CAPTURE_HEADERS: Record<string, true> = {
  "accept-charset": true,
  "accept-encoding": true,
  "access-control-request-headers": true,
  "access-control-request-method": true,
  connection: true,
  "content-length": true,
  cookie: true,
  cookie2: true,
  date: true,
  dnt: true,
  expect: true,
  host: true,
  "keep-alive": true,
  origin: true,
  referer: true,
  te: true,
  trailer: true,
  "transfer-encoding": true,
  upgrade: true,
  "user-agent": true,
  via: true,
};

/** Transport headers a mock response should not replay. */
const TRANSPORT_RESPONSE_HEADERS: Record<string, true> = {
  connection: true,
  "content-encoding": true,
  "content-length": true,
  "keep-alive": true,
  "proxy-connection": true,
  "transfer-encoding": true,
};

interface AnsiCString {
  value: string;
  end: number;
}

/**
 * Read a `$'...'` string starting at the opening quote. Bash ANSI-C quoting
 * decodes escapes that `shell-quote` leaves alone, so the importer handles
 * them before tokenising.
 */
function readAnsiC(script: string, start: number): AnsiCString {
  let value = "";
  let index = start + 1;
  while (index < script.length) {
    const char = script[index]!;
    if (char === "'") return { value, end: index + 1 };
    if (char !== "\\") {
      value += char;
      index += 1;
      continue;
    }

    const escaped = script[index + 1];
    if (escaped === undefined) break;
    index += 2;
    switch (escaped) {
      case "a":
        value += "\u0007";
        break;
      case "b":
        value += "\b";
        break;
      case "e":
      case "E":
        value += "\u001B";
        break;
      case "f":
        value += "\f";
        break;
      case "n":
        value += "\n";
        break;
      case "r":
        value += "\r";
        break;
      case "t":
        value += "\t";
        break;
      case "v":
        value += "\v";
        break;
      case "\\":
      case "'":
      case '"':
      case "?":
        value += escaped;
        break;
      case "x": {
        const hex = /^[0-9a-fA-F]{1,2}/.exec(script.slice(index));
        if (hex) {
          value += String.fromCharCode(Number.parseInt(hex[0], 16));
          index += hex[0].length;
        } else {
          value += "\\x";
        }
        break;
      }
      case "u":
      case "U": {
        const length = escaped === "u" ? 4 : 8;
        const hex = new RegExp(`^[0-9a-fA-F]{1,${length}}`).exec(
          script.slice(index),
        );
        if (hex) {
          value += String.fromCodePoint(Number.parseInt(hex[0], 16));
          index += hex[0].length;
        } else {
          value += `\\${escaped}`;
        }
        break;
      }
      case "\n":
        break;
      case "\r":
        if (script[index] === "\n") index += 1;
        break;
      default: {
        const octal = /^[0-7]{1,3}/.exec(`${escaped}${script.slice(index)}`);
        if (octal) {
          value += String.fromCharCode(Number.parseInt(octal[0], 8));
          index += octal[0].length - 1;
        } else {
          value += `\\${escaped}`;
        }
      }
    }
  }
  throw new Error("The command has an unterminated $'...' string.");
}

/** Re-emit a decoded `$'...'` value as a plain shell single-quoted string. */
function quoteForShell(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

/**
 * Normalise bash line continuations and ANSI-C quoting
 * (`$'...'`, produced by Chrome and Firefox for bodies with newlines or
 * quotes) into the syntax `shell-quote` understands.
 */
function normalizeScript(script: string): string {
  let result = "";
  let index = 0;
  let quote: "'" | '"' | null = null;
  while (index < script.length) {
    const char = script[index]!;

    if (quote === "'") {
      result += char;
      index += 1;
      if (char === "'") quote = null;
      continue;
    }

    if (char === "\\") {
      const next = script[index + 1];
      if (next === "\n") {
        index += 2;
        continue;
      }
      if (next === "\r" && script[index + 2] === "\n") {
        index += 3;
        continue;
      }
      result += char + (next ?? "");
      index += next === undefined ? 1 : 2;
      continue;
    }

    if (quote === null && char === "$" && script[index + 1] === "'") {
      const ansi = readAnsiC(script, index + 1);
      result += quoteForShell(ansi.value);
      index = ansi.end;
      continue;
    }

    if (char === '"') {
      quote = quote === '"' ? null : '"';
    } else if (char === "'") {
      quote = "'";
    }
    result += char;
    index += 1;
  }
  return result;
}

function splitHeader(value: string): { key: string; value: string } | null {
  const separator = value.indexOf(":");
  if (separator === -1) {
    if (value.trim().endsWith(";")) {
      const key = value.trim().slice(0, -1).trim();
      return key ? { key, value: "" } : null;
    }
    return null;
  }
  const key = value.slice(0, separator).trim();
  if (!key) return null;
  return { key, value: value.slice(separator + 1).trim() };
}

/** UTF-8 basic auth value for `-u user:password`. */
function basicAuthorization(credentials: string): string {
  const bytes = new TextEncoder().encode(credentials);
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let encoded = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index]!;
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    encoded += alphabet[first >> 2];
    encoded += alphabet[((first & 0x03) << 4) | ((second ?? 0) >> 4)];
    encoded +=
      second === undefined
        ? "="
        : alphabet[((second & 0x0f) << 2) | ((third ?? 0) >> 6)];
    encoded += third === undefined ? "=" : alphabet[third & 0x3f];
  }
  return `Basic ${encoded}`;
}

function encodeDataValue(value: string): string {
  const separator = value.indexOf("=");
  if (separator === -1) return encodeURIComponent(value);
  const name = value.slice(0, separator);
  const content = encodeURIComponent(value.slice(separator + 1));
  return name ? `${name}=${content}` : content;
}

function parseHttpUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("The command does not contain an absolute URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http(s) URLs can be imported.");
  }
  return url;
}

/**
 * Parse one bash "Copy as cURL" command into the request it runs
 * (SPEC §9). Unknown options produce warnings; invalid input throws.
 */
export function parseCurlCommand(text: string): CurlRequest {
  const warnings: string[] = [];
  let entries: ParseEntry[];
  try {
    entries = parseShell(normalizeScript(text));
  } catch (error) {
    throw new Error(
      `The command could not be parsed: ${
        error instanceof Error ? error.message : String(error)
      }`,
      { cause: error },
    );
  }

  const tokens: string[] = [];
  for (const entry of entries) {
    if (typeof entry === "string") tokens.push(entry);
    else if ("comment" in entry) continue;
    else warnings.push(`Ignored shell operator \`${entry.op}\`.`);
  }

  const [command, ...args] = tokens;
  const commandName = command?.split(/[/\\]/).pop()?.toLowerCase() ?? "";
  if (!(commandName in CURL_NAMES)) {
    throw new Error("The text is not a cURL command.");
  }

  let method: HttpMethod | null = null;
  let get = false;
  let head = false;
  let rawUrl: string | null = null;
  const headers: { key: string; value: string }[] = [];
  const data: string[] = [];
  let authorization: string | null = null;

  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index]!;
    const value = args[index + 1];

    if (flag === "--get" || flag === "-G") {
      get = true;
      continue;
    }
    if (flag === "--head" || flag === "-I") {
      head = true;
      continue;
    }

    if (flag in VALUE_FLAGS) {
      if (value === undefined) {
        warnings.push(`Option \`${flag}\` needs a value and was skipped.`);
        continue;
      }
      index += 1;
      if (flag === "-X" || flag === "--request") {
        const requested = value.trim().toUpperCase();
        if ((HTTP_METHODS as readonly string[]).includes(requested)) {
          method = requested as HttpMethod;
        } else {
          warnings.push(`Unsupported method \`${value}\`; using the default.`);
        }
      } else if (flag === "-H" || flag === "--header") {
        const header = splitHeader(value);
        if (header) headers.push(header);
        else warnings.push(`Ignored malformed header \`${value}\`.`);
      } else if (flag in DATA_FLAGS) {
        if (value.startsWith("@")) {
          warnings.push(
            `File references are not supported; skipped \`${value}\`.`,
          );
        } else {
          data.push(
            flag === "--data-urlencode" ? encodeDataValue(value) : value,
          );
        }
      } else if (flag === "--url") {
        if (rawUrl === null) rawUrl = value;
        else warnings.push("Only the first `--url` is imported.");
      } else if (flag === "-u" || flag === "--user") {
        authorization = authorization ?? basicAuthorization(value);
      }
      // `-b`/`--cookie` only affect the real request; a mock has no cookie jar.
      continue;
    }

    if (flag in IGNORED_FLAGS) continue;

    if (flag in IGNORED_VALUE_FLAGS) {
      if (value !== undefined) index += 1;
      else warnings.push(`Option \`${flag}\` needs a value and was skipped.`);
      continue;
    }

    if (flag.startsWith("-")) {
      warnings.push(`Unsupported option \`${flag}\` ignored.`);
      continue;
    }

    if (rawUrl === null) rawUrl = flag;
    else warnings.push(`Ignored extra argument \`${flag}\`.`);
  }

  if (rawUrl === null) {
    throw new Error("The command does not contain a URL.");
  }

  const url = parseHttpUrl(rawUrl);
  const bodyText = data.length > 0 ? data.join("&") : null;

  if (bodyText !== null && get) {
    url.search = url.search ? `${url.search}&${bodyText}` : `?${bodyText}`;
  }

  if (authorization !== null) {
    const hasAuthorization = headers.some(
      (header) => header.key.toLowerCase() === "authorization",
    );
    if (!hasAuthorization)
      headers.push({ key: "Authorization", value: authorization });
  }

  const resolvedMethod: HttpMethod =
    method ?? (head ? "HEAD" : get || bodyText === null ? "GET" : "POST");

  return {
    method: resolvedMethod,
    url: url.href,
    headers,
    body: get ? null : bodyText,
    warnings,
  };
}

/** `{{baseUrl}}` plus the path and query of the command's URL. */
function templatedUrl(url: URL): string {
  return `{{baseUrl}}${url.pathname}${url.search}`;
}

function defaultVariant(): Variant {
  return {
    id: nanoid(),
    name: "200 OK",
    conditions: null,
    response: {
      kind: "mock",
      status: 200,
      statusText: "",
      headers: [],
      body: { type: "json", content: "{}" },
      delay: { mode: "none" },
    },
  };
}

function endpointFor(request: CurlRequest, url: URL): Endpoint {
  const variant = defaultVariant();
  return {
    id: nanoid(),
    name: `${request.method} ${url.pathname}`,
    enabled: true,
    method: request.method,
    url: templatedUrl(url),
    urlMatch: "path",
    tags: [],
    selection: "active",
    activeVariantId: variant.id,
    variants: [variant],
  };
}

function environmentFor(url: URL): Environment {
  return {
    id: nanoid(),
    name: url.hostname || "cURL import",
    variables: [
      { id: nanoid(), key: "baseUrl", value: url.origin, enabled: true },
    ],
  };
}

/**
 * Parse a cURL command into an import result: one endpoint, one `200` variant
 * and an environment holding the origin as `{{baseUrl}}` (SPEC §9).
 */
export async function parseCurl(text: string): Promise<ImportResult> {
  if (!text.trim()) throw new Error("There is nothing to import.");
  const request = parseCurlCommand(text);
  const url = parseHttpUrl(request.url);
  return {
    groupName: url.hostname || "cURL import",
    endpoints: [endpointFor(request, url)],
    environments: [environmentFor(url)],
    variables: [],
    warnings: request.warnings,
  };
}

/** What the dialog feeds to `fetch` for a captured response. */
export interface CurlFetchRequest {
  url: string;
  method: HttpMethod;
  headers: Record<string, string>;
  body: string | null;
}

/**
 * Fetch descriptor for "capture real response". Headers the fetch layer owns
 * (host, cookie, content-length, sec-*) are dropped; `-b` therefore never
 * reaches the real server, matching the importer's mock-only mapping.
 */
export function curlFetchRequest(text: string): CurlFetchRequest {
  const request = parseCurlCommand(text);
  const headers: Record<string, string> = {};
  for (const header of request.headers) {
    const key = header.key.toLowerCase();
    if (key in FORBIDDEN_CAPTURE_HEADERS || key.startsWith("sec-")) continue;
    headers[header.key] = header.value;
  }
  const body =
    request.method === "GET" || request.method === "HEAD" ? null : request.body;
  if (
    body !== null &&
    !Object.keys(headers).some((key) => key.toLowerCase() === "content-type")
  ) {
    // curl's default for -d data.
    headers["Content-Type"] = "application/x-www-form-urlencoded";
  }
  return { url: request.url, method: request.method, headers, body };
}

function bodyTypeFor(
  contentType: string | null,
): "json" | "text" | "html" | "xml" {
  const type = contentType?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (type === "application/json" || type.endsWith("+json")) return "json";
  if (type === "text/html") return "html";
  if (
    type === "application/xml" ||
    type.endsWith("+xml") ||
    type === "text/xml"
  ) {
    return "xml";
  }
  return "text";
}

/** Replace the active variant's response with an observed one. */
export function applyCapturedResponse(
  result: ImportResult,
  captured: CapturedResponse,
): ImportResult {
  const headers: Header[] = captured.headers
    .filter(
      (header) => !(header.key.toLowerCase() in TRANSPORT_RESPONSE_HEADERS),
    )
    .map((header) => ({
      id: nanoid(),
      key: header.key,
      value: header.value,
      enabled: true,
    }));
  const name =
    captured.statusText.trim() === ""
      ? String(captured.status)
      : `${captured.status} ${captured.statusText}`;
  const body =
    captured.body === ""
      ? ({ type: "empty" } as const)
      : {
          type: bodyTypeFor(captured.contentType),
          content: captured.body,
        };

  const endpoints = result.endpoints.map((endpoint) => ({
    ...endpoint,
    variants: endpoint.variants.map((variant) =>
      variant.id === endpoint.activeVariantId
        ? {
            ...variant,
            name,
            response: {
              kind: "mock" as const,
              status: captured.status,
              statusText: captured.statusText,
              headers,
              body,
              delay: { mode: "none" as const },
            },
          }
        : variant,
    ),
  }));
  return { ...result, endpoints };
}

/**
 * Suggested `body-json` condition for the command's JSON body: one `equals`
 * per top-level scalar field. The dialog only applies it when the user opts
 * in, so it never narrows an imported endpoint by default (SPEC §9).
 */
export function curlBodyCondition(body: string | null): ConditionGroup | null {
  if (body === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }

  const items = Object.entries(parsed)
    .filter(
      ([, value]) =>
        value === null ||
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean",
    )
    .map(([key, value]) => ({
      id: nanoid(),
      source: "body-json" as const,
      key,
      operator: "equals" as const,
      value: typeof value === "string" ? value : JSON.stringify(value),
      caseSensitive: false,
    }));

  if (items.length === 0) return null;
  return { id: nanoid(), op: "and", items };
}

/** Suggested `body-json` condition for a pasted command, if it has one. */
export function curlBodySuggestion(text: string): ConditionGroup | null {
  try {
    return curlBodyCondition(parseCurlCommand(text).body);
  } catch {
    return null;
  }
}

/** Attach a suggested condition to the endpoint's active variant. */
export function withBodyCondition(
  result: ImportResult,
  conditions: ConditionGroup,
): ImportResult {
  const endpoints = result.endpoints.map((endpoint) => ({
    ...endpoint,
    variants: endpoint.variants.map((variant) =>
      variant.id === endpoint.activeVariantId && variant.conditions === null
        ? { ...variant, conditions }
        : variant,
    ),
  }));
  return { ...result, endpoints };
}
