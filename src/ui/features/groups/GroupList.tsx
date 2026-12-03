import { Plus } from "lucide-react";

import type { Group } from "@/core/model";
import { useAppStore } from "@/ui/app/store";
import {
  Button,
  EmptyState,
  IconButton,
  SectionLabel,
  cn,
} from "@/ui/components";

const EMPTY_GROUPS: Group[] = [];

export function GroupList({ onNewGroup }: { onNewGroup: () => void }) {
  const groups = useAppStore((store) => store.state?.groups ?? EMPTY_GROUPS);
  const selectedGroupId = useAppStore((store) => store.selectedGroupId);
  const selectGroup = useAppStore((store) => store.selectGroup);

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-border px-3">
        <SectionLabel>Groups</SectionLabel>
        <IconButton label="New group" onClick={onNewGroup}>
          <Plus />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {groups.length > 0 ? (
          <ul>
            {groups.map((group) => {
              const selected = group.id === selectedGroupId;
              return (
                <li key={group.id}>
                  <button
                    type="button"
                    aria-current={selected ? "true" : undefined}
                    onClick={() => selectGroup(group.id)}
                    className={cn(
                      "flex h-8 w-full items-center gap-2 border-l-2 px-3 text-left text-base",
                      selected
                        ? "border-accent bg-surface-selected text-foreground"
                        : "border-transparent text-foreground hover:bg-surface-hover",
                    )}
                  >
                    <span
                      className={cn(
                        "min-w-0 flex-1 truncate",
                        !group.enabled && "text-subtle-foreground",
                      )}
                    >
                      {group.name}
                    </span>
                    {group.enabled ? null : (
                      <span className="shrink-0 text-xs text-subtle-foreground">
                        Off
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="p-3">
            <EmptyState
              text="No groups yet."
              actions={
                <Button variant="primary" onClick={onNewGroup}>
                  New group
                </Button>
              }
            />
          </div>
        )}
      </div>
    </div>
  );
}
