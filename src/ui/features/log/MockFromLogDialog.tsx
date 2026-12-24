import { useEffect, useState } from "react";

import { describeStream } from "@/core/ndjson";
import type { Group } from "@/core/model";
import type { RequestLogEntry } from "@/runtime/messages";
import { Button, Dialog, Notice, SectionLabel, Select } from "@/ui/components";
import {
  bodyFor,
  createMockFromLog,
  mockUrlPattern,
  type MockCreation,
} from "./mock-from-log";

export interface MockFromLogDialogProps {
  entry: RequestLogEntry;
  groups: Group[];
  defaultGroupId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (creation: MockCreation) => void;
}

/** Target group picker for "Mock this" (SPEC §8.3). */
export function MockFromLogDialog({
  entry,
  groups,
  defaultGroupId,
  open,
  onOpenChange,
  onCreated,
}: MockFromLogDialogProps) {
  const fallback = groups[0]?.id ?? "";
  const [groupId, setGroupId] = useState(defaultGroupId ?? fallback);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const known = groups.some((group) => group.id === defaultGroupId);
    setGroupId(known ? (defaultGroupId ?? fallback) : fallback);
    setNotice(null);
    setSaving(false);
  }, [open, defaultGroupId, fallback, groups]);

  const group = groups.find((candidate) => candidate.id === groupId) ?? null;
  const pattern = group === null ? "" : mockUrlPattern(group, entry);
  const matchesExisting =
    group?.endpoints.some(
      (endpoint) =>
        endpoint.url === pattern &&
        (endpoint.method === entry.method ||
          endpoint.method === "ANY" ||
          entry.method === "ANY"),
    ) ?? false;

  const body = bodyFor(entry);

  const submit = async () => {
    if (group === null || saving) return;
    setSaving(true);
    setNotice(null);
    try {
      const creation = await createMockFromLog(group.id, entry);
      onCreated(creation);
      onOpenChange(false);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Mock this request"
      description="Adds the captured real response to a group."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={group === null || saving}
            onClick={() => void submit()}
          >
            Add mock
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <SectionLabel>Group</SectionLabel>
          <Select
            aria-label="Group"
            value={groupId}
            onValueChange={setGroupId}
            options={groups.map((candidate) => ({
              value: candidate.id,
              label: candidate.name,
            }))}
          />
        </div>
        <div className="flex flex-col gap-1">
          <SectionLabel>URL pattern</SectionLabel>
          <span className="break-all font-mono text-sm text-muted-foreground">
            {pattern || "No group"}
          </span>
          <span className="text-xs text-muted-foreground">
            {matchesExisting
              ? "Adds a variant to the matching endpoint."
              : "Creates a new endpoint with this variant."}
          </span>
        </div>
        {body.type === "ndjson" ? (
          <div className="flex flex-col gap-1">
            <SectionLabel>NDJSON stream</SectionLabel>
            <span className="text-sm text-muted-foreground">
              {describeStream(body)}
              {entry.lineOffsetsMs ? " Uses the recorded timing." : ""}
            </span>
          </div>
        ) : null}
        {notice ? <Notice tone="danger">{notice}</Notice> : null}
      </div>
    </Dialog>
  );
}
