import { useEffect, useState } from "react";

import { useAppStore } from "@/ui/app/store";
import { Button, Dialog, Input, Notice, SectionLabel } from "@/ui/components";

interface AddEnvironmentDialogProps {
  groupId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AddEnvironmentDialog({
  groupId,
  open,
  onOpenChange,
}: AddEnvironmentDialogProps) {
  const addEnvironment = useAppStore((store) => store.addEnvironment);
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName("");
    setBaseUrl("");
    setNotice(null);
  }, [open]);

  const submit = async () => {
    const next = name.trim();
    if (!next) {
      setNotice("Enter an environment name.");
      return;
    }
    const id = await addEnvironment(groupId, next, baseUrl);
    if (id) onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add environment"
      description="Environments hold the baseUrl and variables for one deployment."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void submit()}>
            Add
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <SectionLabel>Name</SectionLabel>
          <Input
            autoFocus
            aria-label="Environment name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void submit();
              }
            }}
          />
        </div>
        <div className="flex flex-col gap-1">
          <SectionLabel>Base URL</SectionLabel>
          <Input
            mono
            aria-label="Base URL"
            placeholder="https://staging.example.com"
            value={baseUrl}
            onChange={(event) => setBaseUrl(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void submit();
              }
            }}
          />
        </div>
        {notice ? <Notice tone="danger">{notice}</Notice> : null}
      </div>
    </Dialog>
  );
}
