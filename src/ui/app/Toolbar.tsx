import { Braces, ChevronDown, FlaskConical, ScrollText } from "lucide-react";
import { useState } from "react";
import { useLocation } from "wouter";

import { hammockFileName, serializeHammock } from "@/core/importers/hammock";
import type { Group } from "@/core/model";
import { resetHitTotals } from "@/storage/hits-repo";
import { useAppStore } from "@/ui/app/store";
import {
  Button,
  IconButton,
  Menu,
  Switch,
  type MenuItem,
} from "@/ui/components";
import { AgentAccessDialog } from "@/ui/features/agent/AgentAccessDialog";
import { EnvironmentSwitcher } from "@/ui/features/environments/EnvironmentSwitcher";
import {
  DeleteGroupDialog,
  RenameGroupDialog,
} from "@/ui/features/groups/GroupDialogs";
import { ImportDialog } from "@/ui/features/import/ImportDialog";
import { LOG_ROUTE } from "@/ui/features/log/routes";
import { TEST_ROUTE } from "@/ui/features/test-request/routes";
import { VARIABLES_ROUTE } from "@/ui/features/variables/routes";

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
  const setSettingsEnabled = useAppStore((store) => store.setSettingsEnabled);

  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [agentOpen, setAgentOpen] = useState(false);

  const selected = groups.find((group) => group.id === selectedGroupId) ?? null;
  const index = selected
    ? groups.findIndex((group) => group.id === selected.id)
    : -1;

  const items: MenuItem[] = [
    ...groups.map((group) => ({
      label: group.name,
      onSelect: () => selectGroup(group.id),
    })),
    { label: "New group", onSelect: onNewGroup },
    { label: "Import", onSelect: () => setImportOpen(true) },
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
    {
      label: "Reset counters",
      onSelect: () => void resetHitTotals(),
    },
    { label: "Agent access", onSelect: () => setAgentOpen(true) },
    {
      label: "Delete group",
      destructive: true,
      disabled: !selected,
      onSelect: () => setDeleteOpen(true),
    },
  ];

  return (
    <header className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-3">
      <Menu
        aria-label="Groups"
        trigger={
          <Button
            variant="ghost"
            aria-label="Group menu"
            className="min-w-0 flex-1 justify-between gap-1 px-1.5"
          >
            <span className="truncate">{selected?.name ?? "No group"}</span>
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          </Button>
        }
        items={items}
      />
      <EnvironmentSwitcher />
      <IconButton label="Test a request" onClick={() => navigate(TEST_ROUTE)}>
        <FlaskConical />
      </IconButton>
      <IconButton label="Log" onClick={() => navigate(LOG_ROUTE)}>
        <ScrollText />
      </IconButton>
      <IconButton label="Variables" onClick={() => navigate(VARIABLES_ROUTE)}>
        <Braces />
      </IconButton>
      <Switch
        aria-label="Hammock enabled"
        checked={settingsEnabled}
        onCheckedChange={(enabled) => void setSettingsEnabled(enabled)}
      />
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
      <AgentAccessDialog open={agentOpen} onOpenChange={setAgentOpen} />
    </header>
  );
}
