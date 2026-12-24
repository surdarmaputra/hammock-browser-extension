import { ArrowLeft } from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation } from "wouter";

import type { RequestLogEntry } from "@/runtime/messages";
import { useAppStore } from "@/ui/app/store";
import {
  Button,
  EmptyState,
  IconButton,
  Input,
  MethodLabel,
  Notice,
  SectionLabel,
  Select,
  StatusCode,
  cn,
} from "@/ui/components";
import { MiddleTruncate } from "@/ui/features/endpoints/MiddleTruncate";
import { endpointRoute } from "@/ui/features/endpoints/routes";
import { MockFromLogDialog } from "./MockFromLogDialog";
import type { MockCreation } from "./mock-from-log";
import { useRequestLog } from "./use-request-log";

const OUTCOME_OPTIONS = [
  { value: "all", label: "All outcomes" },
  { value: "mocked", label: "Mocked" },
  { value: "passthrough", label: "Passthrough" },
  { value: "unmatched", label: "Unmatched" },
];

const TIME_FORMAT = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

function formatTime(at: number): string {
  const date = new Date(at);
  const milliseconds = String(date.getMilliseconds()).padStart(3, "0");
  return `${TIME_FORMAT.format(date)}.${milliseconds}`;
}

function outcomeTone(outcome: RequestLogEntry["outcome"]): string {
  if (outcome === "mocked") return "text-accent";
  if (outcome === "unmatched") return "text-warning";
  return "text-muted-foreground";
}

function entryMatches(
  entry: RequestLogEntry,
  outcome: string,
  query: string,
): boolean {
  if (outcome !== "all" && entry.outcome !== outcome) return false;
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = [
    entry.method,
    entry.url,
    entry.outcome,
    entry.status === null ? "err" : String(entry.status),
  ]
    .join(" ")
    .toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

function HeaderTable({ headers }: { headers: Record<string, string> }) {
  const rows = Object.entries(headers);
  if (rows.length === 0) {
    return <span className="text-sm text-muted-foreground">None</span>;
  }
  return (
    <dl className="flex flex-col gap-0.5">
      {rows.map(([key, value]) => (
        <div key={key} className="flex gap-2 font-mono text-xs">
          <dt className="shrink-0 text-muted-foreground">{key}:</dt>
          <dd className="min-w-0 break-all text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function BodyBlock({ body }: { body: string | null }) {
  if (body === null) {
    return <span className="text-sm text-muted-foreground">No text body.</span>;
  }
  if (body === "") {
    return <span className="text-sm text-muted-foreground">Empty body.</span>;
  }
  return (
    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-[4px] border border-border bg-surface p-2 font-mono text-xs text-foreground">
      {body}
    </pre>
  );
}

function LogEntryDetail({
  entry,
  onBack,
}: {
  entry: RequestLogEntry;
  onBack: () => void;
}) {
  const groups = useAppStore((store) => store.state?.groups ?? []);
  const selectedGroupId = useAppStore((store) => store.selectedGroupId);
  const selectedGroup = groups.find((group) => group.id === selectedGroupId);
  const selectGroup = useAppStore((store) => store.selectGroup);
  const [, navigate] = useLocation();
  const [mockOpen, setMockOpen] = useState(false);
  const [created, setCreated] = useState<MockCreation | null>(null);
  const canMock = entry.outcome !== "mocked";

  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1">
          <IconButton label="Back to log" onClick={onBack}>
            <ArrowLeft />
          </IconButton>
          <SectionLabel>Request</SectionLabel>
        </div>
        {canMock ? (
          <Button variant="primary" onClick={() => setMockOpen(true)}>
            Mock this
          </Button>
        ) : null}
      </div>

      {created ? (
        <div className="flex items-center justify-between gap-2">
          <Notice tone="info">
            {`Added ${created.kind === "variant" ? "a variant" : "a new endpoint"} to ${groups.find((group) => group.id === created.groupId)?.name ?? "the group"}.`}
          </Notice>
          <Button
            onClick={() => {
              selectGroup(created.groupId);
              navigate(endpointRoute(created.endpointId));
            }}
          >
            Open mock
          </Button>
        </div>
      ) : null}

      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <MethodLabel method={entry.method} />
          {entry.status === null ? (
            <span className="font-mono text-sm text-danger">ERR</span>
          ) : (
            <StatusCode code={entry.status} />
          )}
          <span className={cn("font-mono text-xs", outcomeTone(entry.outcome))}>
            {entry.outcome}
          </span>
          <span className="ml-auto font-mono text-xs tabular-nums text-muted-foreground">
            {Math.round(entry.durationMs)} ms
          </span>
        </div>
        <span className="break-all font-mono text-sm text-foreground">
          {entry.url}
        </span>
        <span className="font-mono text-xs tabular-nums text-muted-foreground">
          {formatTime(entry.at)}
        </span>
      </div>

      <section className="flex flex-col gap-2">
        <SectionLabel>Request headers</SectionLabel>
        <HeaderTable headers={entry.requestHeaders} />
        <SectionLabel>Request body</SectionLabel>
        <BodyBlock body={entry.requestBody} />
      </section>

      <section className="flex flex-col gap-2">
        <SectionLabel>Response headers</SectionLabel>
        <HeaderTable headers={entry.responseHeaders} />
        <SectionLabel>Response body</SectionLabel>
        <BodyBlock body={entry.responseBody} />
      </section>

      {canMock ? (
        <MockFromLogDialog
          entry={entry}
          groups={groups}
          defaultGroupId={selectedGroup?.id ?? null}
          open={mockOpen}
          onOpenChange={setMockOpen}
          onCreated={setCreated}
        />
      ) : null}
    </div>
  );
}

/** `#/log`: the current tab's request log (SPEC §8.3). */
export function LogView() {
  const { status, entries, message, clear } = useRequestLog();
  const [outcome, setOutcome] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const visible = useMemo(
    () =>
      entries
        .filter((entry) => entryMatches(entry, outcome, query))
        .slice()
        .reverse(),
    [entries, outcome, query],
  );

  const selected =
    selectedId === null
      ? null
      : (entries.find((entry) => entry.id === selectedId) ?? null);

  if (selected !== null) {
    return (
      <LogEntryDetail
        key={selected.id}
        entry={selected}
        onBack={() => setSelectedId(null)}
      />
    );
  }

  if (status === "unavailable") {
    return (
      <div className="p-3">
        <EmptyState text={message ?? "No tab to log."} />
      </div>
    );
  }

  if (status === "loading") {
    return (
      <div className="p-3">
        <span className="text-sm text-muted-foreground">Loading…</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 p-3">
      <div className="flex items-center justify-between gap-2">
        <SectionLabel>Requests</SectionLabel>
        <Button
          variant="secondary"
          disabled={entries.length === 0}
          onClick={clear}
        >
          Clear
        </Button>
      </div>

      <div className="flex items-center gap-2">
        <div className="w-36 shrink-0">
          <Select
            aria-label="Outcome"
            value={outcome}
            onValueChange={setOutcome}
            options={OUTCOME_OPTIONS}
          />
        </div>
        <Input
          aria-label="Filter requests"
          placeholder="Filter method, URL or status"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      {entries.length === 0 ? (
        <EmptyState text="No requests logged yet." />
      ) : visible.length === 0 ? (
        <EmptyState
          text="No requests match the filters."
          actions={
            <Button
              variant="secondary"
              onClick={() => {
                setOutcome("all");
                setQuery("");
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : (
        <ul className="border-t border-border">
          {visible.map((entry) => (
            <li
              key={entry.id}
              className="border-b border-border last:border-b-0"
            >
              <button
                type="button"
                onClick={() => setSelectedId(entry.id)}
                className="flex min-h-8 w-full items-center gap-2 px-1 py-1 text-left hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
              >
                <MethodLabel method={entry.method} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex min-w-0 items-center gap-2">
                    <MiddleTruncate
                      text={entry.url}
                      tailChars={10}
                      className="min-w-0 flex-1 text-xs"
                    />
                    {entry.status === null ? (
                      <span className="shrink-0 font-mono text-xs text-danger">
                        ERR
                      </span>
                    ) : (
                      <StatusCode code={entry.status} />
                    )}
                  </span>
                  <span className="flex items-center gap-1 font-mono text-[11px] leading-4 text-muted-foreground">
                    <span className="tabular-nums">{formatTime(entry.at)}</span>
                    <span>·</span>
                    <span className={outcomeTone(entry.outcome)}>
                      {entry.outcome}
                    </span>
                    <span>·</span>
                    <span className="tabular-nums">
                      {Math.round(entry.durationMs)} ms
                    </span>
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
