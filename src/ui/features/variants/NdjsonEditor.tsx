import { ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
  describeStream,
  firstInvalidLine,
  ndjsonText,
  replaceLines,
  splitLines,
  type NdjsonBody,
  type NdjsonLine,
} from "@/core/ndjson";
import type { UiLayout } from "@/ui/app/router";
import {
  Button,
  CodeEditor,
  Input,
  SectionLabel,
  SegmentedControl,
} from "@/ui/components";
import { Field } from "@/ui/features/groups/Field";
import { DelayEditor } from "./DelayEditor";

/** Delay of one line; empty means "same as the others". */
function LineDelayInput({
  number,
  value,
  onCommit,
}: {
  number: number;
  value: number | null;
  onCommit: (value: number | null) => void;
}) {
  const shown = value === null ? "" : String(value);
  const [text, setText] = useState(shown);

  useEffect(() => {
    setText(shown);
  }, [shown]);

  const commit = () => {
    const parsed = Number.parseInt(text, 10);
    const next =
      text.trim() === ""
        ? null
        : Number.isFinite(parsed)
          ? Math.max(0, parsed)
          : value;
    setText(next === null ? "" : String(next));
    if (next !== value) onCommit(next);
  };

  return (
    <Input
      aria-label={`Delay before line ${number} in milliseconds`}
      inputMode="numeric"
      placeholder="default"
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}

function LineDelays({
  lines,
  onChange,
}: {
  lines: NdjsonLine[];
  onChange: (lines: NdjsonLine[]) => void;
}) {
  return (
    <ol
      aria-label="Delay per line"
      className="max-h-72 overflow-y-auto border-y border-border"
    >
      {lines.map((line, index) => (
        <li
          key={index}
          className="flex items-center gap-2 border-b border-border py-0.5 last:border-b-0"
        >
          <span className="w-6 shrink-0 text-right font-mono text-xs tabular-nums text-subtle-foreground">
            {index + 1}
          </span>
          <span
            title={line.text}
            className="min-w-0 flex-1 truncate font-mono text-xs"
          >
            {line.text}
          </span>
          <div className="w-20 shrink-0">
            <LineDelayInput
              number={index + 1}
              value={line.delayMs}
              onCommit={(delayMs) =>
                onChange(
                  lines.map((candidate, position) =>
                    position === index ? { ...candidate, delayMs } : candidate,
                  ),
                )
              }
            />
          </div>
        </li>
      ))}
    </ol>
  );
}

interface NdjsonEditorProps {
  body: NdjsonBody;
  onChange: (body: NdjsonBody) => void;
}

/** The lines of an NDJSON body as text; enough on its own (SPEC §3.2). */
export function NdjsonTextEditor({ body, onChange }: NdjsonEditorProps) {
  const saved = ndjsonText(body);
  // The draft keeps blank lines and spaces that the saved lines drop.
  const [draft, setDraft] = useState(saved);
  const ownSaves = useRef<string[]>([]);

  useEffect(() => {
    // Saves come back late while typing; only outside changes reset the draft.
    const own = ownSaves.current.lastIndexOf(saved);
    if (own !== -1) {
      ownSaves.current.splice(0, own);
      return;
    }
    ownSaves.current = [];
    setDraft(saved);
  }, [saved]);

  const changeText = (text: string) => {
    setDraft(text);
    const lines = splitLines(text);
    ownSaves.current.push(lines.join("\n"));
    onChange({ ...body, lines: replaceLines(body.lines, lines) });
  };

  const invalid = firstInvalidLine(body.lines.map((line) => line.text));

  return (
    <div className="flex flex-col gap-1">
      <CodeEditor
        aria-label="Response body"
        language="json"
        minHeight="140px"
        value={draft}
        error={
          invalid === null
            ? undefined
            : `Line ${invalid} is not valid JSON. It is sent as-is.`
        }
        onChange={changeText}
      />
      <p className="text-xs text-muted-foreground">
        One JSON value per line. {describeStream(body)}
      </p>
    </div>
  );
}

/** How an NDJSON body plays: every setting is optional (SPEC §7.4). */
export function NdjsonPlayback({
  body,
  onChange,
  layout,
}: NdjsonEditorProps & { layout: UiLayout }) {
  const [customizing, setCustomizing] = useState(false);

  return (
    <>
      <Field label="Playback" layout={layout}>
        <div className="flex flex-col gap-1">
          <SegmentedControl
            aria-label="Playback"
            className="self-start"
            value={body.playback}
            onValueChange={(value) => {
              if (value === "auto" || value === "manual") {
                onChange({ ...body, playback: value });
              }
            }}
            options={[
              { value: "auto", label: "Automatic" },
              { value: "manual", label: "Step by step" },
            ]}
          />
          <p className="text-xs text-muted-foreground">
            {body.playback === "auto"
              ? "While a stream is open, pause or step it at the bottom of this panel."
              : "Each request waits for you: click Next line at the bottom of this panel."}
          </p>
        </div>
      </Field>

      <Button
        variant="ghost"
        className="self-start"
        aria-expanded={customizing}
        onClick={() => setCustomizing(!customizing)}
      >
        {customizing ? (
          <ChevronDown className="size-4" aria-hidden />
        ) : (
          <ChevronRight className="size-4" aria-hidden />
        )}
        Timing and ending
      </Button>

      {customizing ? (
        <>
          <Field label="Between lines" layout={layout}>
            <DelayEditor
              label="Delay between lines"
              value={body.interval}
              onChange={(interval) => onChange({ ...body, interval })}
            />
          </Field>
          <Field label="After the last line" layout={layout}>
            <SegmentedControl
              aria-label="After the last line"
              className="justify-self-start self-start"
              value={body.end}
              onValueChange={(value) => {
                if (value === "close" || value === "error" || value === "open")
                  onChange({ ...body, end: value });
              }}
              options={[
                { value: "close", label: "Close" },
                { value: "error", label: "Drop connection" },
                { value: "open", label: "Stay open" },
              ]}
            />
          </Field>
          {body.lines.length > 0 ? (
            <div className="flex flex-col gap-1">
              <SectionLabel>Delay before each line (ms)</SectionLabel>
              <LineDelays
                lines={body.lines}
                onChange={(lines) => onChange({ ...body, lines })}
              />
            </div>
          ) : null}
        </>
      ) : null}
    </>
  );
}
