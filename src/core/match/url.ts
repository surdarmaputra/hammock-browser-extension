/**
 * URL pattern matching (SPEC §4.1-4.3).
 *
 * Path patterns are compiled into a plain, structured-clone-safe matcher:
 * an optional origin plus the path split into `:param` / `*` / `**` tokens.
 * Regex patterns keep their source (never a `RegExp`) for the same reason.
 */

export interface PathMatcher {
  kind: "path";
  /** Absolute pattern origin (`https://api.acme.dev`); null for path-only. */
  origin: string | null;
  /** Path tokens: literals, `:name`, `*`, and a trailing `**`. */
  segments: string[];
  /** Decoded pattern query; null when the pattern has no `?`. */
  query: QueryMatcher | null;
}

export interface QueryMatcher {
  /** Decoded key/value pairs from the pattern, in pattern order; repeated keys allowed. */
  params: [string, string][];
  /** True when the pattern query ends with `*`: extra request params are allowed. */
  open: boolean;
}

export interface RegexMatcher {
  kind: "regex";
  source: string;
  flags: string;
}

export type UrlMatcher = PathMatcher | RegexMatcher;

const ABSOLUTE_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//i;

/** Resolve a request URL against the page URL (SPEC §4.2). */
export function normalizeRequestUrl(input: string, base: string): string {
  return new URL(input, base).href;
}

/**
 * Compile a path pattern (SPEC §4.1). Absolute patterns keep their origin and
 * are parsed with `URL`; path-only patterns match any origin. The hash is
 * ignored, and the query is matched separately when the pattern has one.
 *
 * Throws only for an absolute pattern that is not a valid URL; callers report
 * that as a compile issue instead of failing at request time.
 */
export function parsePathPattern(pattern: string): PathMatcher {
  const withoutHash = pattern.split("#")[0] ?? "";
  const queryStart = withoutHash.indexOf("?");
  const path =
    queryStart === -1 ? withoutHash : withoutHash.slice(0, queryStart);
  const query =
    queryStart === -1
      ? null
      : parseQueryPattern(withoutHash.slice(queryStart + 1));

  if (ABSOLUTE_PATTERN.test(path)) {
    const url = new URL(path);
    return {
      kind: "path",
      origin: url.origin,
      segments: splitPath(url.pathname),
      query,
    };
  }
  return { kind: "path", origin: null, segments: splitPath(path), query };
}

/** Parse a pattern query; a trailing `*` opens it to extra request params. */
function parseQueryPattern(input: string): QueryMatcher {
  const open = input.endsWith("*");
  const source = open ? input.slice(0, -1).replace(/&$/, "") : input;
  return { params: Array.from(new URLSearchParams(source)), open };
}

/** Match a request URL (absolute) against a compiled matcher. */
export function matchUrl(
  matcher: UrlMatcher,
  requestUrl: string,
): Record<string, string> | null {
  return matcher.kind === "regex"
    ? matchRegex(matcher, requestUrl)
    : matchPath(matcher, requestUrl);
}

function matchPath(
  matcher: PathMatcher,
  requestUrl: string,
): Record<string, string> | null {
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return null;
  }
  if (matcher.origin !== null && url.origin !== matcher.origin) return null;
  const params = matchSegments(matcher.segments, splitPath(url.pathname));
  if (params === null || !matchQuery(matcher.query, url.searchParams)) {
    return null;
  }
  return params;
}

/** Match the request query against the pattern query (SPEC §4.1). */
function matchQuery(
  query: QueryMatcher | null,
  request: URLSearchParams,
): boolean {
  if (query === null) return true;

  const present = pairCounts(request);
  if (!query.open) {
    let requestCount = 0;
    for (const count of present.values()) requestCount += count;
    if (requestCount !== query.params.length) return false;
  }

  for (const [pair, count] of pairCounts(query.params)) {
    if ((present.get(pair) ?? 0) < count) return false;
  }
  return true;
}

/** Count decoded key/value pairs, so repeated keys compare as a multiset. */
function pairCounts(pairs: Iterable<[string, string]>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const [key, value] of pairs) {
    const pair = JSON.stringify([key, value]);
    counts.set(pair, (counts.get(pair) ?? 0) + 1);
  }
  return counts;
}

function matchSegments(
  pattern: string[],
  path: string[],
): Record<string, string> | null {
  const globIndex =
    pattern[pattern.length - 1] === "**" ? pattern.length - 1 : -1;
  const fixedCount = globIndex === -1 ? pattern.length : globIndex;
  if (
    globIndex === -1 ? path.length !== fixedCount : path.length < fixedCount
  ) {
    return null;
  }

  const params: Record<string, string> = {};
  for (let index = 0; index < fixedCount; index += 1) {
    const token = pattern[index];
    const segment = path[index];
    if (token === undefined || segment === undefined || segment === "") {
      return null;
    }
    if (token === "*") continue;
    if (token.startsWith(":") && token.length > 1) {
      params[token.slice(1)] = segment;
      continue;
    }
    if (token !== segment) return null;
  }
  return params;
}

function matchRegex(
  matcher: RegexMatcher,
  requestUrl: string,
): Record<string, string> | null {
  const match = new RegExp(matcher.source, matcher.flags).exec(requestUrl);
  if (match === null) return null;

  const params: Record<string, string> = {};
  for (const [name, value] of Object.entries(match.groups ?? {})) {
    if (value !== undefined) params[name] = value;
  }
  return params;
}

/** Split a path into segments, ignoring a trailing slash (SPEC §4.1). */
function splitPath(path: string): string[] {
  const trimmed = path.replace(/\/+$/, "");
  const withoutLeadingSlash = trimmed.startsWith("/")
    ? trimmed.slice(1)
    : trimmed;
  return withoutLeadingSlash === "" ? [] : withoutLeadingSlash.split("/");
}
