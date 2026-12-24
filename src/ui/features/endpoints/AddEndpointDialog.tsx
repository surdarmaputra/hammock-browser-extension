import { useEffect, useState } from "react";
import { useLocation } from "wouter";

import { HTTP_METHODS, EndpointMethodSchema } from "@/core/model";
import { describeStream, ndjsonBodyFrom } from "@/core/ndjson";
import {
  Button,
  CodeEditor,
  Dialog,
  Input,
  Notice,
  Select,
} from "@/ui/components";
import { Field } from "@/ui/features/groups/Field";
import { addEndpoint } from "./endpoint-mutations";
import { endpointRoute } from "./routes";

export interface AddEndpointDialogProps {
  groupId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const DEFAULT_STATUS = 200;
const DEFAULT_BODY = "{}";

function clampStatus(text: string, fallback: number): number {
  const parsed = Number.parseInt(text, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(599, Math.max(100, parsed));
}

function bodyError(content: string): string | undefined {
  try {
    JSON.parse(content);
    return undefined;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return `Invalid JSON: ${detail}. The body is saved as-is.`;
  }
}

export function AddEndpointDialog({
  groupId,
  open,
  onOpenChange,
}: AddEndpointDialogProps) {
  const [, navigate] = useLocation();
  const [method, setMethod] = useState("GET");
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState(String(DEFAULT_STATUS));
  const [body, setBody] = useState(DEFAULT_BODY);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMethod("GET");
    setUrl("");
    setStatus(String(DEFAULT_STATUS));
    setBody(DEFAULT_BODY);
    setNotice(null);
  }, [open]);

  const stream = ndjsonBodyFrom(body);

  const commitStatus = () => {
    setStatus(String(clampStatus(status, DEFAULT_STATUS)));
  };

  const submit = async () => {
    const pattern = url.trim();
    if (!pattern) {
      setNotice("Enter a URL or path pattern.");
      return;
    }
    const parsed = EndpointMethodSchema.safeParse(method);
    if (!parsed.success) return;
    const id = await addEndpoint(groupId, {
      method: parsed.data,
      url: pattern,
      response: {
        status: clampStatus(status, DEFAULT_STATUS),
        body,
      },
    });
    if (!id) return;
    onOpenChange(false);
    navigate(endpointRoute(id));
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="New endpoint"
      description="Paste the request URL and its response. Delay, match rules and more variants are optional; set them on the next screen."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void submit()}>
            Add endpoint
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="URL" layout="sidepanel">
          <Input
            mono
            autoFocus
            aria-label="URL"
            placeholder="{{baseUrl}}/api/v1/locations?level=PROVINCE"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void submit();
              }
            }}
          />
          <p className="text-xs text-muted-foreground">
            Paste the full URL. Query params must match exactly; end with{" "}
            <code className="font-mono">*</code> to allow others, e.g.{" "}
            <code className="font-mono">?level=PROVINCE&amp;*</code>.
          </p>
        </Field>
        <Field label="Method" layout="sidepanel">
          <Select
            aria-label="Method"
            value={method}
            onValueChange={setMethod}
            options={[
              ...HTTP_METHODS.map((name) => ({ value: name, label: name })),
              { value: "ANY", label: "ANY" },
            ]}
          />
        </Field>
        <Field label="Status" layout="sidepanel">
          <Input
            aria-label="Status"
            inputMode="numeric"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            onBlur={commitStatus}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
          />
        </Field>
        <Field label="Body" layout="sidepanel">
          <CodeEditor
            aria-label="Response body"
            language="json"
            minHeight="120px"
            value={body}
            error={stream ? undefined : bodyError(body)}
            onChange={setBody}
          />
          <p className="text-xs text-muted-foreground">
            {stream
              ? `NDJSON stream: ${describeStream(stream)}`
              : "Paste NDJSON (one JSON value per line) to mock a stream."}
          </p>
        </Field>
        {notice ? <Notice tone="danger">{notice}</Notice> : null}
      </div>
    </Dialog>
  );
}
