import { useEffect, useMemo, useState } from "react";

import { mergeVariables } from "@/core/compile";
import type { Endpoint, Group, Variable } from "@/core/model";
import { useAppStore } from "@/ui/app/store";
import {
  Button,
  EmptyState,
  Input,
  Notice,
  SectionLabel,
} from "@/ui/components";
import { AddEndpointDialog } from "./AddEndpointDialog";
import { useEndpointMutationStore } from "./endpoint-mutations";
import { EndpointRow } from "./EndpointRow";
import { MoveEndpointsDialog } from "./MoveEndpointsDialog";
import { useLifetimeHits } from "./use-lifetime-hits";

const EMPTY_ENDPOINTS: Endpoint[] = [];
const EMPTY_VARIABLES: Variable[] = [];
const EMPTY_GROUPS: Group[] = [];

function matches(endpoint: Endpoint, query: string): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = [
    endpoint.method,
    endpoint.url,
    endpoint.name,
    ...endpoint.tags,
  ]
    .join(" ")
    .toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

/** `#/mocks`: searchable endpoint list for the selected group. */
export function MocksList() {
  const group = useAppStore(
    (store) =>
      store.state?.groups.find(
        (candidate) => candidate.id === store.selectedGroupId,
      ) ?? null,
  );
  const groups = useAppStore((store) => store.state?.groups ?? EMPTY_GROUPS);
  const globalVariables = useAppStore(
    (store) => store.state?.globalVariables ?? EMPTY_VARIABLES,
  );
  const error = useEndpointMutationStore((store) => store.error);
  const { totals: hits, loaded: hitsLoaded } = useLifetimeHits();
  const [search, setSearch] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selection, setSelection] = useState<string[]>([]);
  const [moveOpen, setMoveOpen] = useState(false);

  const endpoints = group?.endpoints ?? EMPTY_ENDPOINTS;
  const visible = useMemo(
    () => endpoints.filter((endpoint) => matches(endpoint, search)),
    [endpoints, search],
  );
  const variables = useMemo(
    () => (group ? mergeVariables(globalVariables, group) : {}),
    [globalVariables, group],
  );

  // Selection belongs to one group's list; a switch starts clean.
  const groupId = group?.id;
  useEffect(() => {
    setSelecting(false);
    setSelection([]);
    setMoveOpen(false);
  }, [groupId]);

  if (!group) return null;

  const present = new Set(endpoints.map((endpoint) => endpoint.id));
  const selectedIds = selection.filter((id) => present.has(id));
  const selected = new Set(selectedIds);
  const hasOtherGroups = groups.some((candidate) => candidate.id !== group.id);
  const allVisibleSelected =
    visible.length > 0 &&
    visible.every((endpoint) => selected.has(endpoint.id));

  const toggleSelected = (endpointId: string, next: boolean) => {
    setSelection((current) =>
      next
        ? current.includes(endpointId)
          ? current
          : [...current, endpointId]
        : current.filter((id) => id !== endpointId),
    );
  };
  const toggleAllVisible = (next: boolean) => {
    const visibleIds = new Set(visible.map((endpoint) => endpoint.id));
    setSelection((current) =>
      next
        ? [...new Set([...current, ...visibleIds])]
        : current.filter((id) => !visibleIds.has(id)),
    );
  };
  const cancelSelection = () => {
    setSelecting(false);
    setSelection([]);
  };

  return (
    <div className="flex flex-col gap-3 p-3">
      {error ? <Notice tone="danger">{error}</Notice> : null}

      {endpoints.length > 0 ? (
        <>
          {selecting ? (
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                className="ml-2 size-3.5 shrink-0 accent-accent"
                aria-label="Select all endpoints"
                checked={allVisibleSelected}
                disabled={visible.length === 0}
                onChange={(event) => toggleAllVisible(event.target.checked)}
              />
              <span className="flex-1 text-sm text-muted-foreground">
                {selectedIds.length} selected
              </span>
              <Button
                variant="primary"
                disabled={selectedIds.length === 0}
                onClick={() => setMoveOpen(true)}
              >
                Move to group…
              </Button>
              <Button variant="secondary" onClick={cancelSelection}>
                Cancel
              </Button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <SectionLabel>Endpoints</SectionLabel>
              <div className="flex items-center gap-1">
                {hasOtherGroups ? (
                  <Button
                    variant="secondary"
                    onClick={() => setSelecting(true)}
                  >
                    Select
                  </Button>
                ) : null}
                <Button variant="primary" onClick={() => setAddOpen(true)}>
                  Add endpoint
                </Button>
              </div>
            </div>
          )}
          <Input
            aria-label="Search endpoints"
            placeholder="Search method, URL, name or tag"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {visible.length > 0 ? (
            <ul className="border-t border-border">
              {visible.map((endpoint) => (
                <EndpointRow
                  key={endpoint.id}
                  groupId={group.id}
                  endpoint={endpoint}
                  variables={variables}
                  hitCount={hits.endpoints[endpoint.id]?.count ?? 0}
                  hitFlashEnabled={hitsLoaded}
                  selectable={selecting}
                  selected={selected.has(endpoint.id)}
                  onSelectedChange={(next) => toggleSelected(endpoint.id, next)}
                />
              ))}
            </ul>
          ) : (
            <EmptyState
              text="No endpoints match the search."
              actions={
                <Button variant="secondary" onClick={() => setSearch("")}>
                  Clear search
                </Button>
              }
            />
          )}
        </>
      ) : (
        <EmptyState
          text="No endpoints in this group."
          actions={
            <Button variant="primary" onClick={() => setAddOpen(true)}>
              Add endpoint
            </Button>
          }
        />
      )}

      <AddEndpointDialog
        groupId={group.id}
        open={addOpen}
        onOpenChange={setAddOpen}
      />
      <MoveEndpointsDialog
        open={moveOpen}
        onOpenChange={setMoveOpen}
        sourceGroup={group}
        endpointIds={selectedIds}
        onMoved={cancelSelection}
      />
    </div>
  );
}
