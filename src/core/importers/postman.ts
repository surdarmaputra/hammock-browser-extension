import { nanoid } from "nanoid";
import { z } from "zod";

import { createVariant } from "@/core/defaults";
import {
  HTTP_METHODS,
  type Body,
  type Endpoint,
  type Environment,
  type Header,
  type HttpMethod,
  type Variable,
  type Variant,
} from "@/core/model";
import { ndjsonBodyFrom } from "@/core/ndjson";
import type { ImportResult } from "./types";

const COLLECTION_V2_1 = /v2\.1\.0/;
const COLLECTION_V2_0 = /v2\.0\.0/;

const PostmanVariableSchema = z.object({
  key: z.string(),
  value: z.unknown().optional(),
  enabled: z.boolean().optional(),
  disabled: z.boolean().optional(),
});
type PostmanVariable = z.infer<typeof PostmanVariableSchema>;

const PostmanHeaderSchema = z.object({
  key: z.string(),
  value: z.string().optional(),
  disabled: z.boolean().optional(),
});
type PostmanHeader = z.infer<typeof PostmanHeaderSchema>;

const PostmanUrlObjectSchema = z.object({
  raw: z.string().optional(),
  protocol: z.string().optional(),
  host: z.union([z.string(), z.array(z.string())]).optional(),
  port: z.string().optional(),
  path: z.union([z.string(), z.array(z.string())]).optional(),
});
type PostmanUrlObject = z.infer<typeof PostmanUrlObjectSchema>;

const PostmanUrlSchema = z.union([z.string(), PostmanUrlObjectSchema]);

const PostmanRequestSchema = z.object({
  method: z.string().optional(),
  url: PostmanUrlSchema.optional(),
});
type PostmanRequest = z.infer<typeof PostmanRequestSchema>;

const PostmanResponseSchema = z.object({
  name: z.string().optional(),
  status: z.string().optional(),
  code: z.number().optional(),
  header: z.array(PostmanHeaderSchema).optional(),
  body: z.string().nullable().optional(),
  _postman_previewlanguage: z.string().optional(),
});
type PostmanResponse = z.infer<typeof PostmanResponseSchema>;

interface PostmanItem {
  name?: string;
  item?: PostmanItem[];
  request?: string | PostmanRequest;
  response?: PostmanResponse[];
}

const PostmanItemSchema: z.ZodType<PostmanItem> = z.lazy(() =>
  z.object({
    name: z.string().optional(),
    item: z.array(PostmanItemSchema).optional(),
    request: z.union([z.string(), PostmanRequestSchema]).optional(),
    response: z.array(PostmanResponseSchema).optional(),
  }),
);

const PostmanInfoSchema = z.object({
  name: z.string().optional(),
  schema: z.string().optional(),
});

const PostmanCollectionSchema = z.object({
  info: PostmanInfoSchema,
  item: z.array(PostmanItemSchema).optional(),
  variable: z.array(PostmanVariableSchema).optional(),
});
type PostmanCollection = z.infer<typeof PostmanCollectionSchema>;

/** Loose top level: the schema check runs before the full parse. */
const PostmanDocumentSchema = z.record(z.string(), z.unknown());

const PostmanEnvironmentSchema = z.object({
  name: z.string().optional(),
  values: z.array(PostmanVariableSchema),
  _postman_variable_scope: z.string().optional(),
});
type PostmanEnvironment = z.infer<typeof PostmanEnvironmentSchema>;

const SUPPORTED_METHODS = new Set<string>(HTTP_METHODS);

type TextBodyType = "json" | "text" | "html" | "xml";

const PREVIEW_BODY_TYPES: Record<string, TextBodyType> = {
  json: "json",
  xml: "xml",
  html: "html",
  text: "text",
  plain: "text",
  javascript: "text",
  typescript: "text",
};

/** Human readable string for the loose values a Postman variable can hold. */
function stringValue(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  return JSON.stringify(value) ?? String(value);
}

function toVariables(
  entries: PostmanVariable[],
  warnings: string[],
  scope: string,
): Variable[] {
  const variables: Variable[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const key = entry.key.trim();
    if (!key) continue;
    if (seen.has(key)) {
      warnings.push(`Duplicate ${scope} variable "${key}" was ignored.`);
      continue;
    }
    seen.add(key);
    variables.push({
      id: nanoid(),
      key,
      value: stringValue(entry.value),
      enabled: entry.enabled !== false && entry.disabled !== true,
    });
  }
  return variables;
}

function toHeaders(entries: PostmanHeader[] = []): Header[] {
  return entries
    .filter((entry) => entry.disabled !== true && entry.key.trim() !== "")
    .map((entry) => ({
      id: nanoid(),
      key: entry.key,
      value: entry.value ?? "",
      enabled: true,
    }));
}

/** Rebuild a URL from its Postman parts when the collection has no `raw`. */
function composeUrl(url: PostmanUrlObject): string {
  const host = Array.isArray(url.host) ? url.host.join(".") : (url.host ?? "");
  const path = Array.isArray(url.path) ? url.path.join("/") : (url.path ?? "");
  if (!host && !path) return "";
  const port = url.port ? `:${url.port}` : "";
  const origin =
    url.protocol && host
      ? `${url.protocol}://${host}${port}`
      : `${host}${port}`;
  const normalizedPath = path.startsWith("/") ? path : path ? `/${path}` : "";
  return `${origin}${normalizedPath}`;
}

function requestUrl(request: PostmanRequest | string): string {
  if (typeof request === "string") return request.trim();
  const url = request.url;
  if (url === undefined) return "";
  if (typeof url === "string") return url.trim();
  const raw = url.raw?.trim();
  return raw ? raw : composeUrl(url);
}

function exampleBody(response: PostmanResponse, headers: Header[]): Body {
  const content = response.body;
  if (content === undefined || content === null || content === "") {
    return { type: "empty" };
  }

  const contentType =
    headers.find((header) => header.key.toLowerCase() === "content-type")
      ?.value ?? "";
  const stream = ndjsonBodyFrom(content, contentType);
  if (stream) return stream;

  const preview =
    response._postman_previewlanguage !== undefined
      ? PREVIEW_BODY_TYPES[response._postman_previewlanguage.toLowerCase()]
      : undefined;
  if (preview) return { type: preview, content };

  const mime = contentType.toLowerCase();
  if (mime.includes("json")) return { type: "json", content };
  if (mime.includes("xml")) return { type: "xml", content };
  if (mime.includes("html")) return { type: "html", content };
  return { type: "text", content };
}

function exampleVariant(
  response: PostmanResponse,
  warnings: string[],
  requestName: string,
): Variant {
  const status = response.code ?? 200;
  const statusText = response.status ?? "";
  const headers = toHeaders(response.header);
  const name =
    response.name?.trim() ||
    `${status} ${statusText}`.trim() ||
    `${requestName} example`;

  if (response.code === undefined) {
    warnings.push(
      `Example "${name}" of "${requestName}" has no status code; imported as 200.`,
    );
  }

  const variant = createVariant(name);
  variant.response = {
    kind: "mock",
    status,
    statusText,
    headers,
    body: exampleBody(response, headers),
    delay: { mode: "none" },
  };
  return variant;
}

/** One `200 OK` JSON variant, the SPEC §9 fallback for an unsaved request. */
function defaultVariant(): Variant {
  const variant = createVariant("200 OK");
  variant.response = {
    kind: "mock",
    status: 200,
    statusText: "OK",
    headers: [],
    body: { type: "json", content: "{}" },
    delay: { mode: "none" },
  };
  return variant;
}

function toEndpoint(
  item: PostmanItem,
  folders: string[],
  warnings: string[],
): Endpoint | null {
  const request = item.request;
  if (request === undefined) return null;

  const url = requestUrl(request);
  const name = item.name?.trim() || url;
  if (!url) {
    warnings.push(`Skipped request "${name}": it has no URL.`);
    return null;
  }

  const rawMethod =
    typeof request === "string" ? "GET" : (request.method ?? "GET");
  const method = rawMethod.trim().toUpperCase() || "GET";
  let endpointMethod: HttpMethod | "ANY" = "ANY";
  if (SUPPORTED_METHODS.has(method)) {
    endpointMethod = method as HttpMethod;
  } else {
    warnings.push(
      `Request "${name}" uses ${method}, which Hammock cannot mock; imported as ANY.`,
    );
  }

  const examples = item.response ?? [];
  const variants =
    examples.length > 0
      ? examples.map((example) => exampleVariant(example, warnings, name))
      : [defaultVariant()];

  return {
    id: nanoid(),
    name,
    enabled: true,
    method: endpointMethod,
    url,
    urlMatch: "path",
    tags: [...new Set(folders)],
    selection: "active",
    activeVariantId: variants[0]?.id ?? "",
    variants,
  };
}

function collectEndpoints(
  items: PostmanItem[],
  folders: string[],
  warnings: string[],
): Endpoint[] {
  const endpoints: Endpoint[] = [];
  for (const item of items) {
    const folder = item.name?.trim();
    const nextFolders =
      item.item !== undefined && folder ? [...folders, folder] : folders;
    if (item.item !== undefined) {
      endpoints.push(...collectEndpoints(item.item, nextFolders, warnings));
    }
    const endpoint = toEndpoint(item, nextFolders, warnings);
    if (endpoint) endpoints.push(endpoint);
  }
  return endpoints;
}

function collectionResult(
  collection: PostmanCollection,
  warnings: string[],
): ImportResult {
  const endpoints = collectEndpoints(collection.item ?? [], [], warnings);
  if (endpoints.length === 0) {
    warnings.push("The collection has no requests.");
  }
  return {
    groupName: collection.info.name?.trim() || "Postman collection",
    endpoints,
    environments: [],
    variables: toVariables(collection.variable ?? [], warnings, "collection"),
    warnings,
  };
}

function environmentResult(environment: PostmanEnvironment): ImportResult {
  const warnings: string[] = [];
  const variables = toVariables(environment.values, warnings, "environment");
  const name = environment.name?.trim() || "Environment";
  const result: Environment = {
    id: nanoid(),
    name,
    variables,
  };
  return {
    groupName: name,
    endpoints: [],
    environments: [result],
    variables: [],
    warnings,
  };
}

function collectionSchemaError(schema: string): Error {
  if (COLLECTION_V2_0.test(schema)) {
    return new Error(
      "Postman Collection v2.0 is not supported. Re-export the collection as v2.1.",
    );
  }
  if (!schema) {
    return new Error(
      "The file has no Postman collection schema. Only Collection v2.1 is supported.",
    );
  }
  return new Error(
    `Unsupported Postman collection schema "${schema}". Only Collection v2.1 is supported.`,
  );
}

/**
 * Parse a Postman Collection v2.1 (SPEC §9): folders become tags, requests
 * become endpoints, saved examples become variants, collection variables
 * become group variables. A Postman environment export becomes one
 * environment instead.
 */
export async function parsePostman(text: string): Promise<ImportResult> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("The file is not valid JSON.");
  }

  const document = PostmanDocumentSchema.safeParse(raw);
  if (!document.success) {
    throw new Error(
      "The JSON is neither a Postman Collection v2.1 nor a Postman environment export.",
    );
  }
  const fields = document.data;

  if ("info" in fields || "item" in fields) {
    const info = PostmanInfoSchema.safeParse(fields.info);
    const schema = info.success ? (info.data.schema?.trim() ?? "") : "";
    if (!COLLECTION_V2_1.test(schema)) {
      throw collectionSchemaError(schema);
    }

    const parsed = PostmanCollectionSchema.safeParse(fields);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const path = issue?.path.join(".") ?? "";
      throw new Error(
        `The Postman collection is invalid${path ? ` at ${path}` : ""}: ${
          issue?.message ?? "unknown shape"
        }.`,
      );
    }
    return collectionResult(parsed.data, []);
  }

  const environment = PostmanEnvironmentSchema.safeParse(fields);
  if (environment.success) {
    return environmentResult(environment.data);
  }
  throw new Error(
    "The JSON is neither a Postman Collection v2.1 nor a Postman environment export.",
  );
}
