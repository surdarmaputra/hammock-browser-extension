import { useEffect, useState } from "react";

import { BASE_URL_KEY } from "@/core/ops/groups";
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
  const group = useAppStore(
    (store) =>
      store.state?.groups.find((candidate) => candidate.id === groupId) ?? null,
  );

  // New environments start from the active one so the user only edits what
  // differs, and the name is good to go without typing.
  const defaultName = `Environment ${(group?.environments.length ?? 0) + 1}`;
  const activeEnvironment =
    group?.environments.find(
      (environment) => environment.id === group.activeEnvironmentId,
    ) ??
    group?.environments[0] ??
    null;
  const defaultBaseUrl =
    activeEnvironment?.variables.find(
      (variable) => variable.key === BASE_URL_KEY,
    )?.value ?? "";

  const [name, setName] = useState(defaultName);
  const [baseUrl, setBaseUrl] = useState(defaultBaseUrl);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(defaultName);
    setBaseUrl(defaultBaseUrl);
    setNotice(null);
  }, [defaultBaseUrl, defaultName, open]);

  const submit = async () => {
    const id = await addEnvironment(
      groupId,
      name.trim() || defaultName,
      baseUrl,
    );
    if (id) {
      onOpenChange(false);
      return;
    }
    setNotice("Could not add the environment. Try again.");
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
            // The default name is selected, so typing replaces it.
            onFocus={(event) => event.currentTarget.select()}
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
