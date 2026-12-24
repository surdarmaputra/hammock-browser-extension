import { useEffect, useState } from "react";

import type { Delay } from "@/core/model";
import { Input, SegmentedControl } from "@/ui/components";

function MsInput({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
}) {
  const [text, setText] = useState(String(value));

  useEffect(() => {
    setText(String(value));
  }, [value]);

  const commit = () => {
    const parsed = Number.parseInt(text, 10);
    const next = Number.isFinite(parsed) ? Math.max(0, parsed) : value;
    setText(String(next));
    if (next !== value) onCommit(next);
  };

  return (
    <Input
      aria-label={label}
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

export interface DelayEditorProps {
  value: Delay;
  /** Accessible name; tells two editors on one screen apart. */
  label?: string;
  onChange: (delay: Delay) => void;
}

/** A delay: none, fixed or a range, in milliseconds. */
export function DelayEditor({
  value,
  label = "Delay",
  onChange,
}: DelayEditorProps) {
  const changeMode = (mode: string) => {
    if (mode === value.mode) return;
    if (mode === "none") {
      onChange({ mode: "none" });
    } else if (mode === "fixed") {
      onChange({ mode: "fixed", ms: value.mode === "range" ? value.minMs : 0 });
    } else if (mode === "range") {
      const ms = value.mode === "fixed" ? value.ms : 0;
      onChange({ mode: "range", minMs: ms, maxMs: ms });
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <SegmentedControl
        aria-label={label}
        className="self-start"
        value={value.mode}
        onValueChange={changeMode}
        options={[
          { value: "none", label: "None" },
          { value: "fixed", label: "Fixed" },
          { value: "range", label: "Range" },
        ]}
      />
      {value.mode === "fixed" ? (
        <div className="w-20">
          <MsInput
            label={`${label} in milliseconds`}
            value={value.ms}
            onCommit={(ms) => onChange({ mode: "fixed", ms })}
          />
        </div>
      ) : null}
      {value.mode === "range" ? (
        <div className="flex items-center gap-2">
          <div className="w-20">
            <MsInput
              label={`Minimum ${label.toLowerCase()} in milliseconds`}
              value={value.minMs}
              onCommit={(minMs) => onChange({ ...value, minMs })}
            />
          </div>
          <span aria-hidden className="text-muted-foreground">
            to
          </span>
          <div className="w-20">
            <MsInput
              label={`Maximum ${label.toLowerCase()} in milliseconds`}
              value={value.maxMs}
              onCommit={(maxMs) => onChange({ ...value, maxMs })}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
