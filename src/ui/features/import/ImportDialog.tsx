import { useEffect, useState } from "react";
import { browser } from "wxt/browser";

import { applyImport } from "@/core/importers/apply";
import {
  applyCapturedResponse,
  curlBodySuggestion,
  curlFetchRequest,
  withBodyCondition,
  type CurlFetchRequest,
} from "@/core/importers/curl";
import {
  endpointKey,
  type ImportDecision,
  type ImportResult,
  type ImportTarget,
} from "@/core/importers/types";
import type { ConditionGroup, Group } from "@/core/model";
import { updateState } from "@/storage/state-repo";
import { useAppStore } from "@/ui/app/store";
import {
  Button,
  Dialog,
  Input,
  MethodLabel,
  Notice,
  SectionLabel,
  SegmentedControl,
  Select,
  Tabs,
  Textarea,
} from "@/ui/components";
import {
  importerIds,
  importers,
  type ImportSource,
  type ImporterId,
} from "./registry";

const EMPTY_GROUPS: Group[] = [];

const SOURCE_TABS: { value: ImportSource; label: string }[] = [
  { value: "file", label: "File" },
  { value: "paste", label: "Paste" },
  { value: "url", label: "URL" },
];

const DECISION_OPTIONS = [
  { value: "merge", label: "Merge variants" },
  { value: "replace", label: "Replace" },
  { value: "skip", label: "Skip" },
];

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface ImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ImportDialog({ open, onOpenChange }: ImportDialogProps) {
  const groups = useAppStore((store) => store.state?.groups ?? EMPTY_GROUPS);
  const [source, setSource] = useState<ImportSource>("file");
  const [importerId, setImporterId] = useState<ImporterId | "">(
    importerIds[0] ?? "",
  );
  const [pasteText, setPasteText] = useState("");
  const [url, setUrl] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [parsedResult, setParsedResult] = useState<ImportResult | null>(null);
  const [capture, setCapture] = useState(false);
  const [matchBody, setMatchBody] = useState(false);
  const [bodyCondition, setBodyCondition] = useState<ConditionGroup | null>(
    null,
  );
  const [included, setIncluded] = useState<Set<number>>(new Set());
  const [targetKind, setTargetKind] = useState<"new" | "existing">("new");
  const [newName, setNewName] = useState("");
  const [targetGroupId, setTargetGroupId] = useState("");
  const [decisions, setDecisions] = useState<Record<string, ImportDecision>>(
    {},
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSource("file");
    setImporterId(importerIds[0] ?? "");
    setPasteText("");
    setUrl("");
    setFileName(null);
    setResult(null);
    setParsedResult(null);
    setCapture(false);
    setMatchBody(false);
    setBodyCondition(null);
    setIncluded(new Set());
    setTargetKind("new");
    setNewName("");
    const current = useAppStore.getState();
    setTargetGroupId(
      current.selectedGroupId ?? current.state?.groups[0]?.id ?? "",
    );
    setDecisions({});
    setError(null);
    setBusy(false);
  }, [open]);

  const importer = importerId ? importers[importerId] : undefined;

  useEffect(() => {
    if (importer && !importer.sources.includes(source)) {
      setSource(importer.sources[0] ?? "file");
    }
  }, [importer, source]);

  const readResult = async (text: string) => {
    if (!importer) throw new Error("No importer is registered.");
    if (!text.trim()) throw new Error("There is nothing to import.");
    const parsed = await importer.parse(text);
    setParsedResult(parsed);
    setResult(parsed);
    setCapture(false);
    setMatchBody(false);
    setBodyCondition(importer.id === "curl" ? curlBodySuggestion(text) : null);
    setIncluded(new Set(parsed.endpoints.map((_, index) => index)));
    setNewName(parsed.groupName);
    setDecisions({});
  };

  const runParse = async (text: string) => {
    setBusy(true);
    setError(null);
    try {
      await readResult(text);
    } catch (parseError) {
      setResult(null);
      setError(errorText(parseError));
    } finally {
      setBusy(false);
    }
  };

  const selectFile = async (file: File) => {
    setFileName(file.name);
    let text: string;
    try {
      text = await file.text();
    } catch (fileError) {
      setError(errorText(fileError));
      return;
    }
    await runParse(text);
  };

  const loadUrl = async () => {
    let target: URL;
    try {
      target = new URL(url.trim());
    } catch {
      setError("Enter a valid URL, including http:// or https://.");
      return;
    }
    if (target.protocol !== "http:" && target.protocol !== "https:") {
      setError("Only http(s) URLs can be imported.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      // Permissions must be requested from the click gesture before any await.
      const granted = await browser.permissions.request({
        origins: [`${target.protocol}//${target.hostname}/*`],
      });
      if (!granted) {
        setError(`Permission for ${target.origin} was denied.`);
        return;
      }
      const response = await fetch(target.toString());
      if (!response.ok) {
        throw new Error(`The URL responded with ${response.status}.`);
      }
      await readResult(await response.text());
    } catch (fetchError) {
      setResult(null);
      setError(errorText(fetchError));
    } finally {
      setBusy(false);
    }
  };

  const captureResponse = async (checked: boolean) => {
    if (!checked || !parsedResult) return;
    let request: CurlFetchRequest;
    try {
      request = curlFetchRequest(pasteText);
    } catch (captureError) {
      setError(errorText(captureError));
      return;
    }
    let origin: URL;
    try {
      origin = new URL(request.url);
    } catch {
      setError("The command does not contain an absolute URL.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      // The permission prompt must run inside the click gesture, before any
      // other await.
      const granted = await browser.permissions.request({
        origins: [`${origin.protocol}//${origin.hostname}/*`],
      });
      if (!granted) {
        setError(`Permission for ${origin.origin} was denied.`);
        return;
      }
      const response = await fetch(request.url, {
        method: request.method,
        headers: request.headers,
        body: request.body ?? undefined,
      });
      const text = await response.text();
      setResult(
        applyCapturedResponse(parsedResult, {
          status: response.status,
          statusText: response.statusText,
          headers: [...response.headers].map(([key, value]) => ({
            key,
            value,
          })),
          body: text,
          contentType: response.headers.get("content-type"),
        }),
      );
      setCapture(true);
    } catch (captureError) {
      setError(errorText(captureError));
    } finally {
      setBusy(false);
    }
  };

  const existingGroupId = groups.some((group) => group.id === targetGroupId)
    ? targetGroupId
    : (groups[0]?.id ?? "");
  const targetGroup =
    targetKind === "existing"
      ? (groups.find((group) => group.id === existingGroupId) ?? null)
      : null;
  const targetKeys = new Set(
    (targetGroup?.endpoints ?? []).map((endpoint) => endpointKey(endpoint)),
  );

  const toggleIncluded = (index: number) => {
    setIncluded((previous) => {
      const next = new Set(previous);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const commit = async () => {
    if (!result) return;
    const conditioned =
      matchBody && bodyCondition
        ? withBodyCondition(result, bodyCondition)
        : result;
    const endpoints = conditioned.endpoints.filter((_, index) =>
      included.has(index),
    );
    const finalResult: ImportResult = {
      ...conditioned,
      groupName: newName.trim() || result.groupName,
      endpoints,
    };
    const target: ImportTarget =
      targetKind === "existing" && targetGroup
        ? { kind: "existing", groupId: targetGroup.id }
        : { kind: "new" };

    const resolved: Record<string, ImportDecision> = {};
    if (target.kind === "existing") {
      for (const endpoint of endpoints) {
        const key = endpointKey(endpoint);
        if (targetKeys.has(key)) resolved[key] = decisions[key] ?? "merge";
      }
    }

    setBusy(true);
    setError(null);
    try {
      const before = new Set(
        useAppStore.getState().state?.groups.map((group) => group.id) ?? [],
      );
      const next = await updateState((draft) => {
        Object.assign(draft, applyImport(draft, finalResult, target, resolved));
      });
      const nextGroupId =
        target.kind === "new"
          ? (next.groups.find((group) => !before.has(group.id))?.id ?? null)
          : target.groupId;
      if (nextGroupId) {
        // The storage subscription is asynchronous; sync it now so the new
        // group can be selected deterministically.
        useAppStore.setState({ state: next });
        useAppStore.getState().selectGroup(nextGroupId);
      }
      onOpenChange(false);
    } catch (commitError) {
      setError(errorText(commitError));
    } finally {
      setBusy(false);
    }
  };

  const sourceTabs = SOURCE_TABS.filter(
    (tab) => importer?.sources.includes(tab.value) ?? false,
  );
  const canImport =
    result !== null &&
    !busy &&
    (targetKind === "new" ? newName.trim().length > 0 : targetGroup !== null);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Import"
      description="Review the endpoints before they change a group."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!canImport}
            onClick={() => void commit()}
          >
            Import
          </Button>
        </>
      }
    >
      <div className="flex max-h-[70vh] flex-col gap-3 overflow-y-auto">
        {importerIds.length > 1 ? (
          <Select
            aria-label="Import format"
            value={importerId}
            options={importerIds.map((id) => ({
              value: id,
              label: importers[id]?.label ?? id,
            }))}
            onValueChange={(value) => setImporterId(value as ImporterId)}
          />
        ) : null}

        <Tabs
          aria-label="Import source"
          value={source}
          onValueChange={(value) => setSource(value as ImportSource)}
          items={sourceTabs}
        />

        {source === "file" ? (
          <div className="flex flex-col gap-1">
            <Input
              type="file"
              accept=".json,application/json,text/plain"
              aria-label="Import file"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void selectFile(file);
              }}
            />
            {fileName ? (
              <span className="truncate font-mono text-xs text-muted-foreground">
                {fileName}
              </span>
            ) : null}
          </div>
        ) : null}

        {source === "paste" ? (
          <div className="flex flex-col gap-2">
            <Textarea
              aria-label="Paste import text"
              placeholder={
                importer?.id === "curl"
                  ? "Paste a cURL command"
                  : "Paste a Hammock JSON export"
              }
              value={pasteText}
              disabled={busy}
              onChange={(event) => setPasteText(event.target.value)}
            />
            <div>
              <Button
                variant="secondary"
                disabled={busy || !pasteText.trim()}
                onClick={() => void runParse(pasteText)}
              >
                Preview
              </Button>
            </div>
          </div>
        ) : null}

        {source === "url" ? (
          <div className="flex gap-2">
            <Input
              mono
              aria-label="Import URL"
              placeholder="https://example.com/hammock.json"
              value={url}
              disabled={busy}
              onChange={(event) => setUrl(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void loadUrl();
                }
              }}
            />
            <Button
              variant="secondary"
              disabled={busy || !url.trim()}
              onClick={() => void loadUrl()}
            >
              Load
            </Button>
          </div>
        ) : null}

        {error ? <Notice tone="danger">{error}</Notice> : null}

        {result ? (
          <>
            {result.warnings.map((warning) => (
              <Notice key={warning} tone="warning">
                {warning}
              </Notice>
            ))}

            {importer?.id === "curl" ? (
              <section className="flex flex-col gap-1">
                <SectionLabel>Options</SectionLabel>
                <label className="flex h-7 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-3.5 shrink-0 accent-accent"
                    checked={capture}
                    disabled={busy}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      if (checked) {
                        void captureResponse(true);
                      } else {
                        setCapture(false);
                        if (parsedResult) setResult(parsedResult);
                      }
                    }}
                  />
                  Capture real response
                </label>
                {bodyCondition ? (
                  <label className="flex h-7 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-3.5 shrink-0 accent-accent"
                      checked={matchBody}
                      onChange={(event) => setMatchBody(event.target.checked)}
                    />
                    Match the request body
                  </label>
                ) : null}
              </section>
            ) : null}

            <section className="flex flex-col gap-1">
              <SectionLabel>
                Endpoints ({included.size} of {result.endpoints.length})
              </SectionLabel>
              {result.endpoints.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  The file has no endpoints.
                </p>
              ) : (
                <div className="flex flex-col">
                  {result.endpoints.map((endpoint, index) => {
                    const key = endpointKey(endpoint);
                    const conflict = targetKeys.has(key);
                    return (
                      <div
                        key={`${key}-${index}`}
                        className="border-b border-border py-1 last:border-b-0"
                      >
                        <label className="flex h-8 items-center gap-2">
                          <input
                            type="checkbox"
                            aria-label={`Include ${key}`}
                            className="size-3.5 shrink-0 accent-accent"
                            checked={included.has(index)}
                            onChange={() => toggleIncluded(index)}
                          />
                          <MethodLabel method={endpoint.method} />
                          <span className="min-w-0 flex-1 truncate font-mono text-sm">
                            {endpoint.url}
                          </span>
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {endpoint.variants.length} variant
                            {endpoint.variants.length === 1 ? "" : "s"}
                          </span>
                        </label>
                        {conflict ? (
                          <div className="flex items-center gap-2 pl-6 pt-1">
                            <span className="shrink-0 text-xs text-warning">
                              Conflict
                            </span>
                            <Select
                              aria-label={`Decision for ${key}`}
                              value={decisions[key] ?? "merge"}
                              options={DECISION_OPTIONS}
                              onValueChange={(value) =>
                                setDecisions((previous) => ({
                                  ...previous,
                                  [key]: value as ImportDecision,
                                }))
                              }
                            />
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {result.environments.length > 0 ? (
              <section className="flex flex-col gap-1">
                <SectionLabel>Environments</SectionLabel>
                {result.environments.map((environment) => (
                  <div
                    key={environment.id}
                    className="flex h-7 items-center gap-2 border-b border-border last:border-b-0"
                  >
                    <span className="min-w-0 flex-1 truncate text-base">
                      {environment.name}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {environment.variables.length} variable
                      {environment.variables.length === 1 ? "" : "s"}
                    </span>
                  </div>
                ))}
              </section>
            ) : null}

            {result.variables.length > 0 ? (
              <section className="flex flex-col gap-1">
                <SectionLabel>Variables</SectionLabel>
                {result.variables.map((variable) => (
                  <div
                    key={variable.id}
                    className="flex h-7 items-center border-b border-border font-mono text-sm last:border-b-0"
                  >
                    {variable.key}
                  </div>
                ))}
              </section>
            ) : null}

            <section className="flex flex-col gap-2">
              <SectionLabel>Target</SectionLabel>
              <SegmentedControl
                aria-label="Import target"
                value={targetKind}
                onValueChange={(value) =>
                  setTargetKind(value as "new" | "existing")
                }
                options={[
                  { value: "new", label: "New group" },
                  {
                    value: "existing",
                    label: "Existing group",
                    disabled: groups.length === 0,
                  },
                ]}
              />
              {targetKind === "new" ? (
                <Input
                  aria-label="New group name"
                  value={newName}
                  disabled={busy}
                  onChange={(event) => setNewName(event.target.value)}
                />
              ) : (
                <Select
                  aria-label="Existing group"
                  value={existingGroupId}
                  options={groups.map((group) => ({
                    value: group.id,
                    label: group.name,
                  }))}
                  onValueChange={setTargetGroupId}
                />
              )}
            </section>
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
