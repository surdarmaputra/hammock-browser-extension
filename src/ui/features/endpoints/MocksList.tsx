import { useMemo, useState } from "react";

import { mergeVariables } from "@/core/compile";
import type { Endpoint, Variable } from "@/core/model";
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
import { useLifetimeHits } from "./use-lifetime-hits";

const EMPTY_ENDPOINTS: Endpoint[] = [];
const EMPTY_VARIABLES: Variable[] = [];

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
  const globalVariables = useAppStore(
    (store) => store.state?.globalVariables ?? EMPTY_VARIABLES,
  );
  const error = useEndpointMutationStore((store) => store.error);
  const { totals: hits, loaded: hitsLoaded } = useLifetimeHits();
  const [search, setSearch] = useState("");
  const [addOpen, setAddOpen] = useState(false);

  const endpoints = group?.endpoints ?? EMPTY_ENDPOINTS;
  const visible = useMemo(
    () => endpoints.filter((endpoint) => matches(endpoint, search)),
    [endpoints, search],
  );
  const variables = useMemo(
    () => (group ? mergeVariables(globalVariables, group) : {}),
    [globalVariables, group],
  );

  if (!group) return null;

  return (
    <div className="flex flex-col gap-3 p-3">
      {error ? <Notice tone="danger">{error}</Notice> : null}

      {endpoints.length > 0 ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <SectionLabel>Endpoints</SectionLabel>
            <Button variant="primary" onClick={() => setAddOpen(true)}>
              Add endpoint
            </Button>
          </div>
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
    </div>
  );
}
