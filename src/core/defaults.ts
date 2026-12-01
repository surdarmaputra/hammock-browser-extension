import { nanoid } from "nanoid";
import type { Endpoint, Group, HammockState, Variant } from "./model";

export function createVariant(name: string): Variant {
  return {
    id: nanoid(),
    name,
    conditions: null,
    response: {
      kind: "mock",
      status: 200,
      statusText: "",
      headers: [],
      body: { type: "json", content: "{}" },
      delay: { mode: "none" },
    },
  };
}

export function createEndpoint(partial: Partial<Endpoint> = {}): Endpoint {
  const defaultVariant = createVariant("Default");
  const variants = partial.variants?.length
    ? partial.variants
    : [defaultVariant];
  return {
    id: nanoid(),
    name: "",
    enabled: true,
    method: "ANY",
    url: "",
    urlMatch: "path",
    tags: [],
    selection: "active",
    ...partial,
    variants,
    activeVariantId:
      partial.activeVariantId ?? (partial.variants?.[0] ?? defaultVariant).id,
  };
}

export function createGroup(name: string): Group {
  const now = Date.now();
  return {
    id: nanoid(),
    name,
    enabled: true,
    sites: [],
    variables: [],
    environments: [],
    activeEnvironmentId: null,
    endpoints: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function createDefaultState(): HammockState {
  return {
    schemaVersion: 1,
    settings: { enabled: true, logLevel: "hits" },
    globalVariables: [],
    groups: [],
  };
}
