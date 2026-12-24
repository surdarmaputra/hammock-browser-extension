/**
 * "Mock this": turn a captured real request into an endpoint variant
 * (SPEC §8.3). The endpoint pattern is absolute, or `{{baseUrl}}/path` when
 * the request origin is the target group's active environment. The request
 * query is kept so the mock matches exactly what was logged.
 */

import { nanoid } from "nanoid";

import { createEndpoint } from "@/core/defaults";
import { applyImport } from "@/core/importers/apply";
import { endpointKey, type ImportResult } from "@/core/importers/types";
import { createNdjsonBody, isNdjson, splitLines } from "@/core/ndjson";
import {
  HTTP_METHODS,
  type Body,
  type EndpointMethod,
  type Group,
  type Header,
  type Variant,
} from "@/core/model";
import type { RequestLogEntry } from "@/runtime/messages";
import { updateState } from "@/storage/state-repo";

const BASE_URL_KEY = "baseUrl";

/** Headers that describe transport framing, not the mocked payload. */
const TRANSPORT_HEADERS: Record<string, true> = {
  "content-length": true,
  "content-encoding": true,
  "transfer-encoding": true,
  connection: true,
  "keep-alive": true,
  "set-cookie": true,
};

export interface MockCreation {
  kind: "endpoint" | "variant";
  groupId: string;
  endpointId: string;
  pattern: string;
}

function activeBaseUrl(group: Group): string | null {
  const environment = group.environments.find(
    (candidate) => candidate.id === group.activeEnvironmentId,
  );
  const variable = environment?.variables.find(
    (candidate) => candidate.key === BASE_URL_KEY && candidate.enabled,
  );
  const value = variable?.value.trim() ?? "";
  return value === "" ? null : value;
}

/** URL pattern for the captured request in this group (SPEC §8.3). */
export function mockUrlPattern(group: Group, entry: RequestLogEntry): string {
  let url: URL;
  try {
    url = new URL(entry.url);
  } catch {
    return entry.url;
  }
  const path = url.pathname === "" ? "/" : url.pathname;
  const baseUrl = activeBaseUrl(group);
  if (baseUrl !== null) {
    try {
      if (new URL(baseUrl).origin === url.origin) {
        return `{{baseUrl}}${path}${url.search}`;
      }
    } catch {
      // An unparseable baseUrl cannot match an absolute request.
    }
  }
  return `${url.origin}${path}${url.search}`;
}

function methodFor(entry: RequestLogEntry): EndpointMethod {
  const method = entry.method.toUpperCase();
  return (HTTP_METHODS as readonly string[]).includes(method)
    ? (method as (typeof HTTP_METHODS)[number])
    : "ANY";
}

export function bodyFor(entry: RequestLogEntry): Body {
  const raw = entry.responseBody;
  if (raw === null || raw === "") return { type: "empty" };
  const contentType = (
    entry.responseHeaders["content-type"] ?? ""
  ).toLowerCase();
  if (isNdjson(raw, contentType)) {
    // Replay the recorded timing; the default applies when there is none.
    const offsets = entry.lineOffsetsMs ?? [];
    return createNdjsonBody(
      splitLines(raw),
      offsets.map((offset, index) => offset - (offsets[index - 1] ?? 0)),
    );
  }
  if (contentType.includes("json")) {
    try {
      JSON.parse(raw);
      return { type: "json", content: raw };
    } catch {
      // Invalid JSON is captured as text instead of a broken body editor.
    }
  }
  if (contentType.includes("html")) return { type: "html", content: raw };
  if (contentType.includes("xml")) return { type: "xml", content: raw };
  return { type: "text", content: raw };
}

function headersFor(entry: RequestLogEntry): Header[] {
  return Object.entries(entry.responseHeaders)
    .filter(
      ([key]) =>
        key.trim() !== "" && TRANSPORT_HEADERS[key.toLowerCase()] !== true,
    )
    .map(([key, value]) => ({ id: nanoid(), key, value, enabled: true }));
}

function variantName(entry: RequestLogEntry, taken: Set<string>): string {
  const status = entry.status ?? 200;
  const base = `${status} captured`;
  if (!taken.has(base)) return base;
  let index = 2;
  while (taken.has(`${base} ${index}`)) index += 1;
  return `${base} ${index}`;
}

function responseVariant(entry: RequestLogEntry, taken: Set<string>): Variant {
  const status = entry.status ?? 200;
  return {
    id: nanoid(),
    name: variantName(entry, taken),
    conditions: null,
    response: {
      kind: "mock",
      status: status >= 200 && status <= 599 ? status : 200,
      statusText: "",
      headers: headersFor(entry),
      body: bodyFor(entry),
      delay: { mode: "none" },
    },
  };
}

/** Add the captured response to `groupId`, as a variant when it matches. */
export async function createMockFromLog(
  groupId: string,
  entry: RequestLogEntry,
): Promise<MockCreation> {
  let creation: MockCreation | null = null;

  await updateState((draft) => {
    const group = draft.groups.find((candidate) => candidate.id === groupId);
    if (!group) throw new Error("This group no longer exists.");

    const pattern = mockUrlPattern(group, entry);
    const method = methodFor(entry);
    const existing = group.endpoints.find(
      (endpoint) =>
        endpoint.url === pattern &&
        (endpoint.method === method ||
          endpoint.method === "ANY" ||
          method === "ANY"),
    );
    const incomingMethod = existing?.method ?? method;
    const taken = new Set(
      (existing?.variants ?? []).map((variant) => variant.name),
    );
    const variant = responseVariant(entry, taken);
    const endpoint = createEndpoint({
      name: "",
      method: incomingMethod,
      url: pattern,
      variants: [variant],
    });

    const result: ImportResult = {
      groupName: group.name,
      endpoints: [endpoint],
      environments: [],
      variables: [],
      warnings: [],
    };
    const key = endpointKey(endpoint);
    const next = applyImport(
      draft,
      result,
      { kind: "existing", groupId },
      { [key]: "merge" },
    );
    draft.groups = next.groups;

    const updated = draft.groups
      .find((candidate) => candidate.id === groupId)
      ?.endpoints.find((candidate) => endpointKey(candidate) === key);
    if (
      updated === undefined ||
      !updated.variants.some((candidate) => candidate.name === variant.name)
    ) {
      throw new Error("Could not add the captured response.");
    }

    creation = {
      kind: existing ? "variant" : "endpoint",
      groupId,
      endpointId: updated.id,
      pattern,
    };
  });

  if (creation === null)
    throw new Error("Could not add the captured response.");
  return creation;
}
