import { randomUUID } from "node:crypto";

/** How long a confirmation token stays valid. */
export const CONFIRMATION_TTL_MS = 5 * 60 * 1000;

export interface IssuedConfirmation {
  token: string;
  /** ISO timestamp after which the token is useless. */
  expiresAt: string;
}

interface ConfirmationEntry {
  tool: string;
  /** Canonical JSON of the tool arguments the user approved. */
  args: string;
  expiresAt: number;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonical).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entryValue]) => entryValue !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(
        ([key, entryValue]) =>
          `${JSON.stringify(key)}:${canonical(entryValue)}`,
      );
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/**
 * Tool arguments without the carrier field, so a token binds to the delete
 * itself rather than to the string that transports it.
 */
function canonicalArgs(args: unknown): string {
  if (args === null || typeof args !== "object" || Array.isArray(args)) {
    return canonical(args);
  }
  const rest = { ...(args as Record<string, unknown>) };
  delete rest.confirmationToken;
  return canonical(rest);
}

/**
 * Single-use confirmation tokens for destructive MCP tools. Tokens are bound
 * to the tool name and its exact arguments, expire after five minutes, and
 * are invalidated by the first successful `consume`.
 *
 * One store per process: every HTTP session and the stdio transport share it.
 */
export class ConfirmationStore {
  private readonly entries = new Map<string, ConfirmationEntry>();

  issue(
    tool: string,
    args: unknown,
    now: number = Date.now(),
  ): IssuedConfirmation {
    this.prune(now);
    const token = randomUUID();
    const expiresAt = now + CONFIRMATION_TTL_MS;
    this.entries.set(token, { tool, args: canonicalArgs(args), expiresAt });
    return { token, expiresAt: new Date(expiresAt).toISOString() };
  }

  /**
   * Returns true exactly once for the token that matches `tool` and `args`.
   * Unknown, expired, reused and mismatched tokens return false; a mismatch
   * leaves the original token usable, so a stray call cannot burn it.
   */
  consume(
    tool: string,
    args: unknown,
    token: string,
    now: number = Date.now(),
  ): boolean {
    const entry = this.entries.get(token);
    if (entry === undefined) return false;

    if (entry.expiresAt <= now) {
      this.entries.delete(token);
      return false;
    }
    if (entry.tool !== tool || entry.args !== canonicalArgs(args)) {
      return false;
    }

    this.entries.delete(token);
    return true;
  }

  private prune(now: number): void {
    for (const [token, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(token);
    }
  }
}

/** The store every registered destructive tool uses. */
export const confirmationStore = new ConfirmationStore();
