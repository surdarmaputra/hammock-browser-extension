import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { Body, Endpoint, Variant } from "@/core/model";
import type { ImportResult } from "./types";
import { parseOpenApi } from "./openapi";

function fixture(name: string): string {
  return readFileSync(
    new URL(`./__fixtures__/openapi/${name}`, import.meta.url),
    "utf8",
  );
}

function findEndpoint(
  result: ImportResult,
  method: string,
  url: string,
): Endpoint {
  const endpoint = result.endpoints.find(
    (candidate) => candidate.method === method && candidate.url === url,
  );
  if (!endpoint) {
    throw new Error(
      `Missing ${method} ${url}; got ${result.endpoints.map((candidate) => `${candidate.method} ${candidate.url}`).join(", ")}`,
    );
  }
  return endpoint;
}

function mockResponse(variant: Variant) {
  if (variant.response.kind !== "mock") {
    throw new Error(`Variant "${variant.name}" is not a mock response`);
  }
  return variant.response;
}

function bodyContent(body: Body): string {
  return body.type === "binary" || body.type === "empty" ? "" : body.content;
}

function variantByName(endpoint: Endpoint, name: string): Variant {
  const variant = endpoint.variants.find(
    (candidate) => candidate.name === name,
  );
  if (!variant) {
    throw new Error(
      `Missing variant "${name}"; got ${endpoint.variants.map((candidate) => candidate.name).join(", ")}`,
    );
  }
  return variant;
}

describe("parseOpenApi", () => {
  it("maps an OpenAPI 3.0 YAML document to endpoints and environments", async () => {
    const result = await parseOpenApi(fixture("petstore-3.0.yaml"));

    expect(result.groupName).toBe("Pet Store");
    expect(result.environments).toHaveLength(1);
    expect(result.environments[0]?.name).toBe("petstore.example.com");
    expect(result.environments[0]?.variables).toEqual([
      expect.objectContaining({
        key: "baseUrl",
        value: "https://petstore.example.com/v1",
      }),
    ]);

    const endpoint = findEndpoint(result, "GET", "{{baseUrl}}/pets/:petId");
    expect(endpoint.name).toBe("Find pet by id");
    expect(endpoint.tags).toEqual(["pets"]);
    expect(endpoint.variants.map((variant) => variant.name)).toEqual([
      "200",
      "404",
      "500",
    ]);

    expect(
      JSON.parse(
        bodyContent(mockResponse(variantByName(endpoint, "200")).body),
      ),
    ).toEqual({ id: 7, name: "doggie" });
    expect(
      JSON.parse(
        bodyContent(mockResponse(variantByName(endpoint, "404")).body),
      ),
    ).toEqual({ message: "string" });
    expect(mockResponse(variantByName(endpoint, "500")).status).toBe(500);
  });

  it("creates one variant per named example in an OpenAPI 3.1 document", async () => {
    const result = await parseOpenApi(fixture("examples-3.1.json"));

    const endpoint = findEndpoint(result, "GET", "{{baseUrl}}/users/:id");
    expect(endpoint.name).toBe("getUser");
    expect(endpoint.variants.map((variant) => variant.name)).toEqual([
      "200 User found",
      "200 empty",
      "404",
      "500",
    ]);

    expect(
      JSON.parse(
        bodyContent(
          mockResponse(variantByName(endpoint, "200 User found")).body,
        ),
      ),
    ).toEqual({ id: "u1", name: "Ada" });
    expect(
      JSON.parse(
        bodyContent(mockResponse(variantByName(endpoint, "200 empty")).body),
      ),
    ).toEqual({ id: "" });
    expect(
      JSON.parse(
        bodyContent(mockResponse(variantByName(endpoint, "404")).body),
      ),
    ).toEqual({ error: "not found" });
    expect(mockResponse(variantByName(endpoint, "500")).status).toBe(500);
  });

  it("upgrades Swagger 2.0 host, basePath and examples", async () => {
    const result = await parseOpenApi(fixture("swagger-2.0.yaml"));

    expect(result.groupName).toBe("Legacy Pets");
    expect(result.environments).toHaveLength(1);
    expect(result.environments[0]?.variables).toEqual([
      expect.objectContaining({
        key: "baseUrl",
        value: "https://legacy.example.com/v2",
      }),
    ]);

    const endpoint = findEndpoint(result, "GET", "{{baseUrl}}/pets/:petId");
    expect(endpoint.name).toBe("Find pet");

    const success = variantByName(endpoint, "200");
    expect(JSON.parse(bodyContent(mockResponse(success).body))).toEqual({
      id: 7,
      name: "doggie",
    });

    expect(mockResponse(variantByName(endpoint, "400")).body.type).toBe(
      "empty",
    );
  });

  it("substitutes server variables with their defaults", async () => {
    const result = await parseOpenApi(fixture("server-variables.yaml"));

    expect(result.environments.map((environment) => environment.name)).toEqual([
      "Staging",
      "prod.example.com",
    ]);
    expect(
      result.environments.map((environment) => environment.variables[0]?.value),
    ).toEqual([
      "https://staging.example.com/v1",
      "https://prod.example.com/v1",
    ]);
    findEndpoint(result, "GET", "{{baseUrl}}/health");
  });

  it("warns and truncates a circular schema instead of failing", async () => {
    const result = await parseOpenApi(fixture("circular.yaml"));

    expect(result.warnings).toContain(
      'Circular $ref in "#/components/schemas/Node"; its sample is truncated.',
    );

    const endpoint = findEndpoint(result, "GET", "/nodes");
    const body = mockResponse(variantByName(endpoint, "200")).body;
    const sample = JSON.parse(bodyContent(body)) as {
      child: unknown;
    };
    expect(sample.child).toBeTypeOf("object");
  });

  it("keeps path-only URLs when the document has no servers", async () => {
    const result = await parseOpenApi(`
swagger: "2.0"
info: { title: No Host, version: "1" }
paths:
  /health:
    get:
      responses:
        "200": { description: ok }
`);

    expect(result.environments).toEqual([]);
    const endpoint = findEndpoint(result, "GET", "/health");
    expect(mockResponse(endpoint.variants[0]!).body.type).toBe("empty");
  });

  it("warns about a server variable without a default", async () => {
    const result = await parseOpenApi(`
openapi: 3.0.3
info: { title: Missing Default, version: "1" }
servers:
  - url: https://{region}.example.com
paths: {}
`);

    expect(result.warnings).toContain(
      'Server variable "region" has no default; "{region}" is kept.',
    );
    expect(result.environments[0]?.variables[0]?.value).toBe(
      "https://{region}.example.com",
    );
  });

  it("rejects text that is not an OpenAPI or Swagger definition", async () => {
    await expect(parseOpenApi("hello: world")).rejects.toThrow(
      "not an OpenAPI 3.x or Swagger 2.0 definition",
    );
    await expect(parseOpenApi("openapi: [")).rejects.toThrow(
      "not valid YAML or JSON",
    );
  });
});
