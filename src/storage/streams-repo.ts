/**
 * NDJSON mocks that are open right now, in every tab (SPEC §7.4). The
 * background writes the list; UI surfaces read it and send actions.
 */

import { browser } from "wxt/browser";

import { isOpenStream, type OpenStream } from "@/runtime/messages";

export const STREAMS_KEY = "hammock:streams";

export interface TabStream extends OpenStream {
  tabId: number;
  /** The document that owns the stream; the entry goes when it does. */
  documentId: string;
}

function isTabStream(value: unknown): value is TabStream {
  return (
    isOpenStream(value) &&
    "tabId" in value &&
    typeof value.tabId === "number" &&
    "documentId" in value &&
    typeof value.documentId === "string"
  );
}

function parseStreams(raw: unknown): TabStream[] {
  return Array.isArray(raw) ? raw.filter(isTabStream) : [];
}

export async function loadStreams(): Promise<TabStream[]> {
  const stored = await browser.storage.session.get(STREAMS_KEY);
  return parseStreams(stored[STREAMS_KEY]);
}

/** Writes run one after another, so progress updates cannot race. */
let queue: Promise<void> = Promise.resolve();

function update(change: (streams: TabStream[]) => TabStream[]): void {
  queue = queue
    .then(async () => {
      const streams = await loadStreams();
      const next = change(streams);
      if (next.length === 0 && streams.length === 0) return;
      await browser.storage.session.set({ [STREAMS_KEY]: next });
    })
    // The list is a live view only; the next update writes it again.
    .catch(() => undefined);
}

export function putStream(stream: TabStream): void {
  update((streams) =>
    streams.some((candidate) => candidate.id === stream.id)
      ? streams.map((candidate) =>
          candidate.id === stream.id ? stream : candidate,
        )
      : [...streams, stream],
  );
}

export function removeStream(id: string): void {
  update((streams) => streams.filter((stream) => stream.id !== id));
}

export function removeDocumentStreams(documentId: string): void {
  update((streams) =>
    streams.filter((stream) => stream.documentId !== documentId),
  );
}

export function subscribeStreams(
  cb: (streams: TabStream[]) => void,
): () => void {
  const listener: Parameters<
    typeof browser.storage.onChanged.addListener
  >[0] = (changes, areaName) => {
    const change = changes[STREAMS_KEY];
    if (areaName === "session" && change) cb(parseStreams(change.newValue));
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
