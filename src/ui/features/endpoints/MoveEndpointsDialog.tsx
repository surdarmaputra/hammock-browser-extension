import { useEffect, useMemo, useState } from "react";

import type { Group } from "@/core/model";
import { checkMove } from "@/core/ops/move-check";
import { useAppStore } from "@/ui/app/store";
import { Button, Dialog, Notice, Select, SectionLabel } from "@/ui/components";
import { moveEndpoints } from "./endpoint-mutations";

const EMPTY_GROUPS: Group[] = [];

export interface MoveEndpointsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sourceGroup: Group;
  endpointIds: string[];
  /** Runs after the state write landed; the list leaves select mode. */
  onMoved: () => void;
}

/** Pick another group for the selected endpoints and show what the move changes. */
export function MoveEndpointsDialog({
  open,
  onOpenChange,
  sourceGroup,
  endpointIds,
  onMoved,
}: MoveEndpointsDialogProps) {
  const state = useAppStore((store) => store.state);
  const groups = state?.groups ?? EMPTY_GROUPS;
  const [targetId, setTargetId] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const targets = useMemo(
    () => groups.filter((group) => group.id !== sourceGroup.id),
    [groups, sourceGroup.id],
  );
  const target = targets.find((group) => group.id === targetId) ?? null;
  const check = useMemo(
    () =>
      state && targetId
        ? checkMove(state, sourceGroup.id, endpointIds, targetId)
        : null,
    [endpointIds, sourceGroup.id, state, targetId],
  );

  useEffect(() => {
    if (!open) return;
    setTargetId("");
    setNotice(null);
    setBusy(false);
  }, [open]);

  const count = endpointIds.length;
  const submit = async () => {
    if (!targetId || busy) return;
    setBusy(true);
    const saved = await moveEndpoints(sourceGroup.id, endpointIds, targetId);
    setBusy(false);
    if (!saved) {
      setNotice("Could not move the endpoints. Try again.");
      return;
    }
    onMoved();
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Move ${count} ${count === 1 ? "endpoint" : "endpoints"}`}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!targetId || busy}
            onClick={() => void submit()}
          >
            Move
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2">
        <div className="flex flex-col gap-1">
          <SectionLabel>Group</SectionLabel>
          <Select
            aria-label="Target group"
            value={targetId}
            onValueChange={setTargetId}
            options={targets.map((group) => ({
              value: group.id,
              label: group.name,
            }))}
            placeholder="Select a group"
          />
        </div>

        {check && target && check.duplicates.length > 0 ? (
          <Notice tone="warning">
            {check.duplicates.length}{" "}
            {check.duplicates.length === 1 ? "endpoint" : "endpoints"} already{" "}
            {check.duplicates.length === 1 ? "exists" : "exist"} in{" "}
            {target.name} with the same method and URL. Both are kept; the
            existing one keeps matching first.
          </Notice>
        ) : null}
        {check && target && check.missingVariables.length > 0 ? (
          <Notice tone="warning">
            Missing variables in {target.name}:{" "}
            {check.missingVariables.join(", ")}. Requests that use them will not
            resolve until you add them.
          </Notice>
        ) : null}
        {notice ? <Notice tone="danger">{notice}</Notice> : null}
      </div>
    </Dialog>
  );
}
