import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import type { Endpoint, Variant } from "@/core/model";
import type { ImportResult } from "./types";
import { parsePostman } from "./postman";

function fixture(name: string): string {
  return readFileSync(
    fileURLToPath(new URL(`./__fixtures__/postman/${name}`, import.meta.url)),
    "utf8",
  );
}

async function parseCollection(): Promise<ImportResult> {
  return parsePostman(fixture("collection.json"));
}

function endpointNamed(result: ImportResult, name: string): Endpoint {
  const endpoint = result.endpoints.find((item) => item.name === name);
  if (!endpoint) throw new Error(`No endpoint named "${name}".`);
  return endpoint;
}

function mockResponse(variant: Variant) {
  if (variant.response.kind !== "mock") {
    throw new Error(`Variant "${variant.name}" is not a mock response.`);
  }
  return variant.response;
}

describe("postman importer", () => {
  it("maps nested folders to tags and keeps path params and variables", async () => {
    const result = await parseCollection();

    expect(result.groupName).toBe("Payments API");
    expect(result.endpoints).toHaveLength(3);

    const user = endpointNamed(result, "Get user");
    expect(user.method).toBe("GET");
    expect(user.url).toBe("{{baseUrl}}/users/:id");
    expect(user.tags).toEqual(["Users", "Admin"]);

    expect(
      result.variables.map(({ key, value, enabled }) => ({
        key,
        value,
        enabled,
      })),
    ).toEqual([
      { key: "baseUrl", value: "https://api.example.com", enabled: true },
      { key: "token", value: "secret", enabled: true },
    ]);
  });

  it("maps saved examples to variants with status, headers and body types", async () => {
    const result = await parseCollection();
    const user = endpointNamed(result, "Get user");

    expect(user.variants.map((variant) => variant.name)).toEqual([
      "Found",
      "Missing",
    ]);
    expect(user.activeVariantId).toBe(user.variants[0]?.id);

    const found = mockResponse(user.variants[0] as Variant);
    expect(found.status).toBe(200);
    expect(found.statusText).toBe("OK");
    expect(found.body).toEqual({
      type: "json",
      content: '{"id":1,"name":"Ada"}',
    });

    const missing = mockResponse(user.variants[1] as Variant);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({
      type: "xml",
      content: "<error><message>Missing</message></error>",
    });
  });

  it("drops disabled headers from examples", async () => {
    const result = await parseCollection();
    const user = endpointNamed(result, "Get user");
    const found = mockResponse(user.variants[0] as Variant);

    expect(found.headers.map((header) => header.key)).toEqual(["Content-Type"]);
    expect(found.headers[0]?.enabled).toBe(true);
  });

  it("gives requests without examples one 200 variant", async () => {
    const result = await parseCollection();
    const create = endpointNamed(result, "Create user");

    expect(create.method).toBe("POST");
    expect(create.variants).toHaveLength(1);
    const variant = create.variants[0] as Variant;
    expect(variant.name).toBe("200 OK");
    expect(mockResponse(variant)).toMatchObject({
      status: 200,
      statusText: "OK",
      body: { type: "json", content: "{}" },
    });
  });

  it("accepts a url as a string or an object with raw or its parts", async () => {
    const result = await parseCollection();

    expect(endpointNamed(result, "Create user").url).toBe("{{baseUrl}}/users");
    expect(endpointNamed(result, "Get user").url).toBe("{{baseUrl}}/users/:id");
    expect(endpointNamed(result, "Health").url).toBe(
      "https://status.example.com/health",
    );
  });

  it("imports a Postman environment as one environment", async () => {
    const result = await parsePostman(fixture("environment.json"));

    expect(result.endpoints).toEqual([]);
    expect(result.environments).toHaveLength(1);
    const environment = result.environments[0];
    expect(environment?.name).toBe("Local");
    expect(
      environment?.variables.map(({ key, value, enabled }) => ({
        key,
        value,
        enabled,
      })),
    ).toEqual([
      { key: "baseUrl", value: "http://localhost:3000", enabled: true },
      { key: "token", value: "dev-token", enabled: false },
    ]);
  });

  it("rejects Collection v2.0 with a clear error", async () => {
    const text = JSON.stringify({
      info: {
        name: "Old",
        schema:
          "https://schema.getpostman.com/json/collection/v2.0.0/collection.json",
      },
      item: [],
    });

    await expect(parsePostman(text)).rejects.toThrow(
      /Postman Collection v2\.0 is not supported/,
    );
  });

  it("rejects unknown or missing collection schemas", async () => {
    const unknown = JSON.stringify({
      info: {
        name: "Future",
        schema:
          "https://schema.getpostman.com/json/collection/v3.0.0/collection.json",
      },
      item: [],
    });
    await expect(parsePostman(unknown)).rejects.toThrow(
      /Unsupported Postman collection schema/,
    );

    const missing = JSON.stringify({ info: { name: "No schema" }, item: [] });
    await expect(parsePostman(missing)).rejects.toThrow(
      /no Postman collection schema/,
    );
  });
});
