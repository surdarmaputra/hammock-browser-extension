import { ChevronsRight, Pause, Play, Unplug } from "lucide-react";
import { useEffect, useState } from "react";
import { browser } from "wxt/browser";
import { useLocation } from "wouter";

import type { StreamAction, StreamControlMessage } from "@/runtime/messages";
import {
  loadStreams,
  subscribeStreams,
  type TabStream,
} from "@/storage/streams-repo";
import { useAppStore } from "@/ui/app/store";
import { Button, IconButton, MethodLabel } from "@/ui/components";
import { MiddleTruncate } from "@/ui/features/endpoints/MiddleTruncate";
import { endpointRoute } from "@/ui/features/endpoints/routes";

function useOpenStreams(): TabStream[] {
  const [streams, setStreams] = useState<TabStream[]>([]);
  useEffect(() => {
    let changed = false;
    const unsubscribe = subscribeStreams((next) => {
      changed = true;
      setStreams(next);
    });
    void loadStreams().then(
      (stored) => {
        if (!changed) setStreams(stored);
      },
      () => undefined,
    );
    return () => {
      changed = true;
      unsubscribe();
    };
  }, []);
  return streams;
}

function displayPath(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

function StreamRow({ stream }: { stream: TabStream }) {
  const [, navigate] = useLocation();
  const allSent = stream.sent >= stream.total;
  const status = allSent ? "open" : stream.paused ? "paused" : "playing";

  const act = (action: StreamAction) => {
    const message: StreamControlMessage = {
      type: "hammock:stream-control",
      tabId: stream.tabId,
      id: stream.id,
      action,
    };
    // The background may be gone during an extension reload.
    void browser.runtime.sendMessage(message).catch(() => undefined);
  };

  const openEndpoint = () => {
    const { state, selectGroup } = useAppStore.getState();
    const group = state?.groups.find((candidate) =>
      candidate.endpoints.some((item) => item.id === stream.endpointId),
    );
    if (!group) return;
    selectGroup(group.id);
    navigate(endpointRoute(stream.endpointId));
  };

  return (
    <li className="flex items-center gap-2 border-b border-border px-3 py-1 last:border-b-0">
      <button
        type="button"
        onClick={openEndpoint}
        className="flex min-w-0 flex-1 flex-col rounded-[4px] text-left hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span className="flex w-full min-w-0 items-center gap-1">
          <MethodLabel method={stream.method} />
          <MiddleTruncate
            text={displayPath(stream.url)}
            tailChars={10}
            className="min-w-0 flex-1 text-xs"
          />
        </span>
        <span className="font-mono text-xs tabular-nums text-muted-foreground">
          {stream.sent}/{stream.total} lines · {status}
        </span>
      </button>
      <Button disabled={allSent} onClick={() => act("next")}>
        Next line
      </Button>
      <div className="flex shrink-0">
        {stream.paused ? (
          <IconButton
            label="Play"
            disabled={allSent}
            onClick={() => act("resume")}
          >
            <Play />
          </IconButton>
        ) : (
          <IconButton
            label="Pause"
            disabled={allSent}
            onClick={() => act("pause")}
          >
            <Pause />
          </IconButton>
        )}
        <IconButton
          label="Send the rest and close"
          onClick={() => act("finish")}
        >
          <ChevronsRight />
        </IconButton>
        <IconButton label="Drop connection" onClick={() => act("drop")}>
          <Unplug />
        </IconButton>
      </div>
    </li>
  );
}

/** Footer with controls for every open NDJSON mock (SPEC §7.4). */
export function StreamBar() {
  const streams = useOpenStreams();
  if (streams.length === 0) return null;
  return (
    <section
      aria-label="Open streams"
      className="shrink-0 border-t border-border bg-surface"
    >
      <ul className="max-h-36 overflow-y-auto">
        {streams.map((stream) => (
          <StreamRow key={stream.id} stream={stream} />
        ))}
      </ul>
    </section>
  );
}
