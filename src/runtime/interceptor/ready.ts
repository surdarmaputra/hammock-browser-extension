/**
 * Ready gate (SPEC §7.3): requests made before the first ruleset arrives wait
 * for it, up to 1000 ms, then pass through with a single warning.
 */

import type { CompiledRuleset } from "@/core/compile";

export const FIRST_RULESET_TIMEOUT_MS = 1000;

export interface ReadyGate {
  /** Publish the latest ruleset and release every waiting request. */
  setRuleset(ruleset: CompiledRuleset): void;
  /** Resolve with the ruleset, or `null` when the timeout wins. */
  wait(): Promise<CompiledRuleset | null>;
}

export function createReadyGate(): ReadyGate {
  let ruleset: CompiledRuleset | null = null;
  const waiting = new Set<(ruleset: CompiledRuleset | null) => void>();
  let warned = false;

  return {
    setRuleset(next) {
      ruleset = next;
      for (const resolve of waiting) resolve(next);
      waiting.clear();
    },

    wait() {
      if (ruleset !== null) return Promise.resolve(ruleset);

      const { promise, resolve } =
        Promise.withResolvers<CompiledRuleset | null>();

      const timer = setTimeout(() => {
        if (!warned) {
          warned = true;
          console.warn(
            `Hammock: no ruleset arrived within ${FIRST_RULESET_TIMEOUT_MS} ms; passing requests through.`,
          );
        }
        finish(null);
      }, FIRST_RULESET_TIMEOUT_MS);

      const finish = (value: CompiledRuleset | null) => {
        clearTimeout(timer);
        waiting.delete(finish);
        resolve(value);
      };

      waiting.add(finish);
      return promise;
    },
  };
}
