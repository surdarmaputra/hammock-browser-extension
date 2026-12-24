import { BookOpen, ChevronDown, FlaskConical } from "lucide-react";
import { useState } from "react";
import { useLocation } from "wouter";

import { hammockFileName, serializeHammock } from "@/core/importers/hammock";
import type { Group } from "@/core/model";
import { resetHitTotals } from "@/storage/hits-repo";
import { useAppStore } from "@/ui/app/store";
import {
  Button,
  ButtonLink,
  IconButton,
  Menu,
  StatusPill,
  Switch,
  cn,
  type MenuEntry,
} from "@/ui/components";
import { AgentAccessButton } from "@/ui/features/agent/AgentAccessButton";
import { EnvironmentSwitcher } from "@/ui/features/environments/EnvironmentSwitcher";
import {
  DeleteGroupDialog,
  RenameGroupDialog,
} from "@/ui/features/groups/GroupDialogs";
import { ImportDialog } from "@/ui/features/import/ImportDialog";
import { TEST_ROUTE } from "@/ui/features/test-request/routes";

const EMPTY_GROUPS: Group[] = [];

function downloadGroup(group: Group) {
  const blob = new Blob([serializeHammock([group])], {
    type: "application/json",
  });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = hammockFileName(group.name);
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(href), 0);
}

export function Toolbar({ onNewGroup }: { onNewGroup: () => void }) {
  const [, navigate] = useLocation();
  const groups = useAppStore((store) => store.state?.groups ?? EMPTY_GROUPS);
  const selectedGroupId = useAppStore((store) => store.selectedGroupId);
  const settingsEnabled = useAppStore(
    (store) => store.state?.settings.enabled ?? true,
  );
  const selectGroup = useAppStore((store) => store.selectGroup);
  const duplicateGroup = useAppStore((store) => store.duplicateGroup);
  const moveGroup = useAppStore((store) => store.moveGroup);
  const setGroupEnabled = useAppStore((store) => store.setGroupEnabled);
  const setSettingsEnabled = useAppStore((store) => store.setSettingsEnabled);

  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const selected = groups.find((group) => group.id === selectedGroupId) ?? null;
  const index = selected
    ? groups.findIndex((group) => group.id === selected.id)
    : -1;

  const items: MenuEntry[] = [
    ...groups.map((group) => ({
      label: group.name,
      onSelect: () => selectGroup(group.id),
      hint: group.enabled ? "On" : "Off",
      hintTone: group.enabled ? ("accent" as const) : ("muted" as const),
      muted: !group.enabled,
      selected: group.id === selectedGroupId,
    })),
    { type: "separator" },
    { label: "New group", onSelect: onNewGroup },
    { label: "Import", onSelect: () => setImportOpen(true) },
    { type: "separator" },
    {
      label: "Export group",
      disabled: !selected,
      onSelect: () => {
        if (selected) downloadGroup(selected);
      },
    },
    {
      label: "Rename group",
      disabled: !selected,
      onSelect: () => setRenameOpen(true),
    },
    {
      label: "Duplicate group",
      disabled: !selected,
      onSelect: () => {
        if (selected) void duplicateGroup(selected.id);
      },
    },
    {
      label: "Move up",
      disabled: !selected || index <= 0,
      onSelect: () => {
        if (selected) void moveGroup(selected.id, "up");
      },
    },
    {
      label: "Move down",
      disabled: !selected || index === groups.length - 1,
      onSelect: () => {
        if (selected) void moveGroup(selected.id, "down");
      },
    },
    { type: "separator" },
    {
      label: "Reset counters",
      onSelect: () => void resetHitTotals(),
    },
    {
      label: "Delete group",
      destructive: true,
      disabled: !selected,
      onSelect: () => setDeleteOpen(true),
    },
  ];

  return (
    <header className="flex shrink-0 flex-col border-b border-border md:flex-row md:items-center">
      <div className="flex h-10 min-w-0 items-center gap-2 px-3 md:w-72 md:flex-none">
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="text-sm font-semibold text-foreground">Hammock</span>
          <Switch
            aria-label="Hammock enabled"
            checked={settingsEnabled}
            onCheckedChange={(enabled) => void setSettingsEnabled(enabled)}
          />
        </div>
        <span aria-hidden className="h-4 w-px shrink-0 bg-border" />
        {selected ? (
          <Switch
            aria-label="Group enabled"
            checked={selected.enabled}
            onCheckedChange={(enabled) =>
              void setGroupEnabled(selected.id, enabled)
            }
          />
        ) : null}
        <Menu
          aria-label="Groups"
          trigger={
            <Button
              variant="ghost"
              aria-label="Group menu"
              className="min-w-0 flex-1 justify-between! gap-1 px-1.5"
            >
              <span
                className={cn(
                  "truncate",
                  selected && !selected.enabled && "text-subtle-foreground",
                )}
              >
                {selected?.name ?? "No group"}
              </span>
              <span className="flex shrink-0 items-center gap-1">
                {selected ? (
                  <StatusPill tone={selected.enabled ? "accent" : "muted"}>
                    {selected.enabled ? "On" : "Off"}
                  </StatusPill>
                ) : null}
                <ChevronDown className="size-3.5 text-muted-foreground" />
              </span>
            </Button>
          }
          items={items}
        />
      </div>
      <div className="flex h-10 items-center gap-2 border-t border-border px-3 md:flex-1 md:border-t-0">
        <EnvironmentSwitcher />
        <IconButton label="Test a request" onClick={() => navigate(TEST_ROUTE)}>
          <FlaskConical />
        </IconButton>
        <AgentAccessButton />
        <ButtonLink
          href="https://usehammock.netlify.app/guide/"
          target="_blank"
          rel="noopener noreferrer"
          title="Open the Hammock user guide"
          className="ml-auto gap-1.5 px-2 [&_svg]:size-4 [&_svg]:[stroke-width:1.75]"
        >
          <BookOpen />
          <span className="text-sm">Guide</span>
        </ButtonLink>
      </div>
      <RenameGroupDialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        group={selected}
      />
      <DeleteGroupDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        group={selected}
      />
      <ImportDialog open={importOpen} onOpenChange={setImportOpen} />
    </header>
  );
}
