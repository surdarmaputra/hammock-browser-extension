import { z } from "zod";

import { GroupSchema, type Group } from "@/core/model";
import type { ImportResult } from "./types";

export const HAMMOCK_FORMAT = "hammock";
export const HAMMOCK_VERSION = 1;

/** On-disk Hammock export (SPEC §9). */
export const HammockExportSchema = z.object({
  format: z.literal(HAMMOCK_FORMAT),
  version: z.literal(HAMMOCK_VERSION),
  exportedAt: z.string(),
  groups: z.array(GroupSchema).min(1),
});
export type HammockExport = z.infer<typeof HammockExportSchema>;

export function createHammockExport(
  groups: Group[],
  exportedAt: Date = new Date(),
): HammockExport {
  return {
    format: HAMMOCK_FORMAT,
    version: HAMMOCK_VERSION,
    exportedAt: exportedAt.toISOString(),
    groups,
  };
}

export function serializeHammock(
  groups: Group[],
  exportedAt: Date = new Date(),
): string {
  return `${JSON.stringify(createHammockExport(groups, exportedAt), null, 2)}\n`;
}

/** `hammock-<slug>.json`, so a download is recognisable without opening it. */
export function hammockFileName(groupName: string): string {
  const slug = groupName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `hammock-${slug || "group"}.json`;
}

function describeInvalid(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "The Hammock export is invalid.";
  const path = issue.path.join(".");
  return path
    ? `The Hammock export is invalid at ${path}: ${issue.message}.`
    : `The Hammock export is invalid: ${issue.message}.`;
}

/**
 * Parse a Hammock export. The dialog imports one group per file, so a file
 * that holds several groups previews the first one and says so in `warnings`.
 */
export async function parseHammock(text: string): Promise<ImportResult> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("The file is not valid JSON.");
  }

  const parsed = HammockExportSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(describeInvalid(parsed.error));
  }

  const [first, ...rest] = parsed.data.groups;
  if (!first) {
    throw new Error("The file does not contain a group.");
  }

  return {
    groupName: first.name,
    endpoints: first.endpoints,
    environments: first.environments,
    variables: first.variables,
    warnings:
      rest.length > 0
        ? [
            `This file contains ${parsed.data.groups.length} groups; only "${first.name}" is imported.`,
          ]
        : [],
  };
}
