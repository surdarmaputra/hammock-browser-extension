import { parseCurl } from "@/core/importers/curl";
import { parseHammock } from "@/core/importers/hammock";
import { parseHar } from "@/core/importers/har";
import { parseOpenApi } from "@/core/importers/openapi";
import { parsePostman } from "@/core/importers/postman";
import type { ImportResult } from "@/core/importers/types";

export type ImporterId = "hammock" | "curl" | "postman" | "openapi" | "har";
export type ImportSource = "file" | "paste" | "url";

export interface Importer {
  id: ImporterId;
  label: string;
  /** Where this importer accepts its text from. */
  sources: ImportSource[];
  /** The `<input accept>` value for the file source. */
  fileAccept: string;
  /** Placeholder for the paste source. */
  pastePlaceholder: string;
  parse(text: string): Promise<ImportResult>;
}

/**
 * Importers available in the dialog. A later importer adds one entry here;
 * the dialog renders whatever is registered.
 */
export const importers: Partial<Record<ImporterId, Importer>> = {
  hammock: {
    id: "hammock",
    label: "Hammock JSON",
    sources: ["file", "paste", "url"],
    fileAccept: ".json,application/json",
    pastePlaceholder: "Paste a Hammock JSON export",
    parse: parseHammock,
  },
  har: {
    id: "har",
    label: "HAR (DevTools)",
    sources: ["file", "paste", "url"],
    fileAccept: ".har,.json,application/json",
    pastePlaceholder: "Paste a HAR file",
    parse: parseHar,
  },
  curl: {
    id: "curl",
    label: "cURL",
    sources: ["paste"],
    fileAccept: "",
    pastePlaceholder: "Paste a cURL command",
    parse: parseCurl,
  },
  openapi: {
    id: "openapi",
    label: "OpenAPI / Swagger",
    sources: ["file", "paste", "url"],
    fileAccept:
      ".yaml,.yml,.json,application/yaml,application/x-yaml,text/yaml,application/json",
    pastePlaceholder: "Paste an OpenAPI or Swagger definition (YAML or JSON)",
    parse: parseOpenApi,
  },
  postman: {
    id: "postman",
    label: "Postman Collection",
    sources: ["file", "paste", "url"],
    fileAccept: ".json,application/json",
    pastePlaceholder: "Paste a Postman collection",
    parse: parsePostman,
  },
};

export const importerIds = Object.keys(importers) as ImporterId[];
