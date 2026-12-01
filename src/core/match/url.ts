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
 * are parsed with `URL`; path-only patterns match any origin. Query and hash
 * are not part of path matching.
 *
 * Throws only for an absolute pattern that is not a valid URL; callers report
 * that as a compile issue instead of failing at request time.
 */
export function parsePathPattern(pattern: string): PathMatcher {
  if (ABSOLUTE_PATTERN.test(pattern)) {
    const url = new URL(pattern);
    return {
      kind: "path",
      origin: url.origin,
      segments: splitPath(url.pathname),
    };
  }
  const path = pattern.split(/[?#]/)[0] ?? "";
  return { kind: "path", origin: null, segments: splitPath(path) };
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
  return matchSegments(matcher.segments, splitPath(url.pathname));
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
