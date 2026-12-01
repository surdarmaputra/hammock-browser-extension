/**
 * Page <-> content script and bridge <-> background messages (SPEC §2.4).
 *
 * `request` messages belong to the request log (LES-423); only rulesets and
 * hits are wired up here.
 */

import type { CompiledRuleset } from "@/core/compile";

export const MESSAGE_SOURCE = "hammock";
export const TAB_PORT_NAME = "hammock-tab";

export interface HitEvent {
  groupId: string;
  endpointId: string;
  variantId: string;
  method: string;
  url: string;
  /** `null` for failure variants. */
  status: number | null;
  durationMs: number;
  /** Epoch ms. */
  at: number;
}

export type PageMessage =
  | {
      source: typeof MESSAGE_SOURCE;
      type: "ruleset";
      ruleset: CompiledRuleset;
    }
  | { source: typeof MESSAGE_SOURCE; type: "hit"; hit: HitEvent };

export type PortMessage = { type: "hit"; hit: HitEvent };

function isHitEvent(value: unknown): value is HitEvent {
  if (typeof value !== "object" || value === null) return false;
  const hit = value as Partial<HitEvent>;
  return (
    typeof hit.groupId === "string" &&
    typeof hit.endpointId === "string" &&
    typeof hit.variantId === "string" &&
    typeof hit.method === "string" &&
    typeof hit.url === "string" &&
    (hit.status === null || typeof hit.status === "number") &&
    typeof hit.durationMs === "number" &&
    typeof hit.at === "number"
  );
}

/** Narrow an arbitrary `message` event payload to a page -> bridge message. */
export function isPageMessage(value: unknown): value is PageMessage {
  if (typeof value !== "object" || value === null) return false;
  const message = value as Partial<PageMessage>;
  if (message.source !== MESSAGE_SOURCE) return false;
  if (message.type === "ruleset") {
    return "ruleset" in message;
  }
  if (message.type === "hit") {
    return "hit" in message && isHitEvent(message.hit);
  }
  return false;
}

/** Narrow a `chrome.runtime` port payload from the bridge. */
export function isPortMessage(value: unknown): value is PortMessage {
  if (typeof value !== "object" || value === null) return false;
  const message = value as Partial<PortMessage>;
  return message.type === "hit" && isHitEvent(message.hit);
}

/** Post a message to the page, visible in both worlds (SPEC §2.4). */
export function postPageMessage(message: PageMessage): void {
  window.postMessage(message, location.origin);
}
