const LOCAL_HOSTS: Record<string, true> = {
  localhost: true,
  "127.0.0.1": true,
};

/**
 * Normalise user input (`api.example.com`, `https://api.example.com/v1`) to a
 * Chrome match pattern scoped to the origin. Match patterns cannot carry a
 * port, so `http://localhost:3000` becomes `http://localhost/*`.
 */
export function toMatchPattern(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed);
  const host = trimmed.split("/")[0]?.split(":")[0]?.toLowerCase() ?? "";
  const protocol = LOCAL_HOSTS[host] === true ? "http" : "https";
  const candidate = hasScheme ? trimmed : `${protocol}://${trimmed}`;

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (!url.hostname) return null;
  return `${url.protocol}//${url.hostname}/*`;
}

/** Sites already covered by the manifest's `host_permissions` need no prompt. */
export function isLocalMatchPattern(pattern: string): boolean {
  const host = pattern
    .replace(/^[a-z*]+:\/\//i, "")
    .split("/")[0]
    ?.split(":")[0]
    ?.toLowerCase();
  return host !== undefined && LOCAL_HOSTS[host] === true;
}
