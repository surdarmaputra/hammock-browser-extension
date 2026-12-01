/**
 * JSON path reader (SPEC §6.2): `user.email`, `items[0].id`, `items[*].id`.
 *
 * Conditions and response templates share it, so it stays a pure function and
 * never throws. A path that does not resolve is reported as `found: false`
 * with no values; `[*]` collects one value per element, dropping branches
 * where the rest of the path is missing.
 */

type Segment =
  | { kind: "property"; name: string }
  | { kind: "index"; index: number }
  | { kind: "wildcard" };

export interface JsonPathValues {
  /** False when the path does not resolve, including an empty `[*]`. */
  found: boolean;
  /** One entry for a plain path, one per match for a `[*]` path. */
  values: unknown[];
}

/** Read every value `path` points at in `root` (SPEC §6.2). */
export function readJsonPath(root: unknown, path: string): JsonPathValues {
  const segments = parsePath(path);
  if (segments === null) return { found: false, values: [] };

  let current: unknown[] = [root];
  for (const segment of segments) {
    const next: unknown[] = [];
    for (const value of current) {
      if (segment.kind === "property") {
        if (
          typeof value === "object" &&
          value !== null &&
          !Array.isArray(value) &&
          Object.hasOwn(value, segment.name)
        ) {
          next.push((value as Record<string, unknown>)[segment.name]);
        }
        continue;
      }
      if (segment.kind === "index") {
        if (Array.isArray(value) && segment.index < value.length) {
          next.push(value[segment.index]);
        }
        continue;
      }
      if (Array.isArray(value)) next.push(...value);
    }
    current = next;
    if (current.length === 0) break;
  }

  return { found: current.length > 0, values: current };
}

/**
 * Parse `a.b[0].c[*]` into segments; `null` for anything outside the SPEC §6.2
 * grammar (`a.`, `a..b`, `a[0]b`, an unterminated bracket, ...).
 */
function parsePath(path: string): Segment[] | null {
  const segments: Segment[] = [];
  let index = 0;
  let needProperty = true;

  while (index < path.length) {
    const char = path[index];

    if (char === ".") {
      // A dot must follow a property or bracket and be followed by a property.
      if (needProperty && segments.length > 0) return null;
      index += 1;
      needProperty = true;
      continue;
    }

    if (char === "[") {
      if (needProperty && segments.length > 0) return null;
      const close = path.indexOf("]", index + 1);
      if (close === -1) return null;
      const inner = path.slice(index + 1, close);
      if (inner === "*") {
        segments.push({ kind: "wildcard" });
      } else if (/^\d+$/.test(inner)) {
        segments.push({ kind: "index", index: Number(inner) });
      } else {
        return null;
      }
      index = close + 1;
      needProperty = false;
      continue;
    }

    if (!needProperty) return null;
    let end = index;
    while (end < path.length && path[end] !== "." && path[end] !== "[") {
      end += 1;
    }
    if (end === index) return null;
    segments.push({ kind: "property", name: path.slice(index, end) });
    index = end;
    needProperty = false;
  }

  return needProperty || segments.length === 0 ? null : segments;
}
