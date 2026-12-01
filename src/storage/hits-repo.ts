/**
 * Hit counter storage (SPEC §2.5, §8.1).
 *
 * The background owns the counters: it appends every `HitEvent` to a queue
 * and flushes at most one write per key per 250 ms. UI surfaces only read
 * (`load*`, `subscribeHitTotals`) or ask for deletions/resets.
 */

import { z } from "zod";
import { browser, type Browser } from "wxt/browser";

import type { HitEvent } from "@/runtime/messages";

export const HITS_KEY = "hammock:hits";
export const TAB_HITS_PREFIX = "hammock:tab-hits:";
export const HIT_FLUSH_MS = 250;

const HitEntrySchema = z.object({
  count: z.number().int().nonnegative(),
  lastHitAt: z.number(),
  variants: z.record(z.string(), z.number().int().nonnegative()),
});

export const HitTotalsSchema = z.object({
  endpoints: z.record(z.string(), HitEntrySchema),
});
export type HitTotals = z.infer<typeof HitTotalsSchema>;

export function emptyHitTotals(): HitTotals {
  return { endpoints: {} };
}

function parseTotals(raw: unknown): HitTotals {
  const parsed = HitTotalsSchema.safeParse(raw);
  return parsed.success ? parsed.data : emptyHitTotals();
}

export function tabHitsKey(tabId: number): string {
  return `${TAB_HITS_PREFIX}${tabId}`;
}

/** `hammock:tab-hits:12` -> `12`; anything else -> `null`. */
export function tabIdFromKey(key: string): number | null {
  if (!key.startsWith(TAB_HITS_PREFIX)) return null;
  const suffix = key.slice(TAB_HITS_PREFIX.length);
  return /^\d+$/.test(suffix) ? Number(suffix) : null;
}

export function totalHits(totals: HitTotals): number {
  let count = 0;
  for (const entry of Object.values(totals.endpoints)) count += entry.count;
  return count;
}

export async function loadLifetimeHits(): Promise<HitTotals> {
  const raw = (await browser.storage.local.get(HITS_KEY))[HITS_KEY];
  return parseTotals(raw);
}

export async function loadTabHits(tabId: number): Promise<HitTotals> {
  const key = tabHitsKey(tabId);
  const raw = (await browser.storage.session.get(key))[key];
  return parseTotals(raw);
}

/** Notify on counter writes/removals from any context (SPEC §8.1). */
export function subscribeHitTotals(
  areaName: "local" | "session",
  key: string,
  cb: (totals: HitTotals) => void,
): () => void {
  const listener = (
    changes: { [key: string]: Browser.storage.StorageChange },
    changedArea: Browser.storage.AreaName,
  ): void => {
    if (changedArea !== areaName) return;
    const change = changes[key];
    if (!change) return;
    cb(parseTotals(change.newValue));
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

interface PendingHit {
  tabId: number | null;
  hit: HitEvent;
}

const pending: PendingHit[] = [];
let flushScheduled = false;
// Every storage mutation in this context runs through this chain, so a
// navigation reset cannot race a batched flush.
let queue: Promise<unknown> = Promise.resolve();

function enqueue<T>(operation: () => Promise<T>): Promise<T> {
  const next = queue.then(operation, operation);
  queue = next.catch(() => undefined);
  return next;
}

/** Queue one hit; writes are batched per key (SPEC §8.1). */
export function queueHit(tabId: number | null, hit: HitEvent): void {
  pending.push({ tabId, hit });
  if (flushScheduled) return;
  flushScheduled = true;
  setTimeout(() => {
    flushScheduled = false;
    void enqueue(drainPending);
  }, HIT_FLUSH_MS);
}

async function drainPending(): Promise<void> {
  const batch = pending.splice(0, pending.length);
  if (batch.length === 0) return;

  const lifetime: HitEvent[] = [];
  const tabs = new Map<number, HitEvent[]>();
  for (const { tabId, hit } of batch) {
    lifetime.push(hit);
    if (tabId === null) continue;
    const hits = tabs.get(tabId);
    if (hits) hits.push(hit);
    else tabs.set(tabId, [hit]);
  }

  const writes: Promise<void>[] = [applyHits("local", HITS_KEY, lifetime)];
  for (const [tabId, hits] of tabs) {
    writes.push(applyHits("session", tabHitsKey(tabId), hits));
  }
  await Promise.all(writes);
}

async function applyHits(
  areaName: "local" | "session",
  key: string,
  hits: HitEvent[],
): Promise<void> {
  const area =
    areaName === "local" ? browser.storage.local : browser.storage.session;
  const raw = (await area.get(key))[key];
  const totals = parseTotals(raw);

  for (const hit of hits) {
    const entry = totals.endpoints[hit.endpointId] ?? {
      count: 0,
      lastHitAt: 0,
      variants: {},
    };
    entry.count += 1;
    entry.lastHitAt = Math.max(entry.lastHitAt, hit.at);
    entry.variants[hit.variantId] = (entry.variants[hit.variantId] ?? 0) + 1;
    totals.endpoints[hit.endpointId] = entry;
  }

  await area.set({ [key]: totals });
}

/**
 * Drop a tab's counters when it starts a new document. Pending hits are
 * flushed first so their lifetime counts survive the tab reset.
 */
export function clearTabHits(tabId: number): Promise<void> {
  return enqueue(async () => {
    await drainPending();
    await browser.storage.session.remove(tabHitsKey(tabId));
  });
}

/** Remove counters for endpoints the state no longer has. */
export function pruneHitTotals(
  validEndpointIds: ReadonlySet<string>,
): Promise<void> {
  return removeEndpointTotals(
    (endpointId) => !validEndpointIds.has(endpointId),
  );
}

/** Deleting an endpoint deletes its totals (SPEC §8.1). */
export function deleteEndpointTotals(endpointId: string): Promise<void> {
  return removeEndpointTotals((candidate) => candidate === endpointId);
}

function removeEndpointTotals(
  shouldRemove: (endpointId: string) => boolean,
): Promise<void> {
  return enqueue(async () => {
    await drainPending();
    await pruneStoredTotals("local", HITS_KEY, shouldRemove);
    await pruneStoredTotals("session", null, shouldRemove);
  });
}

async function pruneStoredTotals(
  areaName: "local" | "session",
  key: string | null,
  shouldRemove: (endpointId: string) => boolean,
): Promise<void> {
  if (areaName === "local") {
    const storage = browser.storage.local;
    const raw = (await storage.get(HITS_KEY))[HITS_KEY];
    const totals = parseTotals(raw);
    if (!removeMatching(totals, shouldRemove)) return;
    await storage.set({ [HITS_KEY]: totals });
    return;
  }

  const storage = browser.storage.session;
  const all = await storage.get(null);
  const writes: Record<string, HitTotals> = {};
  for (const [storedKey, raw] of Object.entries(all)) {
    if (key !== null && storedKey !== key) continue;
    if (!storedKey.startsWith(TAB_HITS_PREFIX)) continue;
    const totals = parseTotals(raw);
    if (removeMatching(totals, shouldRemove)) writes[storedKey] = totals;
  }
  if (Object.keys(writes).length > 0) await storage.set(writes);
}

function removeMatching(
  totals: HitTotals,
  shouldRemove: (endpointId: string) => boolean,
): boolean {
  let changed = false;
  for (const endpointId of Object.keys(totals.endpoints)) {
    if (!shouldRemove(endpointId)) continue;
    delete totals.endpoints[endpointId];
    changed = true;
  }
  return changed;
}

/** "Reset counters": clear lifetime and every per-tab total (SPEC §8.1). */
export async function resetHitTotals(): Promise<void> {
  await browser.storage.local.remove(HITS_KEY);
  const all = await browser.storage.session.get(null);
  const keys = Object.keys(all).filter((key) =>
    key.startsWith(TAB_HITS_PREFIX),
  );
  if (keys.length > 0) await browser.storage.session.remove(keys);
}
