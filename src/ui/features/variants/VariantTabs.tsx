import { MoreHorizontal } from "lucide-react";
import { useEffect, useState } from "react";

import type { Endpoint } from "@/core/model";
import {
  Button,
  Dialog,
  IconButton,
  Input,
  Menu,
  Notice,
  SegmentedControl,
  SectionLabel,
  Tabs,
  type MenuItem,
} from "@/ui/components";
import {
  addVariant,
  deleteVariant,
  duplicateVariant,
  renameVariant,
  setActiveVariant,
} from "@/ui/features/endpoints/endpoint-mutations";
import { hasConditionLeaf } from "@/ui/features/conditions/conditions-model";

function VariantNameDialog({
  open,
  onOpenChange,
  title,
  description,
  initialName,
  submitLabel,
  fallbackName,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  initialName: string;
  submitLabel: string;
  /** Used when the name is left blank; without it the name is required. */
  fallbackName?: string;
  onSubmit: (name: string) => Promise<boolean>;
}) {
  const [name, setName] = useState(initialName);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(initialName);
    setNotice(null);
  }, [initialName, open]);

  const submit = async () => {
    const next = name.trim() || fallbackName?.trim() || "";
    if (!next) {
      setNotice("Enter a variant name.");
      return;
    }
    if (await onSubmit(next)) onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void submit()}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2">
        <SectionLabel>Name</SectionLabel>
        <Input
          autoFocus
          aria-label="Variant name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void submit();
            }
          }}
        />
        {notice ? <Notice tone="danger">{notice}</Notice> : null}
      </div>
    </Dialog>
  );
}

export interface VariantTabsProps {
  groupId: string;
  endpoint: Endpoint;
  selectedVariantId: string;
  onSelectVariant: (variantId: string) => void;
}

/** Variant tabs with add, rename, duplicate, set active and delete. */
export function VariantTabs({
  groupId,
  endpoint,
  selectedVariantId,
  onSelectVariant,
}: VariantTabsProps) {
  const [addOpen, setAddOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const selected =
    endpoint.variants.find((variant) => variant.id === selectedVariantId) ??
    endpoint.variants[0]!;
  const active = selected.id === endpoint.activeVariantId;
  const onlyVariant = endpoint.variants.length === 1;
  const nextVariantName = `Variant ${endpoint.variants.length + 1}`;

  const items: MenuItem[] = [
    { label: "Rename variant", onSelect: () => setRenameOpen(true) },
    {
      label: "Duplicate variant",
      onSelect: () => {
        void duplicateVariant(groupId, endpoint.id, selected.id).then((id) => {
          if (id) onSelectVariant(id);
        });
      },
    },
    {
      label: "Set active",
      disabled: active,
      onSelect: () => {
        void setActiveVariant(groupId, endpoint.id, selected.id);
      },
    },
    {
      label: "Delete variant",
      destructive: true,
      disabled: onlyVariant,
      onSelect: () => setDeleteOpen(true),
    },
  ];

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 items-start gap-1">
        <Tabs
          aria-label="Variants"
          className="min-w-0 flex-1"
          value={selected.id}
          onValueChange={onSelectVariant}
          items={endpoint.variants.map((variant) => ({
            value: variant.id,
            label: (
              <span className="flex items-center gap-1.5">
                <span className="max-w-40 truncate">{variant.name}</span>
                {hasConditionLeaf(variant.conditions) ? (
                  <span
                    className="font-mono text-xs text-subtle-foreground"
                    title="Matches on conditions"
                  >
                    if
                  </span>
                ) : null}
                {variant.id === endpoint.activeVariantId ? (
                  <span
                    role="img"
                    aria-label="Active variant"
                    className="size-1.5 shrink-0 rounded-full bg-accent"
                  />
                ) : null}
              </span>
            ),
          }))}
          onAdd={() => setAddOpen(true)}
          addLabel="Add variant"
        />
        <div className="pt-0.5">
          <Menu
            aria-label="Variant actions"
            align="end"
            trigger={
              <IconButton label="Variant actions">
                <MoreHorizontal />
              </IconButton>
            }
            items={items}
          />
        </div>
      </div>

      <VariantNameDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        title="New variant"
        description="A variant is one response this endpoint can return."
        initialName={nextVariantName}
        fallbackName={nextVariantName}
        submitLabel="Add"
        onSubmit={async (name) => {
          const id = await addVariant(groupId, endpoint.id, name);
          if (!id) return false;
          onSelectVariant(id);
          return true;
        }}
      />

      <VariantNameDialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        title="Rename variant"
        initialName={selected.name}
        submitLabel="Save"
        onSubmit={(name) =>
          renameVariant(groupId, endpoint.id, selected.id, name)
        }
      />

      <Dialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete variant?"
        description={
          onlyVariant
            ? "An endpoint keeps at least one variant."
            : `"${selected.name}" is removed from this endpoint.`
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              danger
              disabled={onlyVariant}
              onClick={() => {
                void deleteVariant(groupId, endpoint.id, selected.id).then(() =>
                  setDeleteOpen(false),
                );
              }}
            >
              Delete
            </Button>
          </>
        }
      />
    </div>
  );
}

export interface SelectionModeProps {
  value: Endpoint["selection"];
  onChange: (selection: Endpoint["selection"]) => void;
}

/** How the runtime picks a variant: the active one, round robin or random. */
export function SelectionMode({ value, onChange }: SelectionModeProps) {
  const hint =
    value === "active"
      ? "Always the active variant (●). Change it from the variant menu → Set active."
      : value === "sequence"
        ? "1st request gets the first variant, 2nd the next, then it loops. Resets when the page reloads."
        : "A random variant for each request.";

  return (
    <div className="flex flex-col gap-2 border-t border-border pt-3">
      <SectionLabel>Which variant responds</SectionLabel>
      <SegmentedControl
        aria-label="Selection mode"
        className="self-start"
        value={value}
        onValueChange={(next) => {
          if (next === "active" || next === "sequence" || next === "random") {
            onChange(next);
          }
        }}
        options={[
          { value: "active", label: "Active" },
          { value: "sequence", label: "In order" },
          { value: "random", label: "Random" },
        ]}
      />
      <p className="text-sm text-muted-foreground">{hint}</p>
      <p className="text-xs text-muted-foreground">
        Variants with Match when rules are checked first.
      </p>
    </div>
  );
}
