import { describe, expect, it } from "vitest";
import { readJsonPath } from "./json-path";

const body = {
  user: { email: "ana@example.com", roles: ["admin", "dev"] },
  items: [{ id: 1 }, { id: 2 }, { name: "no id" }],
  empty: [],
  nullable: null,
};

describe("readJsonPath", () => {
  it("reads a nested property", () => {
    expect(readJsonPath(body, "user.email")).toEqual({
      found: true,
      values: ["ana@example.com"],
    });
  });

  it("reads an array index", () => {
    expect(readJsonPath(body, "items[0].id")).toEqual({
      found: true,
      values: [1],
    });
  });

  it("reads an index at the root", () => {
    expect(readJsonPath([{ id: 4 }, { id: 5 }], "[1].id")).toEqual({
      found: true,
      values: [5],
    });
  });

  it("collects a wildcard, dropping elements where the rest is missing", () => {
    expect(readJsonPath(body, "items[*].id")).toEqual({
      found: true,
      values: [1, 2],
    });
  });

  it("reads a wildcard over the root array", () => {
    expect(readJsonPath([{ id: 1 }, { id: 2 }], "[*].id")).toEqual({
      found: true,
      values: [1, 2],
    });
  });

  it("keeps a JSON null as a found value", () => {
    expect(readJsonPath(body, "nullable")).toEqual({
      found: true,
      values: [null],
    });
  });

  it("reports a missing property", () => {
    expect(readJsonPath(body, "user.phone")).toEqual({
      found: false,
      values: [],
    });
  });

  it("reports an out-of-range index", () => {
    expect(readJsonPath(body, "items[9].id")).toEqual({
      found: false,
      values: [],
    });
  });

  it("reports a wildcard over an empty array", () => {
    expect(readJsonPath(body, "empty[*].id")).toEqual({
      found: false,
      values: [],
    });
  });

  it("does not read inherited properties", () => {
    expect(readJsonPath({}, "toString")).toEqual({ found: false, values: [] });
  });

  it.each([
    "",
    ".",
    "items.",
    "items..id",
    "items[",
    "items[]",
    "items.[0]",
    "items[0]name",
    "items[a]",
  ])("rejects the malformed path %j", (path) => {
    expect(readJsonPath(body, path)).toEqual({ found: false, values: [] });
  });
});
