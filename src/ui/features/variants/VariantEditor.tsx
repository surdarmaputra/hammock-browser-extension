import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type {
  Body,
  Delay,
  Endpoint,
  Header,
  Variant,
  VariantResponse,
} from "@/core/model";
import {
  isNdjson,
  ndjsonBodyFrom,
  ndjsonBodyFromContent,
  ndjsonText,
} from "@/core/ndjson";
import type { UiLayout } from "@/ui/app/router";
import {
  Button,
  CodeEditor,
  IconButton,
  Input,
  KeyValueEditor,
  Notice,
  SegmentedControl,
  Select,
  SectionLabel,
  cn,
  type KeyValueRow,
} from "@/ui/components";
import { Field } from "@/ui/features/groups/Field";
import {
  updateVariant,
  updateVariantResponse,
} from "@/ui/features/endpoints/endpoint-mutations";
import { ConditionsEditor } from "@/ui/features/conditions/ConditionsEditor";
import { DelayEditor } from "./DelayEditor";
import { NdjsonPlayback, NdjsonTextEditor } from "./NdjsonEditor";
import { standardStatusText } from "./status-text";

type MockResponse = Extract<VariantResponse, { kind: "mock" }>;
type FailureResponse = Extract<VariantResponse, { kind: "failure" }>;
type FailureKind = FailureResponse["failure"];

const MAX_BINARY_BYTES = 5 * 1024 * 1024;

function withDelay(response: VariantResponse, delay: Delay): VariantResponse {
  switch (response.kind) {
    case "mock":
      return { ...response, delay };
    case "passthrough":
      return { ...response, delay };
    case "failure":
      return { ...response, delay };
  }
}

function isFailureKind(value: string): value is FailureKind {
  return value === "network-error" || value === "timeout" || value === "abort";
}

function isTextBody(
  body: Body,
): body is Extract<Body, { type: "json" | "text" | "html" | "xml" }> {
  return (
    body.type !== "binary" && body.type !== "empty" && body.type !== "ndjson"
  );
}

function jsonBodyError(body: Body): string | undefined {
  if (body.type !== "json") return undefined;
  try {
    JSON.parse(body.content);
    return undefined;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return `Invalid JSON: ${detail}. The body is saved as-is.`;
  }
}

function readBase64(file: File): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const reader = new FileReader();
  reader.onload = () => {
    const result = typeof reader.result === "string" ? reader.result : "";
    resolve(result.slice(result.indexOf(",") + 1));
  };
  reader.onerror = () =>
    reject(reader.error ?? new Error("Could not read the file."));
  reader.readAsDataURL(file);
  return promise;
}

function StatusInput({
  value,
  onCommit,
}: {
  value: number;
  onCommit: (status: number) => void;
}) {
  const [text, setText] = useState(String(value));

  useEffect(() => {
    setText(String(value));
  }, [value]);

  const commit = () => {
    const parsed = Number.parseInt(text, 10);
    const next = Number.isFinite(parsed)
      ? Math.min(599, Math.max(100, parsed))
      : value;
    setText(String(next));
    if (next !== value) onCommit(next);
  };

  return (
    <Input
      aria-label="Status"
      inputMode="numeric"
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}

function StatusTextInput({
  value,
  status,
  onCommit,
}: {
  value: string;
  status: number;
  onCommit: (statusText: string) => void;
}) {
  const [text, setText] = useState(value);

  useEffect(() => {
    setText(value);
  }, [value]);

  const commit = () => {
    const next = text.trim();
    setText(next);
    if (next !== value) onCommit(next);
  };

  return (
    <Input
      aria-label="Status text"
      className="min-w-0 flex-1"
      placeholder={standardStatusText(status)}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}

function BinaryField({
  body,
  onChange,
}: {
  body: Extract<Body, { type: "binary" }>;
  onChange: (body: Body) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  const pick = async (file: File) => {
    if (file.size > MAX_BINARY_BYTES) {
      setError("File is larger than 5 MB.");
      return;
    }
    try {
      const base64 = await readBase64(file);
      setError(null);
      onChange({
        ...body,
        base64,
        mimeType: file.type || "application/octet-stream",
        fileName: file.name,
      });
    } catch {
      setError("Could not read the file.");
    }
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <Button variant="secondary" onClick={() => inputRef.current?.click()}>
          Choose file
        </Button>
        <span
          className={cn(
            "min-w-0 flex-1 truncate font-mono text-sm",
            body.fileName ? "text-foreground" : "text-subtle-foreground",
          )}
        >
          {body.fileName || "No file"}
        </span>
        {body.fileName ? (
          <IconButton
            label="Remove file"
            onClick={() =>
              onChange({
                ...body,
                base64: "",
                mimeType: "application/octet-stream",
                fileName: "",
              })
            }
          >
            <X />
          </IconButton>
        ) : null}
      </div>
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        aria-label="Binary file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void pick(file);
        }}
      />
      <p className="text-xs text-muted-foreground">Up to 5 MB.</p>
      {error ? <Notice tone="danger">{error}</Notice> : null}
    </div>
  );
}

function MockEditor({
  response,
  onChange,
  layout,
}: {
  response: MockResponse;
  onChange: (response: MockResponse) => void;
  layout: UiLayout;
}) {
  const rows: KeyValueRow[] = response.headers.map((header) => ({
    ...header,
  }));

  const changeType = (value: string) => {
    const types: Body["type"][] = [
      "json",
      "ndjson",
      "text",
      "html",
      "xml",
      "binary",
      "empty",
    ];
    const type = types.find((candidate) => candidate === value);
    if (!type || type === response.body.type) return;
    const content = isTextBody(response.body)
      ? response.body.content
      : response.body.type === "ndjson"
        ? ndjsonText(response.body)
        : "";
    if (type === "ndjson") {
      onChange({ ...response, body: ndjsonBodyFromContent(content) });
    } else if (type === "binary") {
      onChange({
        ...response,
        body: {
          type: "binary",
          base64: "",
          mimeType: "application/octet-stream",
          fileName: "",
        },
      });
    } else if (type === "empty") {
      onChange({ ...response, body: { type: "empty" } });
    } else {
      onChange({ ...response, body: { type, content } });
    }
  };

  const body = response.body;
  const looksLikeNdjson = isTextBody(body) && isNdjson(body.content);

  return (
    <>
      <Field label="Status" layout={layout}>
        <div className="flex min-w-0 gap-2">
          <div className="w-16 shrink-0">
            <StatusInput
              value={response.status}
              onCommit={(status) => onChange({ ...response, status })}
            />
          </div>
          <StatusTextInput
            value={response.statusText}
            status={response.status}
            onCommit={(statusText) => onChange({ ...response, statusText })}
          />
        </div>
      </Field>

      <Field label="Headers" layout={layout}>
        <KeyValueEditor
          rows={rows}
          aria-label="Response headers"
          keyPlaceholder="Header"
          valuePlaceholder="Value"
          onChange={(next) =>
            onChange({
              ...response,
              headers: next.map((row): Header => ({
                id: row.id,
                key: row.key,
                value: row.value,
                enabled: row.enabled,
              })),
            })
          }
        />
      </Field>

      <Field label="Body" layout={layout}>
        <div className="flex flex-col gap-2">
          <Select
            aria-label="Body type"
            value={body.type}
            onValueChange={changeType}
            options={[
              { value: "json", label: "JSON" },
              { value: "ndjson", label: "NDJSON stream" },
              { value: "text", label: "Text" },
              { value: "html", label: "HTML" },
              { value: "xml", label: "XML" },
              { value: "binary", label: "Binary" },
              { value: "empty", label: "Empty" },
            ]}
          />
          {body.type === "binary" ? (
            <BinaryField
              body={body}
              onChange={(next) => onChange({ ...response, body: next })}
            />
          ) : body.type === "ndjson" ? (
            <NdjsonTextEditor
              body={body}
              onChange={(next) => onChange({ ...response, body: next })}
            />
          ) : body.type === "empty" ? (
            <p className="text-sm text-muted-foreground">No body is sent.</p>
          ) : (
            <>
              <CodeEditor
                aria-label="Response body"
                language={body.type}
                minHeight="140px"
                value={body.content}
                error={looksLikeNdjson ? undefined : jsonBodyError(body)}
                onChange={(content) =>
                  onChange({ ...response, body: { type: body.type, content } })
                }
              />
              {looksLikeNdjson ? (
                <div className="flex items-center justify-between gap-2">
                  <Notice tone="info">
                    This is NDJSON: one JSON value per line.
                  </Notice>
                  <Button
                    onClick={() => {
                      const next = ndjsonBodyFrom(body.content);
                      if (next) onChange({ ...response, body: next });
                    }}
                  >
                    Stream it
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </div>
      </Field>

      {body.type === "ndjson" ? (
        <NdjsonPlayback
          body={body}
          layout={layout}
          onChange={(next) => onChange({ ...response, body: next })}
        />
      ) : null}
    </>
  );
}

function FailureEditor({
  response,
  onChange,
  layout,
}: {
  response: FailureResponse;
  onChange: (response: FailureResponse) => void;
  layout: UiLayout;
}) {
  return (
    <Field label="Failure" layout={layout}>
      <Select
        aria-label="Failure kind"
        value={response.failure}
        onValueChange={(value) => {
          if (!isFailureKind(value)) return;
          onChange({ ...response, failure: value });
        }}
        options={[
          { value: "network-error", label: "Network error" },
          { value: "timeout", label: "Timeout" },
          { value: "abort", label: "Abort" },
        ]}
      />
    </Field>
  );
}

export interface VariantEditorProps {
  groupId: string;
  endpointId: string;
  method: Endpoint["method"];
  variant: Variant;
  layout: UiLayout;
}

/** Response kind and its fields for the selected variant (SPEC §3, §7). */
export function VariantEditor({
  groupId,
  endpointId,
  method,
  variant,
  layout,
}: VariantEditorProps) {
  const response = variant.response;
  const save = (next: VariantResponse) => {
    void updateVariantResponse(groupId, endpointId, variant.id, next);
  };

  const changeKind = (kind: string) => {
    if (kind === response.kind) return;
    if (kind === "mock") {
      save({
        kind: "mock",
        status: 200,
        statusText: "",
        headers: [],
        body: { type: "json", content: "{}" },
        delay: response.delay,
      });
    } else if (kind === "passthrough") {
      save({ kind: "passthrough", delay: response.delay });
    } else if (kind === "failure") {
      save({
        kind: "failure",
        failure: "network-error",
        delay: response.delay,
      });
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 border-t border-border pt-3">
        <Field label="Delay" layout={layout}>
          <DelayEditor
            value={response.delay}
            onChange={(delay) => save(withDelay(response, delay))}
          />
        </Field>
      </div>

      <ConditionsEditor
        method={method}
        conditions={variant.conditions}
        onChange={(conditions) => {
          void updateVariant(groupId, endpointId, variant.id, (draft) => {
            draft.conditions = conditions;
          });
        }}
      />

      <div className="flex flex-col gap-3 border-t border-border pt-3">
        <SectionLabel>Response</SectionLabel>
        <SegmentedControl
          aria-label="Response kind"
          className="self-start"
          value={response.kind}
          onValueChange={changeKind}
          options={[
            { value: "mock", label: "Mock" },
            { value: "passthrough", label: "Passthrough" },
            { value: "failure", label: "Failure" },
          ]}
        />

        {response.kind === "mock" ? (
          <MockEditor response={response} onChange={save} layout={layout} />
        ) : null}
        {response.kind === "failure" ? (
          <FailureEditor response={response} onChange={save} layout={layout} />
        ) : null}
        {response.kind === "passthrough" ? (
          <p className="text-sm text-muted-foreground">
            The real request goes through unchanged.
          </p>
        ) : null}
      </div>
    </div>
  );
}
