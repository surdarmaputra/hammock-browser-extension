/**
 * NDJSON stream bodies (SPEC §3.2): turn text into stream lines, recognise
 * NDJSON in captured or pasted text, and describe how a stream plays.
 */

import type { Body, Delay } from "./model";

export type NdjsonBody = Extract<Body, { type: "ndjson" }>;
export type NdjsonLine = NdjsonBody["lines"][number];

/** Wait before each line unless the line sets its own (SPEC §3.2). */
export const DEFAULT_LINE_DELAY_MS = 300;

/** What a new stream sends, so it works before anything is edited. */
const STARTER_LINES = [
  '{"type":"item","id":1}',
  '{"type":"item","id":2}',
  '{"type":"item","id":3}',
  '{"type":"done"}',
];

const NDJSON_CONTENT_TYPE =
  /ndjson|jsonl\b|jsonlines|json-lines|stream\+json|json-stream/i;

/** Placeholders may stand for a bare JSON value: `{"id":{{$randomInt}}}`. */
const PLACEHOLDER = /\{\{[^{}]*\}\}/g;

export function isNdjsonContentType(contentType: string): boolean {
  return NDJSON_CONTENT_TYPE.test(contentType);
}

function parseLine(line: string): { value: unknown } | null {
  try {
    return { value: JSON.parse(line.replace(PLACEHOLDER, "0")) as unknown };
  } catch {
    return null;
  }
}

/** Non-blank lines, without surrounding whitespace. */
export function splitLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

export function ndjsonText(body: NdjsonBody): string {
  return body.lines.map((line) => line.text).join("\n");
}

/** A stream with the default playback for these lines. */
export function createNdjsonBody(
  lines: string[],
  delaysMs: (number | null)[] = [],
): NdjsonBody {
  return {
    type: "ndjson",
    lines: lines.map((text, index) => ({
      text,
      delayMs: delaysMs[index] ?? null,
    })),
    interval: { mode: "fixed", ms: DEFAULT_LINE_DELAY_MS },
    playback: "auto",
    end: "close",
  };
}

/**
 * Whether text is NDJSON: the content type says so, or it has at least two
 * lines that are each a JSON object or array.
 */
export function isNdjson(text: string, contentType = ""): boolean {
  const lines = splitLines(text);
  if (isNdjsonContentType(contentType)) return lines.length > 0;
  return (
    lines.length > 1 &&
    lines.every((line) => {
      const parsed = parseLine(line);
      return typeof parsed?.value === "object" && parsed.value !== null;
    })
  );
}

/** Stream body for captured or imported text, or `null` if it is not NDJSON. */
export function ndjsonBodyFrom(
  text: string,
  contentType = "",
): NdjsonBody | null {
  return isNdjson(text, contentType)
    ? createNdjsonBody(splitLines(text))
    : null;
}

/**
 * Stream body for a variant that switches to NDJSON: keep what was written
 * (a JSON array becomes one line per item), or start with a sample.
 */
export function ndjsonBodyFromContent(content: string): NdjsonBody {
  const trimmed = content.trim();
  if (trimmed === "" || trimmed === "{}" || trimmed === "[]") {
    return createNdjsonBody(STARTER_LINES);
  }
  try {
    const value: unknown = JSON.parse(trimmed);
    const items: unknown[] = Array.isArray(value) ? value : [value];
    return createNdjsonBody(items.map((item) => JSON.stringify(item)));
  } catch {
    return createNdjsonBody(splitLines(content));
  }
}

/**
 * Replace the text of a stream and keep each line's own delay. Lines before
 * and after the edited part keep theirs even when the count changes.
 */
export function replaceLines(
  previous: NdjsonLine[],
  texts: string[],
): NdjsonLine[] {
  const shortest = Math.min(previous.length, texts.length);
  let head = 0;
  while (head < shortest && previous[head]!.text === texts[head]) head += 1;
  let tail = 0;
  while (
    tail < shortest - head &&
    previous[previous.length - 1 - tail]!.text ===
      texts[texts.length - 1 - tail]
  ) {
    tail += 1;
  }

  return texts.map((text, index) => {
    const fromEnd = texts.length - index;
    if (fromEnd <= tail) return previous[previous.length - fromEnd]!;
    // An edited line keeps its delay; an inserted one uses the default.
    const edited = index < previous.length - tail ? previous[index] : undefined;
    return { text, delayMs: edited?.delayMs ?? null };
  });
}

/** 1-based number of the first line that is not JSON, or `null`. */
export function firstInvalidLine(lines: string[]): number | null {
  const index = lines.findIndex((line) => parseLine(line) === null);
  return index === -1 ? null : index + 1;
}

export function lineDelay(body: NdjsonBody, line: NdjsonLine): Delay {
  return line.delayMs === null
    ? body.interval
    : { mode: "fixed", ms: line.delayMs };
}

function formatMs(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

const END_TEXT: Record<NdjsonBody["end"], string> = {
  close: "then closes",
  error: "then the connection drops",
  open: "then stays open",
};

/** One line that says how the stream plays. */
export function describeStream(body: NdjsonBody): string {
  const count = body.lines.length;
  const lines =
    count === 0 ? "No lines" : `${count} ${count === 1 ? "line" : "lines"}`;
  if (body.playback === "manual") {
    return `${lines}, sent one at a time by you, ${END_TEXT[body.end]}.`;
  }

  let min = 0;
  let max = 0;
  for (const line of body.lines) {
    const delay = lineDelay(body, line);
    if (delay.mode === "fixed") {
      min += Math.max(0, delay.ms);
      max += Math.max(0, delay.ms);
    } else if (delay.mode === "range") {
      const low = Math.max(0, delay.minMs);
      min += low;
      max += Math.max(low, delay.maxMs);
    }
  }
  const duration =
    max === 0
      ? "at once"
      : min === max
        ? `over ${formatMs(max)}`
        : `over ${formatMs(min)} to ${formatMs(max)}`;
  return count === 0
    ? `${lines}, ${END_TEXT[body.end]}.`
    : `${lines} ${duration}, ${END_TEXT[body.end]}.`;
}
