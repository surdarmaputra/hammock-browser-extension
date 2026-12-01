import { dereference, upgrade } from "@scalar/openapi-parser";
import { nanoid } from "nanoid";
import { sample } from "openapi-sampler";
import { parse as parseYaml } from "yaml";

import { createEndpoint } from "@/core/defaults";
import type {
  Body,
  Endpoint,
  Environment,
  HttpMethod,
  Variable,
  Variant,
} from "@/core/model";
import type { ImportResult } from "./types";

type JsonObject = Record<string, unknown>;

const OPERATION_METHODS: Record<string, HttpMethod> = {
  get: "GET",
  put: "PUT",
  post: "POST",
  delete: "DELETE",
  options: "OPTIONS",
  head: "HEAD",
  patch: "PATCH",
};

const JSON_MEDIA_TYPE = "application/json";

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asObject(value: unknown): JsonObject {
  return isObject(value) ? value : {};
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function safeJson(value: unknown): string | null {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return null;
  }
}

/**
 * `{id}` path segments become `:id` (SPEC §4.1); a leading slash is required
 * because a pattern without one would not match a path.
 */
function templatedPath(path: string): string {
  const templated = path.replace(/\{([^}/]+)\}/g, ":$1");
  return templated.startsWith("/") ? templated : `/${templated}`;
}

/**
 * References reached from an operation's response schemas. Resolved against
 * the raw (not yet dereferenced) document so cycles are still visible.
 */
function findCircularRefs(document: JsonObject): string[] {
  const found = new Set<string>();
  const visited = new Set<string>();

  const resolve = (ref: string): unknown => {
    if (!ref.startsWith("#/")) return undefined;
    return ref
      .slice(2)
      .split("/")
      .map((token) => token.replace(/~1/g, "/").replace(/~0/g, "~"))
      .reduce<unknown>(
        (node, token) => (isObject(node) ? node[token] : undefined),
        document,
      );
  };

  const visit = (node: unknown, stack: string[]): void => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item, stack);
      return;
    }
    if (!isObject(node)) return;

    const ref = node.$ref;
    if (typeof ref === "string") {
      if (stack.includes(ref)) {
        found.add(ref);
        return;
      }
      if (visited.has(ref)) return;
      visit(resolve(ref), [...stack, ref]);
      visited.add(ref);
      return;
    }

    for (const value of Object.values(node)) visit(value, stack);
  };

  visit(document, []);
  return [...found];
}

function substituteServerVariables(
  url: string,
  variables: unknown,
  warnings: string[],
): string {
  const definitions = asObject(variables);
  return url.replace(/\{([^}]+)\}/g, (placeholder, key: string) => {
    const definition = asObject(definitions[key]);
    const fallback = definition.default;
    if (typeof fallback === "string") return fallback;
    warnings.push(
      `Server variable "${key}" has no default; "${placeholder}" is kept.`,
    );
    return placeholder;
  });
}

function environmentName(
  server: JsonObject,
  url: string,
  index: number,
  usedNames: Set<string>,
): string {
  const description = nonEmptyString(server.description);
  let host: string | null = null;
  if (description === null) {
    try {
      host = new URL(url).host;
    } catch {
      host = null;
    }
  }
  const base = description ?? (host || `Server ${index + 1}`);
  let name = base;
  let suffix = 2;
  while (usedNames.has(name)) {
    name = `${base} (${suffix})`;
    suffix += 1;
  }
  usedNames.add(name);
  return name;
}

/** `servers[]` -> one environment per server, `baseUrl` set (SPEC §9). */
function buildEnvironments(value: unknown, warnings: string[]): Environment[] {
  if (!Array.isArray(value)) return [];

  const environments: Environment[] = [];
  const usedNames = new Set<string>();
  value.forEach((entry, index) => {
    const server = asObject(entry);
    const serverUrl = nonEmptyString(server.url);
    if (serverUrl === null) {
      warnings.push(`Server ${index + 1} has no URL; it is skipped.`);
      return;
    }
    const substituted = substituteServerVariables(
      serverUrl,
      server.variables,
      warnings,
    );
    const baseUrl = substituted.replace(/\/+$/, "");
    const variables: Variable[] = [
      { id: nanoid(), key: "baseUrl", value: baseUrl, enabled: true },
    ];
    environments.push({
      id: nanoid(),
      name: environmentName(server, substituted, index, usedNames),
      variables,
    });
  });
  return environments;
}

function responseStatus(
  key: string,
  label: string,
  warnings: string[],
): number | null {
  if (key === "default") return 500;
  if (/^[1-5]\d\d$/.test(key)) return Number(key);
  warnings.push(`Response "${key}" on ${label} is not supported; skipped.`);
  return null;
}

function bodyFromValue(value: unknown, mediaType: string): Body {
  if (value === undefined) return { type: "empty" };
  const lower = mediaType.toLowerCase();
  if (typeof value === "string") {
    if (lower.includes("xml")) return { type: "xml", content: value };
    if (lower.startsWith("text/")) return { type: "text", content: value };
  }
  const content = safeJson(value);
  if (content === null) return { type: "text", content: String(value) };
  return { type: "json", content };
}

function bodyFromSchema(
  schema: unknown,
  label: string,
  warnings: string[],
): Body {
  if (!isObject(schema)) return { type: "empty" };
  try {
    const sampled = sample(schema as unknown as Parameters<typeof sample>[0]);
    const content = safeJson(sampled);
    if (content === null) {
      warnings.push(`The sample for ${label} is not serialisable; "{}" used.`);
      return { type: "json", content: "{}" };
    }
    return { type: "json", content };
  } catch {
    warnings.push(`Could not sample the schema for ${label}; "{}" used.`);
    return { type: "json", content: "{}" };
  }
}

function mockVariant(name: string, status: number, body: Body): Variant {
  return {
    id: nanoid(),
    name,
    conditions: null,
    response: {
      kind: "mock",
      status,
      statusText: "",
      headers: [],
      body,
      delay: { mode: "none" },
    },
  };
}

function pickMediaType(
  content: JsonObject,
): { mediaType: string; media: JsonObject } | null {
  const entries = Object.entries(content).filter(
    (entry): entry is [string, JsonObject] => isObject(entry[1]),
  );
  if (entries.length === 0) return null;
  const json = entries.find(
    ([mediaType]) => mediaType.toLowerCase() === JSON_MEDIA_TYPE,
  );
  const anyJson = entries.find(([mediaType]) =>
    mediaType.toLowerCase().includes("json"),
  );
  const [mediaType, media] = json ?? anyJson ?? entries[0]!;
  return { mediaType, media };
}

function responseVariants(
  response: JsonObject,
  status: number,
  label: string,
  warnings: string[],
): Variant[] {
  const media = pickMediaType(asObject(response.content));
  if (media === null) {
    return [mockVariant(`${status}`, status, { type: "empty" })];
  }

  const examples = asObject(media.media.examples);
  const namedExamples = Object.entries(examples).filter(
    (entry): entry is [string, JsonObject] => isObject(entry[1]),
  );
  if (namedExamples.length > 0) {
    return namedExamples.map(([name, example]) => {
      // The parser turns a singular `example` into `examples.default`; that
      // name carries no meaning for the user, so the status alone names it.
      const title =
        nonEmptyString(example.summary) ?? (name === "default" ? null : name);
      const body = bodyFromValue(example.value, media.mediaType);
      return mockVariant(
        title === null ? `${status}` : `${status} ${title}`,
        status,
        body,
      );
    });
  }

  if (media.media.example !== undefined) {
    return [
      mockVariant(
        `${status}`,
        status,
        bodyFromValue(media.media.example, media.mediaType),
      ),
    ];
  }

  return [
    mockVariant(
      `${status}`,
      status,
      bodyFromSchema(media.media.schema, `${label} ${status}`, warnings),
    ),
  ];
}

function buildVariants(
  value: unknown,
  label: string,
  warnings: string[],
): Variant[] {
  const variants: Variant[] = [];
  for (const [key, response] of Object.entries(asObject(value))) {
    const status = responseStatus(key, label, warnings);
    if (status === null) continue;
    variants.push(
      ...responseVariants(asObject(response), status, label, warnings),
    );
  }
  if (variants.length === 0) {
    warnings.push(`No documented responses for ${label}; added a 200 variant.`);
    variants.push(mockVariant("200", 200, { type: "json", content: "{}" }));
  }
  return variants;
}

function buildEndpoints(
  paths: unknown,
  useBaseUrl: boolean,
  warnings: string[],
): Endpoint[] {
  const endpoints: Endpoint[] = [];

  for (const [path, pathItemValue] of Object.entries(asObject(paths))) {
    const pathItem = asObject(pathItemValue);
    for (const [keyword, method] of Object.entries(OPERATION_METHODS)) {
      const operationValue = pathItem[keyword];
      if (operationValue === undefined) continue;

      const operation = asObject(operationValue);
      const label = `${method} ${path}`;
      if (pathItem.servers !== undefined || operation.servers !== undefined) {
        warnings.push(
          `${label} declares its own servers; only document servers become environments.`,
        );
      }

      const url = templatedPath(path);
      endpoints.push(
        createEndpoint({
          name:
            nonEmptyString(operation.summary) ??
            nonEmptyString(operation.operationId) ??
            "",
          method,
          url: useBaseUrl ? `{{baseUrl}}${url}` : url,
          tags: Array.isArray(operation.tags)
            ? operation.tags.filter(
                (item): item is string => typeof item === "string",
              )
            : [],
          variants: buildVariants(operation.responses, label, warnings),
        }),
      );
    }
    if (pathItem.trace !== undefined) {
      warnings.push(`TRACE ${path} is not supported; it is skipped.`);
    }
  }

  return endpoints;
}

function parseSource(text: string): JsonObject {
  let parsed: unknown;
  try {
    parsed = parseYaml(text);
  } catch {
    throw new Error("The file is not valid YAML or JSON.");
  }
  if (!isObject(parsed)) {
    throw new Error(
      "The file is not an OpenAPI 3.x or Swagger 2.0 definition.",
    );
  }
  return parsed;
}

/**
 * OpenAPI 3.0/3.1 or Swagger 2.0, JSON or YAML (SPEC §9). The URL source is
 * handled by the dialog, which fetches and then calls this parser.
 */
export async function parseOpenApi(text: string): Promise<ImportResult> {
  const source = parseSource(text);
  const upgraded = upgrade(source);
  const specification = asObject(upgraded.specification);
  if (typeof specification.openapi !== "string") {
    throw new Error(
      "The file is not an OpenAPI 3.x or Swagger 2.0 definition.",
    );
  }

  const circularRefs = findCircularRefs(specification);
  const dereferenced = dereference(specification);
  const errors = dereferenced.errors ?? [];
  if (errors.length > 0) {
    throw new Error(
      `The OpenAPI document has unresolved references: ${errors[0]?.message ?? "unknown error"}.`,
    );
  }
  const document = asObject(dereferenced.schema ?? dereferenced.specification);

  const warnings: string[] = circularRefs.map(
    (ref) => `Circular $ref in "${ref}"; its sample is truncated.`,
  );
  const environments = buildEnvironments(document.servers, warnings);
  const endpoints = buildEndpoints(
    document.paths,
    environments.length > 0,
    warnings,
  );

  const info = asObject(document.info);
  return {
    groupName: nonEmptyString(info.title) ?? "OpenAPI",
    endpoints,
    environments,
    variables: [],
    warnings,
  };
}
