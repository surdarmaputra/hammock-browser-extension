/**
 * `{{name}}` substitution (SPEC §5). Two entry points:
 *
 * - `renderTemplate` substitutes variables only. URL patterns are compiled
 *   with it (SPEC §5), so built-ins and request references must stay out.
 * - `renderRequestTemplate` resolves request references, then built-ins, then
 *   variables, and reports the names it left unchanged for verbose logs.
 */

import type { MockRequest, RequestBody } from "./match/resolve";
import { readJsonPath } from "./json-path";

const PLACEHOLDER = /\{\{\s*([^{}]*?)\s*\}\}/g;

/** Variables-only substitution, for URL patterns (SPEC §5). */
export function renderTemplate(
  text: string,
  vars: Record<string, string>,
): string {
  return substitute(text, (name) =>
    Object.prototype.hasOwnProperty.call(vars, name)
      ? (vars[name] ?? "")
      : undefined,
  ).text;
}

export interface TemplateContext {
  /** Environment, group and global variables, already merged (SPEC §5). */
  variables: Record<string, string>;
  /** Absent at compile time; present for headers and bodies (SPEC §5). */
  request?: MockRequest;
  /** Path parameters captured by the matcher (SPEC §4.1). */
  params?: Record<string, string>;
  /** Epoch ms for `$timestamp` / `$isoDate`; defaults to now. */
  now?: number;
  /** Source for the `$random*` built-ins; defaults to `Math.random`. */
  random?: () => number;
}

export interface RenderResult {
  text: string;
  /** Names left unchanged, deduplicated in first-seen order. */
  unknown: string[];
}

/** Resolve request references, then built-ins, then variables (SPEC §5). */
export function renderRequestTemplate(
  text: string,
  context: TemplateContext,
): RenderResult {
  const now = context.now ?? Date.now();
  const random = context.random ?? Math.random;

  return substitute(text, (name) => {
    const fromRequest = resolveRequestReference(name, context);
    if (fromRequest !== undefined) return fromRequest;

    const builtIn = resolveBuiltIn(name, now, random);
    if (builtIn !== undefined) return builtIn;

    return Object.prototype.hasOwnProperty.call(context.variables, name)
      ? (context.variables[name] ?? "")
      : undefined;
  });
}

/**
 * Replace every placeholder; `undefined` from the resolver keeps the
 * placeholder verbatim and records its name.
 */
function substitute(
  text: string,
  resolve: (name: string) => string | undefined,
): RenderResult {
  const unknown: string[] = [];
  const seen = new Set<string>();

  const rendered = text.replace(PLACEHOLDER, (placeholder, rawName: string) => {
    const name = rawName.trim();
    const value = resolve(name);
    if (value !== undefined) return value;
    if (!seen.has(name)) {
      seen.add(name);
      unknown.push(name);
    }
    return placeholder;
  });

  return { text: rendered, unknown };
}

function resolveRequestReference(
  name: string,
  context: TemplateContext,
): string | undefined {
  const { request, params } = context;
  if (request === undefined) return undefined;

  if (name === "request.method") return request.method;
  if (name === "request.url") return request.url;
  if (name === "request.path") return new URL(request.url).pathname;
  if (name === "request.body") return rawBody(request.body);

  if (name.startsWith("request.params.")) {
    const key = name.slice("request.params.".length);
    return key !== "" && hasOwn(params, key) ? params[key] : undefined;
  }
  if (name.startsWith("request.query.")) {
    const key = name.slice("request.query.".length);
    if (key === "") return undefined;
    return new URL(request.url).searchParams.get(key) ?? undefined;
  }
  if (name.startsWith("request.headers.")) {
    const key = name.slice("request.headers.".length).toLowerCase();
    return key !== "" && hasOwn(request.headers, key)
      ? request.headers[key]
      : undefined;
  }
  if (name.startsWith("request.cookies.")) {
    const key = name.slice("request.cookies.".length);
    return key !== "" && hasOwn(request.cookies, key)
      ? request.cookies[key]
      : undefined;
  }
  if (name.startsWith("request.body.")) {
    const body = request.body;
    if (body.kind !== "json" && body.kind !== "form") return undefined;
    const path = name.slice("request.body.".length);
    const found = readJsonPath(
      body.kind === "json" ? body.value : body.fields,
      path,
    );
    if (!found.found) return undefined;
    const value = found.values.length === 1 ? found.values[0] : found.values;
    return typeof value === "string" ? value : (JSON.stringify(value) ?? "");
  }

  return undefined;
}

function resolveBuiltIn(
  name: string,
  now: number,
  random: () => number,
): string | undefined {
  switch (name) {
    case "$uuid":
      return crypto.randomUUID();
    case "$timestamp":
      return String(now);
    case "$isoDate":
      return new Date(now).toISOString();
    case "$randomInt":
      return String(randomInt(0, 1000, random));
    case "$randomFloat":
      return String(random());
    case "$randomBoolean":
      return String(random() < 0.5);
  }

  const bounds = /^\$randomInt\s+(-?\d+)\s+(-?\d+)$/.exec(name);
  if (bounds !== null) {
    const first = Number(bounds[1]);
    const second = Number(bounds[2]);
    return String(
      randomInt(Math.min(first, second), Math.max(first, second), random),
    );
  }

  const items = /^\$randomItem\s+(.+)$/.exec(name);
  if (items !== null) {
    const choices = (items[1] ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item !== "");
    if (choices.length === 0) return undefined;
    const index = Math.min(
      choices.length - 1,
      Math.floor(random() * choices.length),
    );
    return choices[index] ?? "";
  }

  return undefined;
}

/** Inclusive integer in `[min, max]`. */
function randomInt(min: number, max: number, random: () => number): number {
  return Math.min(max, min + Math.floor(random() * (max - min + 1)));
}

/** Raw request body text for `{{request.body}}` (SPEC §5). */
function rawBody(body: RequestBody): string {
  switch (body.kind) {
    case "json":
    case "text":
      return body.raw;
    case "form": {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(body.fields)) {
        for (const item of Array.isArray(value) ? value : [value]) {
          params.append(key, item);
        }
      }
      return params.toString();
    }
    case "none":
    case "binary":
      return "";
  }
}

function hasOwn(
  record: Record<string, string> | undefined,
  key: string,
): record is Record<string, string> {
  return (
    record !== undefined && Object.prototype.hasOwnProperty.call(record, key)
  );
}
