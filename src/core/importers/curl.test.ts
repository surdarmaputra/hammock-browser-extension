import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { Endpoint, VariantResponse } from "@/core/model";
import {
  applyCapturedResponse,
  curlBodySuggestion,
  curlFetchRequest,
  parseCurl,
  withBodyCondition,
} from "./curl";

function fixture(name: string): string {
  return readFileSync(
    new URL(`./__fixtures__/curl/${name}`, import.meta.url),
    "utf8",
  );
}

function mockResponse(
  endpoint: Endpoint,
): Extract<VariantResponse, { kind: "mock" }> {
  const response = endpoint.variants[0]!.response;
  if (response.kind !== "mock") throw new Error("Expected a mock response");
  return response;
}

describe("parseCurl", () => {
  it("imports a Chrome GET as {{baseUrl}}, an environment and a 200 variant", async () => {
    const result = await parseCurl(fixture("chrome-get.txt"));

    expect(result.groupName).toBe("api.example.com");
    expect(result.warnings).toEqual([]);
    expect(result.variables).toEqual([]);

    const [endpoint] = result.endpoints;
    expect(endpoint).toMatchObject({
      method: "GET",
      url: "{{baseUrl}}/v1/users?page=2&limit=20",
      urlMatch: "path",
      enabled: true,
      variants: [expect.objectContaining({ name: "200 OK", conditions: null })],
    });
    expect(mockResponse(endpoint!)).toMatchObject({
      status: 200,
      body: { type: "json", content: "{}" },
    });

    expect(result.environments).toEqual([
      expect.objectContaining({
        name: "api.example.com",
        variables: [
          expect.objectContaining({
            key: "baseUrl",
            value: "https://api.example.com",
            enabled: true,
          }),
        ],
      }),
    ]);
  });

  it("keeps Firefox headers for capture but drops browser-owned ones", async () => {
    const result = await parseCurl(fixture("firefox-get.txt"));
    expect(result.endpoints[0]!.url).toBe(
      "{{baseUrl}}/v1/users?page=2&limit=20",
    );

    const request = curlFetchRequest(fixture("firefox-get.txt"));
    expect(request.headers.Accept).toBe("application/json");
    expect(request.headers["User-Agent"]).toBeUndefined();
    expect(request.headers.Cookie).toBeUndefined();
    expect(request.headers.Connection).toBeUndefined();
    expect(request.headers["Sec-Fetch-Dest"]).toBeUndefined();
  });

  it("imports a POST JSON body with Chrome $'...' quoting", async () => {
    const text = fixture("chrome-post-json.txt");
    const result = await parseCurl(text);
    const endpoint = result.endpoints[0]!;

    expect(endpoint.method).toBe("POST");
    expect(endpoint.url).toBe("{{baseUrl}}/v1/users");

    const request = curlFetchRequest(text);
    expect(request.body).toBe(
      '{"name":"Ada","note":"It\'s ready","lines":"a\\nb","admin":true,"age":36,"tags":["math"]}',
    );
    expect(request.headers["content-type"]).toBe("application/json");

    const condition = curlBodySuggestion(text);
    expect(
      condition?.items.map((item) =>
        "key" in item ? [item.key, item.value] : null,
      ),
    ).toEqual([
      ["name", "Ada"],
      ["note", "It's ready"],
      ["lines", "a\nb"],
      ["admin", "true"],
      ["age", "36"],
    ]);
  });

  it("preserves an urlencoded body and suggests no JSON condition", async () => {
    const text = fixture("chrome-post-form.txt");
    const result = await parseCurl(text);

    expect(result.endpoints[0]!.method).toBe("POST");
    expect(curlFetchRequest(text).body).toBe(
      "email=ada%40example.com&password=s3cret",
    );
    expect(curlBodySuggestion(text)).toBeNull();
  });

  it("-G moves data into the query and sends no body", async () => {
    const text = fixture("chrome-get-data.txt");
    const result = await parseCurl(text);

    expect(result.endpoints[0]).toMatchObject({
      method: "GET",
      url: "{{baseUrl}}/v1/search?q=hello%20world&page=2",
    });
    expect(curlFetchRequest(text).body).toBeNull();
  });

  it("-u becomes a Basic authorization header for capture", async () => {
    const request = curlFetchRequest(fixture("chrome-basic-auth.txt"));
    expect(request.headers.Authorization).toBe("Basic YWRhOnNlY3JldA==");
    // A mock endpoint carries no request headers of its own.
    const result = await parseCurl(fixture("chrome-basic-auth.txt"));
    expect(result.endpoints[0]!.url).toBe("{{baseUrl}}/v1/me");
  });

  it("warns about unknown options instead of failing", async () => {
    const result = await parseCurl(
      "curl 'https://api.example.com/v1/ping' --frobnicate -H 'accept: */*'",
    );

    expect(result.warnings).toEqual([
      "Unsupported option `--frobnicate` ignored.",
    ]);
    expect(result.endpoints[0]!.url).toBe("{{baseUrl}}/v1/ping");
  });

  it("rejects text that is not a single cURL command", async () => {
    await expect(parseCurl("wget https://example.com")).rejects.toThrow(
      "The text is not a cURL command.",
    );
    await expect(parseCurl("curl")).rejects.toThrow(
      "The command does not contain a URL.",
    );
    await expect(parseCurl("curl example.com/api")).rejects.toThrow(
      "The command does not contain an absolute URL.",
    );
    await expect(parseCurl("curl ftp://example.com/file")).rejects.toThrow(
      "Only http(s) URLs can be imported.",
    );
  });
});

describe("captured responses", () => {
  it("uses the observed status, headers and body for the active variant", async () => {
    const result = await parseCurl(fixture("chrome-get.txt"));
    const captured = applyCapturedResponse(result, {
      status: 404,
      statusText: "Not Found",
      headers: [
        { key: "content-type", value: "application/problem+json" },
        { key: "content-length", value: "21" },
        { key: "x-request-id", value: "abc" },
      ],
      body: '{"error":"missing"}',
      contentType: "application/problem+json",
    });

    const variant = captured.endpoints[0]!.variants[0]!;
    expect(variant.name).toBe("404 Not Found");
    expect(variant.response).toMatchObject({
      kind: "mock",
      status: 404,
      statusText: "Not Found",
      headers: [
        expect.objectContaining({
          key: "content-type",
          value: "application/problem+json",
          enabled: true,
        }),
        expect.objectContaining({ key: "x-request-id", value: "abc" }),
      ],
      body: { type: "json", content: '{"error":"missing"}' },
    });
  });

  it("maps an empty body to the empty body type", async () => {
    const result = await parseCurl(fixture("chrome-get.txt"));
    const captured = applyCapturedResponse(result, {
      status: 204,
      statusText: "",
      headers: [],
      body: "",
      contentType: null,
    });

    const variant = captured.endpoints[0]!.variants[0]!;
    expect(variant.name).toBe("204");
    expect(variant.response).toMatchObject({
      status: 204,
      body: { type: "empty" },
    });
  });
});

describe("body condition suggestion", () => {
  it("stays off unless the dialog applies it", async () => {
    const text = fixture("chrome-post-json.txt");
    const result = await parseCurl(text);
    expect(result.endpoints[0]!.variants[0]!.conditions).toBeNull();

    const condition = curlBodySuggestion(text);
    expect(condition).not.toBeNull();
    const conditioned = withBodyCondition(result, condition!);
    expect(conditioned.endpoints[0]!.variants[0]!.conditions).toBe(condition);
    expect(result.endpoints[0]!.variants[0]!.conditions).toBeNull();
  });
});
