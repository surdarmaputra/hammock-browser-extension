import { useEffect, useState } from "react";
import { useLocation } from "wouter";

import { HTTP_METHODS, EndpointMethodSchema } from "@/core/model";
import {
  Button,
  Dialog,
  Input,
  Notice,
  SegmentedControl,
  Select,
  SectionLabel,
} from "@/ui/components";
import { Field } from "@/ui/features/groups/Field";
import { addEndpoint } from "./endpoint-mutations";
import { endpointRoute } from "./routes";

export interface AddEndpointDialogProps {
  groupId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AddEndpointDialog({
  groupId,
  open,
  onOpenChange,
}: AddEndpointDialogProps) {
  const [, navigate] = useLocation();
  const [method, setMethod] = useState("GET");
  const [url, setUrl] = useState("");
  const [urlMatch, setUrlMatch] = useState<"path" | "regex">("path");
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMethod("GET");
    setUrl("");
    setUrlMatch("path");
    setNotice(null);
  }, [open]);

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
      urlMatch,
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
      description="The endpoint matches requests once the URL pattern fits the page."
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
        <Field label="URL" layout="sidepanel">
          <Input
            mono
            autoFocus
            aria-label="URL"
            placeholder="{{baseUrl}}/api/users"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void submit();
              }
            }}
          />
        </Field>
        <div className="flex flex-col gap-1">
          <SectionLabel>Match</SectionLabel>
          <SegmentedControl
            aria-label="URL match"
            className="self-start"
            value={urlMatch}
            onValueChange={(next) => {
              if (next === "path" || next === "regex") setUrlMatch(next);
            }}
            options={[
              { value: "path", label: "Path" },
              { value: "regex", label: "Regex" },
            ]}
          />
        </div>
        {notice ? <Notice tone="danger">{notice}</Notice> : null}
      </div>
    </Dialog>
  );
}
