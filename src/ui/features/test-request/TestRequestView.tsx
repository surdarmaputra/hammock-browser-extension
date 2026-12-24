import { useEffect, useMemo, useState } from "react";

import { HTTP_METHODS } from "@/core/model";
import type { UiLayout } from "@/ui/app/router";
import { useAppStore } from "@/ui/app/store";
import {
  CodeEditor,
  Input,
  KeyValueEditor,
  MethodLabel,
  Notice,
  SectionLabel,
  Select,
  StatusCode,
  type KeyValueRow,
} from "@/ui/components";
import { Field } from "@/ui/features/groups/Field";
import {
  headersFromRows,
  pageUrlForSite,
  previewTestRequest,
  type PreviewResponse,
  type TestPreview,
} from "./test-request-model";

/** `#/test`: preview the mock that would answer a request (SPEC §10). */
export function TestRequestView({ layout }: { layout: UiLayout }) {
  const state = useAppStore((store) => store.state);
  const group = useAppStore(
    (store) =>
      store.state?.groups.find(
        (candidate) => candidate.id === store.selectedGroupId,
      ) ?? null,
  );

  const site = group?.sites[0] ?? "";
  const defaultPageUrl = pageUrlForSite(site);
  const [pageUrl, setPageUrl] = useState(defaultPageUrl);
  const [method, setMethod] = useState("GET");
  const [url, setUrl] = useState("");
  const [headers, setHeaders] = useState<KeyValueRow[]>([]);
  const [body, setBody] = useState("");

  useEffect(() => {
    setPageUrl(defaultPageUrl);
  }, [defaultPageUrl]);

  const headerRecord = useMemo(() => {
    try {
      return headersFromRows(headers);
    } catch {
      return {};
    }
  }, [headers]);
  const bodyLanguage = /json/i.test(headerRecord["content-type"] ?? "")
    ? "json"
    : "text";

  const preview = useMemo(
    () =>
      state === null
        ? null
        : previewTestRequest(state, {
            pageUrl,
            method,
            url,
            headers,
            body,
          }),
    [state, pageUrl, method, url, headers, body],
  );

  if (!state || !group || preview === null) return null;

  return (
    <div className="flex flex-col gap-3 p-3">
      <h1 className="text-lg font-medium">Test a request</h1>

      <section className="flex flex-col gap-2">
        <Field label="Page URL" layout={layout}>
          <Input
            aria-label="Page URL"
            mono
            value={pageUrl}
            placeholder="https://example.com/"
            onChange={(event) => setPageUrl(event.target.value)}
          />
        </Field>
        <Field label="Request" layout={layout}>
          <div className="flex min-w-0 gap-2">
            <div className="w-24 shrink-0">
              <Select
                aria-label="Request method"
                value={method}
                onValueChange={setMethod}
                options={HTTP_METHODS.map((value) => ({
                  value,
                  label: value,
                }))}
              />
            </div>
            <Input
              aria-label="Request URL"
              mono
              value={url}
              placeholder="/api/users"
              onChange={(event) => setUrl(event.target.value)}
            />
          </div>
        </Field>
      </section>

      <section className="flex flex-col gap-1.5 border-t border-border pt-3">
        <SectionLabel>Headers</SectionLabel>
        <KeyValueEditor
          aria-label="Request headers"
          rows={headers}
          onChange={setHeaders}
        />
      </section>

      <section className="flex flex-col gap-1.5 border-t border-border pt-3">
        <SectionLabel>Body</SectionLabel>
        <CodeEditor
          aria-label="Request body"
          language={bodyLanguage}
          value={body}
          onChange={setBody}
          minHeight="96px"
        />
      </section>

      <section className="flex flex-col gap-2 border-t border-border pt-3">
        <SectionLabel>Result</SectionLabel>
        <PreviewResult preview={preview} />
      </section>
    </div>
  );
}

function PreviewResult({ preview }: { preview: TestPreview }) {
  switch (preview.kind) {
    case "empty":
      return (
        <p className="text-sm text-muted-foreground">
          Enter a request URL to preview the mock that would answer it.
        </p>
      );
    case "invalid":
      return <Notice tone="danger">{preview.message}</Notice>;
    case "disabled":
      return (
        <Notice tone="warning">
          Hammock is off. Turn it on in the toolbar to preview mocks.
        </Notice>
      );
    case "no-match":
      return (
        <div className="flex flex-col gap-2">
          <Notice tone="warning">No endpoint matches.</Notice>
          {preview.candidates.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <SectionLabel>Nearest candidates</SectionLabel>
              <ul className="flex flex-col gap-1.5">
                {preview.candidates.map((candidate) => (
                  <li
                    key={`${candidate.groupName}:${candidate.method}:${candidate.pattern}`}
                    className="flex min-w-0 flex-col gap-0.5"
                  >
                    <div className="flex min-w-0 items-baseline gap-2">
                      <MethodLabel method={candidate.method} />
                      <span className="min-w-0 break-all font-mono text-sm">
                        {candidate.pattern}
                      </span>
                    </div>
                    <span className="pl-14 text-xs text-muted-foreground">
                      {candidate.endpointName || "Unnamed endpoint"} ·{" "}
                      {candidate.groupName}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              No endpoint with this method exists in the groups that apply to
              this page.
            </p>
          )}
        </div>
      );
    case "matched":
      return (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <div className="flex min-w-0 items-baseline gap-2">
              <MethodLabel method={preview.method} />
              <span className="min-w-0 break-all font-mono text-sm">
                {preview.pattern}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {preview.endpointName || "Unnamed endpoint"} · {preview.groupName}
            </p>
            <p className="text-sm">
              Variant <span className="font-medium">{preview.variantName}</span>
            </p>
            <p className="text-sm text-muted-foreground">
              Reason <span className="font-mono text-xs">{preview.reason}</span>
            </p>
          </div>

          {preview.trace.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <SectionLabel>Condition trace</SectionLabel>
              {preview.trace.map((entry) => (
                <div key={entry.variantId} className="flex flex-col gap-0.5">
                  <span className="text-xs font-medium">
                    {entry.variantName}
                  </span>
                  <ul className="flex flex-col gap-0.5">
                    {entry.lines.map((line, index) => (
                      <li
                        key={`${entry.variantId}:${index}`}
                        className={
                          line.startsWith("fail:")
                            ? "break-words font-mono text-xs text-danger"
                            : "break-words font-mono text-xs text-muted-foreground"
                        }
                      >
                        {line}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5 border-t border-border pt-2">
            <SectionLabel>Response</SectionLabel>
            <ResponsePreview response={preview.response} />
          </div>
        </div>
      );
  }
}

function ResponsePreview({ response }: { response: PreviewResponse }) {
  if (response.kind === "passthrough") {
    return (
      <Notice tone="info">
        Passthrough: the real network answers this request.
      </Notice>
    );
  }
  if (response.kind === "failure") {
    const detail =
      response.failure === "network-error"
        ? "the request rejects with a network error."
        : response.failure === "timeout"
          ? "the request never settles."
          : "the request rejects with an abort.";
    return <Notice tone="danger">Failure: {detail}</Notice>;
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline gap-2">
        <StatusCode code={response.status} />
        <span className="text-sm text-muted-foreground">
          {response.statusText}
        </span>
      </div>
      {response.headers.length > 0 ? (
        <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-2 gap-y-0.5 font-mono text-xs">
          {response.headers.map(([key, value]) => (
            <div key={key} className="col-span-2 flex min-w-0 gap-2">
              <dt className="shrink-0 text-muted-foreground">{key}:</dt>
              <dd className="min-w-0 break-all">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {response.stream ? (
        <p className="text-sm text-muted-foreground">
          NDJSON stream: {response.stream}
        </p>
      ) : null}
      <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap break-all rounded-[4px] bg-surface p-2 font-mono text-xs">
        {response.body === "" ? "(empty body)" : response.body}
      </pre>
    </div>
  );
}
