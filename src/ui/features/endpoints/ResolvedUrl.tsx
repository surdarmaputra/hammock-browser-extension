import { renderTemplate } from "@/core/template";
import { Notice } from "@/ui/components";

const PLACEHOLDER = /\{\{\s*([^{}]*?)\s*\}\}/g;
const PLACEHOLDER_CHUNK = /^\{\{\s*[^{}]*?\s*\}\}$/;

/** Resolve a URL template the way the compiler does (SPEC §5, variables only). */
export function resolveUrlText(
  url: string,
  urlMatch: "path" | "regex",
  variables: Record<string, string>,
): string {
  return urlMatch === "regex" ? url : renderTemplate(url, variables);
}

/**
 * Resolved URL preview under the URL input. Remaining `{{names}}` are
 * unknown to every scope and stay in the URL as written.
 */
export function ResolvedUrl({
  url,
  urlMatch,
  variables,
}: {
  url: string;
  urlMatch: "path" | "regex";
  variables: Record<string, string>;
}) {
  if (urlMatch === "regex" || url.trim() === "") return null;

  const unknown = [
    ...new Set(
      [...url.matchAll(PLACEHOLDER)]
        .map((match) => match[1]!.trim())
        .filter(
          (name) => !Object.prototype.hasOwnProperty.call(variables, name),
        ),
    ),
  ];
  const resolved = resolveUrlText(url, urlMatch, variables);
  const parts = resolved
    .split(/(\{\{\s*[^{}]*?\s*\}\})/)
    .map((chunk, index) => {
      if (!PLACEHOLDER_CHUNK.test(chunk)) return chunk;
      const name = chunk.replace(PLACEHOLDER, "$1").trim();
      return unknown.includes(name) ? (
        <span key={index} className="text-danger">
          {chunk}
        </span>
      ) : (
        chunk
      );
    });

  return (
    <div className="flex flex-col gap-1">
      <p
        aria-label="Resolved URL"
        className="break-all font-mono text-xs text-muted-foreground"
      >
        {parts}
      </p>
      {unknown.length > 0 ? (
        <Notice tone="danger">
          Unknown {unknown.length === 1 ? "variable" : "variables"}{" "}
          {unknown.map((name) => `{{${name}}}`).join(", ")}.{" "}
          {unknown.length === 1 ? "It stays" : "They stay"} in the URL as
          written.
        </Notice>
      ) : null}
    </div>
  );
}
