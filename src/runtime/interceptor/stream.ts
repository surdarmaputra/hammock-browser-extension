/**
 * Plays an NDJSON mock line by line (SPEC §7.4) and lets the extension UI
 * pause, step, finish or drop it while it is open.
 *
 * Shared by the `fetch` and XHR mocks: they only provide a sink.
 */

import { nanoid } from "nanoid";

import { postPageMessage, type StreamAction } from "@/runtime/messages";
import { responseDelayMs, type StreamPlan } from "./respond";

/** Shorter waits are not worth a progress update in the UI. */
const PROGRESS_MIN_WAIT_MS = 50;

export interface StreamSink {
  write(chunk: string): void;
  close(): void;
  /** The connection drops. */
  fail(): void;
}

export interface StreamPlayer {
  start(): void;
  /** The page gave up on the response; the sink is not called any more. */
  stop(): void;
}

export interface StreamOptions {
  plan: StreamPlan;
  request: { endpointId: string; method: string; url: string };
  sink: StreamSink;
  /** Called once with the text sent, when nothing more is scheduled. */
  onSettled: (sent: string) => void;
}

const openStreams = new Map<string, (action: StreamAction) => void>();

/** Apply a UI action; streams of other frames ignore it. */
export function controlStream(id: string, action: StreamAction): void {
  openStreams.get(id)?.(action);
}

export function createStreamPlayer({
  plan,
  request,
  sink,
  onSettled,
}: StreamOptions): StreamPlayer {
  const id = nanoid(10);
  const total = plan.lines.length;
  let next = 0;
  let sent = "";
  let paused = plan.playback === "manual";
  let ended = false;
  let settled = false;
  let timer: number | null = null;

  const publish = (): void => {
    postPageMessage({
      source: "hammock",
      type: "stream",
      stream: { id, ...request, sent: next, total, paused },
    });
  };

  const settle = (): void => {
    if (settled) return;
    settled = true;
    onSettled(sent);
  };

  const clearTimer = (): void => {
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
  };

  const end = (deliver?: () => void): void => {
    if (ended) return;
    ended = true;
    clearTimer();
    openStreams.delete(id);
    postPageMessage({ source: "hammock", type: "stream-end", id });
    settle();
    deliver?.();
  };

  const sendLine = (): void => {
    const chunk = plan.lines[next]!.render();
    next += 1;
    sent += chunk;
    sink.write(chunk);
  };

  /** Send every line that is due, then wait, hold or end. */
  const advance = (): void => {
    clearTimer();
    while (!ended && next < total) {
      if (paused) {
        publish();
        return;
      }
      const waitMs = responseDelayMs(plan.lines[next]!.delay);
      if (waitMs > 0) {
        if (waitMs >= PROGRESS_MIN_WAIT_MS) publish();
        timer = window.setTimeout(() => {
          timer = null;
          sendLine();
          advance();
        }, waitMs);
        return;
      }
      sendLine();
    }
    // A listener may have stopped the stream while a line was delivered.
    if (ended) return;
    if (plan.end === "close") end(sink.close);
    else if (plan.end === "error") end(sink.fail);
    else {
      publish();
      settle();
    }
  };

  const control = (action: StreamAction): void => {
    switch (action) {
      case "pause":
        clearTimer();
        paused = true;
        publish();
        return;
      case "resume":
        paused = false;
        advance();
        return;
      case "next":
        clearTimer();
        if (next < total) sendLine();
        advance();
        return;
      case "finish":
        clearTimer();
        while (!ended && next < total) sendLine();
        end(sink.close);
        return;
      case "drop":
        end(sink.fail);
    }
  };

  return {
    start() {
      openStreams.set(id, control);
      advance();
    },
    stop() {
      end();
    },
  };
}
