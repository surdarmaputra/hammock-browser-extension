import { Plus } from "lucide-react";
import { useState, type ReactNode } from "react";

import {
  Button,
  CodeEditor,
  Dialog,
  EmptyState,
  IconButton,
  Input,
  KeyValueEditor,
  Menu,
  MethodLabel,
  Notice,
  SectionLabel,
  SegmentedControl,
  Select,
  StatusCode,
  Switch,
  Tabs,
  Textarea,
  Tooltip,
  cn,
  type KeyValueRow,
  type TabItem,
} from "@/ui/components";

const methods = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

const statuses = [200, 204, 301, 404, 500, "ERR", "TIMEOUT", "ABORT"] as const;

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="border-t border-border pt-3 first:border-t-0 first:pt-0">
      <SectionLabel>{label}</SectionLabel>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function GalleryBody() {
  const [enabled, setEnabled] = useState(true);
  const [name, setName] = useState("Ada Lovelace");
  const [notes, setNotes] = useState("Sent with every request.");
  const [selectValue, setSelectValue] = useState("json");
  const [segment, setSegment] = useState("and");
  const [tabs, setTabs] = useState<TabItem[]>([
    { value: "default", label: "Default" },
    { value: "empty", label: "Empty" },
    { value: "error", label: "Error" },
  ]);
  const [activeTab, setActiveTab] = useState("default");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [rows, setRows] = useState<KeyValueRow[]>([
    {
      id: "authorization",
      key: "Authorization",
      value: "Bearer 4f9c2a",
      enabled: true,
    },
    { id: "debug", key: "X-Debug", value: "true", enabled: false },
  ]);
  const [jsonValue, setJsonValue] = useState(
    '{\n  "id": 12,\n  "name": "Ada"\n}',
  );
  const [htmlValue, setHtmlValue] = useState('<p data-name="ada">Hello</p>');

  let jsonError: string | undefined;
  try {
    JSON.parse(jsonValue);
  } catch (error) {
    jsonError = error instanceof Error ? error.message : "Invalid JSON.";
  }

  return (
    <div className="flex flex-col gap-3">
      <Section label="Buttons">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary">Add endpoint</Button>
          <Button variant="secondary">Import</Button>
          <Button variant="ghost">Cancel</Button>
          <Button danger>Delete</Button>
          <Button variant="secondary" disabled>
            Disabled
          </Button>
          <IconButton label="Add condition">
            <Plus />
          </IconButton>
        </div>
      </Section>

      <Section label="Switch">
        <label className="flex items-center gap-2 text-base">
          <Switch
            checked={enabled}
            onCheckedChange={setEnabled}
            aria-label="Mocking enabled"
          />
          Mocking enabled
        </label>
      </Section>

      <Section label="Inputs">
        <div className="flex flex-col gap-2">
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            aria-label="Display name"
          />
          <Input
            mono
            value="/api/users/:id"
            readOnly
            aria-label="URL pattern"
          />
          <Textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            aria-label="Notes"
          />
          <Select
            value={selectValue}
            onValueChange={setSelectValue}
            aria-label="Response kind"
            options={[
              { value: "json", label: "JSON" },
              { value: "text", label: "Plain text" },
              { value: "html", label: "HTML" },
              { value: "xml", label: "XML", disabled: true },
            ]}
          />
        </div>
      </Section>

      <Section label="Segmented control">
        <SegmentedControl
          value={segment}
          onValueChange={setSegment}
          aria-label="Selection mode"
          options={[
            { value: "and", label: "AND" },
            { value: "or", label: "OR" },
          ]}
        />
      </Section>

      <Section label="Tabs">
        <Tabs
          value={activeTab}
          onValueChange={setActiveTab}
          items={tabs}
          aria-label="Variants"
          addLabel="Add variant"
          onAdd={() =>
            setTabs((current) => [
              ...current,
              {
                value: `variant-${current.length}`,
                label: `Variant ${current.length}`,
              },
            ])
          }
        />
      </Section>

      <Section label="Menu and dialog">
        <div className="flex flex-wrap items-center gap-2">
          <Menu
            trigger={<Button variant="secondary">More</Button>}
            items={[
              { label: "Duplicate variant" },
              { label: "Copy URL" },
              { label: "Delete endpoint", destructive: true },
            ]}
          />
          <Button variant="secondary" onClick={() => setDialogOpen(true)}>
            Open dialog
          </Button>
          <Tooltip content="Copy URL">
            <Button variant="ghost">Hover for tooltip</Button>
          </Tooltip>
          <Dialog
            open={dialogOpen}
            onOpenChange={setDialogOpen}
            title="Delete endpoint?"
            description="This removes the endpoint and its variants from the active group."
            footer={
              <>
                <Button
                  variant="secondary"
                  onClick={() => setDialogOpen(false)}
                >
                  Cancel
                </Button>
                <Button danger onClick={() => setDialogOpen(false)}>
                  Delete
                </Button>
              </>
            }
          />
        </div>
      </Section>

      <Section label="Data labels">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {methods.map((method) => (
            <MethodLabel key={method} method={method} />
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          {statuses.map((status) => (
            <StatusCode key={status} code={status} />
          ))}
        </div>
      </Section>

      <Section label="Notices">
        <div className="flex flex-col gap-1.5">
          <Notice tone="info">
            Matches the first endpoint by specificity.
          </Notice>
          <Notice tone="warning">
            Regex is invalid: unterminated group. This endpoint is skipped until
            fixed.
          </Notice>
          <Notice tone="danger">
            Storage quota reached. Remove unused groups to keep recording hits.
          </Notice>
        </div>
      </Section>

      <Section label="Empty state">
        <EmptyState
          text="No endpoints in this group."
          actions={
            <>
              <Button variant="secondary">Add endpoint</Button>
              <Button variant="ghost">Import</Button>
            </>
          }
        />
      </Section>

      <Section label="Key-value editor">
        <KeyValueEditor
          rows={rows}
          onChange={setRows}
          keyPlaceholder="Header"
          valuePlaceholder="Value"
          aria-label="Headers"
        />
      </Section>

      <Section label="Code editor">
        <div className="flex flex-col gap-2">
          <CodeEditor
            value={jsonValue}
            onChange={setJsonValue}
            language="json"
            error={jsonError}
            aria-label="Response body"
          />
          <CodeEditor
            value={htmlValue}
            onChange={setHtmlValue}
            language="html"
            aria-label="HTML body"
          />
        </div>
      </Section>
    </div>
  );
}

function ThemePreview({ theme }: { theme: "light" | "dark" }) {
  return (
    <section
      className={cn(
        theme === "light" ? "theme-light" : "theme-dark",
        "min-w-0 bg-background p-4 text-foreground",
      )}
    >
      <h2 className="mb-3 text-lg font-medium">
        {theme === "light" ? "Light" : "Dark"}
      </h2>
      <GalleryBody />
    </section>
  );
}

export function DevComponents() {
  return (
    <main>
      <div className="flex h-10 items-center border-b border-border px-4">
        <h1 className="text-lg font-medium">Hammock components</h1>
        <span className="ml-3 text-xs text-muted-foreground">
          Dev only · #/dev/components
        </span>
      </div>
      <div className="grid grid-cols-1 divide-y divide-border lg:grid-cols-2 lg:divide-x lg:divide-y-0">
        <ThemePreview theme="light" />
        <ThemePreview theme="dark" />
      </div>
    </main>
  );
}
