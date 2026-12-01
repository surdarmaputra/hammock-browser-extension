import { useEffect, useState } from "react";

import type { Group } from "@/core/model";
import { DEFAULT_GROUP_NAME } from "@/core/ops/groups";
import { useAppStore } from "@/ui/app/store";
import { Button, Dialog, Input, Notice, SectionLabel } from "@/ui/components";

interface DialogControl {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function GroupNameField({
  value,
  onChange,
  onEnter,
}: {
  value: string;
  onChange: (value: string) => void;
  onEnter: () => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <SectionLabel>Name</SectionLabel>
      <Input
        autoFocus
        aria-label="Group name"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        // The default name is selected, so typing replaces it.
        onFocus={(event) => event.currentTarget.select()}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onEnter();
          }
        }}
      />
    </div>
  );
}

export function CreateGroupDialog({ open, onOpenChange }: DialogControl) {
  const createGroup = useAppStore((store) => store.createGroup);
  const [name, setName] = useState(DEFAULT_GROUP_NAME);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(DEFAULT_GROUP_NAME);
    setNotice(null);
  }, [open]);

  const submit = async () => {
    const id = await createGroup(name);
    if (id) {
      onOpenChange(false);
      return;
    }
    setNotice("Could not create the group. Try again.");
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="New group"
      description="Groups scope mocks, environments and variables to the sites of one project."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void submit()}>
            Create
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2">
        <GroupNameField
          value={name}
          onChange={setName}
          onEnter={() => void submit()}
        />
        {notice ? <Notice tone="danger">{notice}</Notice> : null}
      </div>
    </Dialog>
  );
}

export function RenameGroupDialog({
  open,
  onOpenChange,
  group,
}: DialogControl & { group: Group | null }) {
  const renameGroup = useAppStore((store) => store.renameGroup);
  const [name, setName] = useState(group?.name ?? "");
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(group?.name ?? "");
    setNotice(null);
  }, [group?.name, open]);

  const submit = async () => {
    if (!group) return;
    const next = name.trim();
    if (!next) {
      setNotice("Enter a group name.");
      return;
    }
    await renameGroup(group.id, next);
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Rename group"
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!group}
            onClick={() => void submit()}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2">
        <GroupNameField
          value={name}
          onChange={setName}
          onEnter={() => void submit()}
        />
        {notice ? <Notice tone="danger">{notice}</Notice> : null}
      </div>
    </Dialog>
  );
}

export function DeleteGroupDialog({
  open,
  onOpenChange,
  group,
}: DialogControl & { group: Group | null }) {
  const deleteGroup = useAppStore((store) => store.deleteGroup);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Delete group?"
      description={
        group
          ? `"${group.name}" and its environments and endpoints are removed.`
          : "This group and its environments and endpoints are removed."
      }
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            danger
            disabled={!group}
            onClick={() => {
              if (!group) return;
              void deleteGroup(group.id).then(() => onOpenChange(false));
            }}
          >
            Delete
          </Button>
        </>
      }
    />
  );
}
