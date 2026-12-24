import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { Button, EmptyState, Notice } from "@/ui/components";
import { CreateGroupDialog } from "@/ui/features/groups/GroupDialogs";
import { GroupList } from "@/ui/features/groups/GroupList";
import { StreamBar } from "@/ui/features/streams/StreamBar";
import { AppRoutes, type UiLayout } from "./router";
import { useAppStore } from "./store";
import { Toolbar } from "./Toolbar";

const MIN_PANE_WIDTH = 260;
const MAX_PANE_WIDTH = 480;

export function AppShell({ layout }: { layout: UiLayout }) {
  const initialize = useAppStore((store) => store.initialize);
  const status = useAppStore((store) => store.status);
  const state = useAppStore((store) => store.state);
  const recovered = useAppStore((store) => store.recovered);
  const error = useAppStore((store) => store.error);
  const selectedGroupId = useAppStore((store) => store.selectedGroupId);

  const [createOpen, setCreateOpen] = useState(false);
  const [paneWidth, setPaneWidth] = useState(320);
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    initialize();
  }, [initialize]);

  const selected =
    state?.groups.find((group) => group.id === selectedGroupId) ?? null;

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    drag.current = { startX: event.clientX, startWidth: paneWidth };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const resize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const next = drag.current.startWidth + event.clientX - drag.current.startX;
    setPaneWidth(Math.min(MAX_PANE_WIDTH, Math.max(MIN_PANE_WIDTH, next)));
  };

  const stopResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    drag.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const resizeWithKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const delta = event.key === "ArrowLeft" ? -16 : 16;
    setPaneWidth((width) =>
      Math.min(MAX_PANE_WIDTH, Math.max(MIN_PANE_WIDTH, width + delta)),
    );
  };

  if (status === "failed") {
    return (
      <div className="flex h-screen flex-col items-start gap-2 p-3">
        <Notice tone="danger">
          {error ?? "Could not load Hammock state."}
        </Notice>
        <Button variant="secondary" onClick={initialize}>
          Retry
        </Button>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="flex h-screen items-start p-3">
        <span className="text-sm text-muted-foreground">Loading…</span>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
      <Toolbar onNewGroup={() => setCreateOpen(true)} />

      {recovered ? (
        <div className="px-3 pt-2">
          <Notice tone="warning">
            Hammock could not read the saved state, so it started empty. The
            unreadable data was kept.
          </Notice>
        </div>
      ) : null}

      {error ? (
        <div className="px-3 pt-2">
          <Notice tone="danger">{error}</Notice>
        </div>
      ) : null}

      {selected ? (
        layout === "dashboard" ? (
          <div className="flex min-h-0 flex-1">
            <div
              style={{ width: paneWidth }}
              className="flex shrink-0 flex-col border-r border-border"
            >
              <GroupList onNewGroup={() => setCreateOpen(true)} />
            </div>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize group list"
              tabIndex={0}
              onPointerDown={startResize}
              onPointerMove={resize}
              onPointerUp={stopResize}
              onKeyDown={resizeWithKeyboard}
              className="w-px shrink-0 cursor-col-resize bg-border hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
            />
            <div className="flex min-w-0 flex-1 flex-col">
              <AppRoutes layout="dashboard" />
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <AppRoutes layout="sidepanel" />
          </div>
        )
      ) : (
        <div className="flex min-h-0 flex-1 items-start p-3">
          <EmptyState
            text="No groups yet."
            actions={
              <Button variant="primary" onClick={() => setCreateOpen(true)}>
                New group
              </Button>
            }
          />
        </div>
      )}

      <StreamBar />

      <CreateGroupDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}
