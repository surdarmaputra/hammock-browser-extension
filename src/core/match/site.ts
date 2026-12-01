/**
 * Chrome match-pattern matching for group sites (SPEC §3, §4.4).
 *
 * Supports the parts Hammock needs: scheme (`*` = http/https), a host with an
 * optional `*.` prefix, and a path glob. Ports are ignored on both sides,
 * matching `host_permissions` semantics in SPEC §2.3.
 */

const SITE_PATTERN = /^([a-z*][a-z0-9+.-]*):\/\/([^/]*)(\/.*)$/i;

/** Does `pageUrl` fall under a Chrome match pattern such as `https://a.dev/*`? */
export function matchesSitePattern(pattern: string, pageUrl: string): boolean {
  const parsed = SITE_PATTERN.exec(pattern);
  if (parsed === null) return false;
  const scheme = (parsed[1] ?? "").toLowerCase();
  const host = parsed[2] ?? "";
  const path = parsed[3] ?? "/";

  let url: URL;
  try {
    url = new URL(pageUrl);
  } catch {
    return false;
  }

  const urlScheme = url.protocol.slice(0, -1).toLowerCase();
  if (scheme === "*") {
    if (urlScheme !== "http" && urlScheme !== "https") return false;
  } else if (scheme !== urlScheme) {
    return false;
  }

  if (!matchesHost(host, url.hostname)) return false;
  // Chrome matches the pattern path against the path plus query string.
  return globMatches(path, `${url.pathname}${url.search}`);
}

function matchesHost(patternHost: string, hostname: string): boolean {
  const pattern = stripPort(patternHost).toLowerCase();
  const host = hostname.toLowerCase();
  if (pattern === "*") return true;
  if (pattern.startsWith("*.")) {
    const suffix = pattern.slice(2);
    return suffix !== "" && (host === suffix || host.endsWith(`.${suffix}`));
  }
  if (pattern.includes("*")) return false;
  return host === pattern;
}

function stripPort(host: string): string {
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    return end === -1 ? host : host.slice(0, end + 1);
  }
  const colon = host.indexOf(":");
  return colon === -1 ? host : host.slice(0, colon);
}

/** Glob match where only `*` is special, as in Chrome match patterns. */
function globMatches(pattern: string, path: string): boolean {
  const source = pattern
    .split("*")
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${source}$`).test(path);
}
