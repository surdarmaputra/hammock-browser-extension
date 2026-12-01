import { X } from "lucide-react";
import { useState } from "react";

import { IconButton } from "./button";
import { cn } from "./cn";
import { Input, type InputProps } from "./input";

export interface KeyValueRow {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
}

export interface KeyValueEditorProps {
  /** Controlled rows; append, remove or update them in `onChange`. */
  rows: KeyValueRow[];
  onChange: (rows: KeyValueRow[]) => void;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  disabled?: boolean;
  className?: string;
  /**
   * Optional per-row annotation, for example "overridden by environment".
   * Rows with a note are shown muted.
   */
  rowNote?: (row: KeyValueRow) => string | null;
  "aria-label"?: string;
}

const SECRET_KEY = /token|secret|password|authorization/i;

type Field = "key" | "value";

function ValueInput({
  secret,
  onFocus,
  onBlur,
  ...props
}: InputProps & { secret: boolean }) {
  const [focused, setFocused] = useState(false);

  return (
    <Input
      {...props}
      mono
      type={secret && !focused ? "password" : "text"}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
    />
  );
}

export function KeyValueEditor({
  rows,
  onChange,
  keyPlaceholder = "Key",
  valuePlaceholder = "Value",
  disabled = false,
  className,
  rowNote,
  "aria-label": ariaLabel,
}: KeyValueEditorProps) {
  const [focusTarget, setFocusTarget] = useState<{
    id: string;
    field: Field;
  } | null>(null);

  const updateRow = (id: string, patch: Partial<Omit<KeyValueRow, "id">>) => {
    onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const removeRow = (id: string) => {
    onChange(rows.filter((row) => row.id !== id));
  };

  /** Typing in the trailing empty row appends a real row from those characters. */
  const addFromTrailing = (field: Field, text: string) => {
    const row: KeyValueRow = {
      id: crypto.randomUUID(),
      key: field === "key" ? text : "",
      value: field === "value" ? text : "",
      enabled: true,
    };
    setFocusTarget({ id: row.id, field });
    onChange([...rows, row]);
  };

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn("flex flex-col gap-1", className)}
    >
      {rows.map((row) => {
        const note = rowNote?.(row) ?? null;
        return (
          <div key={row.id} className="flex flex-col gap-0.5">
            <div
              className={cn(
                "grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2",
                note && "opacity-60",
              )}
            >
              <input
                type="checkbox"
                checked={row.enabled}
                disabled={disabled}
                aria-label={`Enable ${row.key || "row"}`}
                onChange={(event) =>
                  updateRow(row.id, { enabled: event.target.checked })
                }
                className="size-3.5 shrink-0 accent-accent"
              />
              <Input
                mono
                value={row.key}
                placeholder={keyPlaceholder}
                disabled={disabled}
                autoFocus={
                  focusTarget?.id === row.id && focusTarget.field === "key"
                }
                onChange={(event) =>
                  updateRow(row.id, { key: event.target.value })
                }
              />
              <ValueInput
                secret={SECRET_KEY.test(row.key)}
                value={row.value}
                placeholder={valuePlaceholder}
                disabled={disabled}
                autoFocus={
                  focusTarget?.id === row.id && focusTarget.field === "value"
                }
                onChange={(event) =>
                  updateRow(row.id, { value: event.target.value })
                }
              />
              <IconButton
                label="Remove row"
                disabled={disabled}
                onClick={() => removeRow(row.id)}
              >
                <X />
              </IconButton>
            </div>
            {note ? (
              <span className="pl-[22px] text-xs text-subtle-foreground">
                {note}
              </span>
            ) : null}
          </div>
        );
      })}

      <div className="grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2">
        <span aria-hidden className="size-3.5 shrink-0" />
        <Input
          mono
          value=""
          placeholder={keyPlaceholder}
          disabled={disabled}
          aria-label={keyPlaceholder}
          onChange={(event) => addFromTrailing("key", event.target.value)}
        />
        <Input
          mono
          value=""
          placeholder={valuePlaceholder}
          disabled={disabled}
          aria-label={valuePlaceholder}
          onChange={(event) => addFromTrailing("value", event.target.value)}
        />
        <span aria-hidden className="size-7 shrink-0" />
      </div>
    </div>
  );
}
