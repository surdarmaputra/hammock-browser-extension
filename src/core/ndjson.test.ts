import { describe, expect, it } from "vitest";

import {
  createNdjsonBody,
  describeStream,
  firstInvalidLine,
  isNdjson,
  ndjsonBodyFromContent,
  ndjsonText,
  replaceLines,
} from "./ndjson";

describe("isNdjson", () => {
  it.each([
    ['{"a":1}\n{"a":2}\n', ""],
    ['{"a":1}\r\n\r\n[2]', "text/plain"],
    ['{"id":{{$randomInt}}}\n{"id":"{{request.query.id}}"}', ""],
    ['{"a":1}', "application/x-ndjson; charset=utf-8"],
    ["not json", "application/jsonl"],
  ])("accepts %j as %j", (text, contentType) => {
    expect(isNdjson(text, contentType)).toBe(true);
  });

  it.each([
    ['{"a":1}', "application/json"],
    ['{\n  "a": 1\n}', "application/json"],
    ['[\n  {"a":1}\n]', ""],
    ["1\n2", ""],
    ['{"a":1}\noops', ""],
    ["", "application/x-ndjson"],
  ])("rejects %j as %j", (text, contentType) => {
    expect(isNdjson(text, contentType)).toBe(false);
  });
});

describe("ndjsonBodyFromContent", () => {
  it("starts with a sample that ends when the variant was untouched", () => {
    const body = ndjsonBodyFromContent("{}");
    expect(body.lines.length).toBeGreaterThan(1);
    expect(isNdjson(ndjsonText(body))).toBe(true);
  });

  it("turns array items into lines and compacts an object", () => {
    expect(ndjsonText(ndjsonBodyFromContent('[{"a": 1}, {"a": 2}]'))).toBe(
      '{"a":1}\n{"a":2}',
    );
    expect(ndjsonText(ndjsonBodyFromContent('{\n "a": 1\n}'))).toBe('{"a":1}');
  });

  it("keeps existing lines", () => {
    expect(ndjsonText(ndjsonBodyFromContent('{"a":1}\n\n{"a":2}'))).toBe(
      '{"a":1}\n{"a":2}',
    );
  });
});

describe("replaceLines", () => {
  const previous = createNdjsonBody(["a", "b", "c"], [1, 2, 3]).lines;

  it.each([
    ["insert", ["a", "x", "b", "c"], [1, null, 2, 3]],
    ["append", ["a", "b", "c", "x"], [1, 2, 3, null]],
    ["remove", ["a", "c"], [1, 3]],
    ["edit", ["a", "x", "c"], [1, 2, 3]],
    ["clear", [], []],
  ])("keeps the delays of other lines on %s", (_name, texts, delays) => {
    const next = replaceLines(previous, texts);
    expect(next.map((line) => line.text)).toEqual(texts);
    expect(next.map((line) => line.delayMs)).toEqual(delays);
  });
});

it("reports the first line that is not JSON", () => {
  expect(firstInvalidLine(['{"a":{{x}}}', "nope"])).toBe(2);
  expect(firstInvalidLine(["1"])).toBeNull();
});

describe("describeStream", () => {
  const body = createNdjsonBody(["1", "2", "3"], [null, 0, null]);

  it("adds up default and per-line delays", () => {
    expect(describeStream(body)).toBe("3 lines over 600 ms, then closes.");
    expect(
      describeStream({
        ...body,
        interval: { mode: "range", minMs: 100, maxMs: 1000 },
        end: "error",
      }),
    ).toBe("3 lines over 200 ms to 2.0 s, then the connection drops.");
  });

  it("covers empty and manual streams", () => {
    expect(describeStream({ ...body, lines: [], end: "open" })).toBe(
      "No lines, then stays open.",
    );
    expect(describeStream({ ...body, playback: "manual" })).toBe(
      "3 lines, sent one at a time by you, then closes.",
    );
  });
});
