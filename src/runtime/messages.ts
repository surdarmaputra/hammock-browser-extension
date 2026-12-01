/**
 * Page <-> content script messages (SPEC §2.4).
 *
 * Only `ruleset` is wired up so far; `hit` and `request` land with the hit
 * counters (LES-409).
 */

import type { CompiledRuleset } from "@/core/compile";

export const MESSAGE_SOURCE = "hammock";

export type PageMessage = {
  source: typeof MESSAGE_SOURCE;
  type: "ruleset";
  ruleset: CompiledRuleset;
};

/** Narrow an arbitrary `message` event payload to a Hammock message. */
export function isPageMessage(value: unknown): value is PageMessage {
  if (typeof value !== "object" || value === null) return false;
  const message = value as Partial<PageMessage>;
  return message.source === MESSAGE_SOURCE && message.type === "ruleset";
}

/** Post a message to the page, visible in both worlds (SPEC §2.4). */
export function postPageMessage(message: PageMessage): void {
  window.postMessage(message, location.origin);
}
