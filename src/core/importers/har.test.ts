import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { Body } from "@/core/model";
import { MAX_BODY_BYTES, parseHar } from "./har";

function fixture(name: string): string {
  return readFileSync(
    new URL(`./__fixtures__/har/${name}`, import.meta.url),
    "utf8",
  );
}

interface HarEntryInit {
  resourceType?: string;
  method?: string;
  url: string;
  status?: number;
  statusText?: string;
  mimeType?: string;
  body?: string;
  encoding?: string;
  size?: number;
  headers?: { name: string; value: string }[];
}

function entry(init: HarEntryInit): Record<string, unknown> {
  return {
    ...(init.resourceType ? { _resourceType: init.resourceType } : {}),
    request: { method: init.method ?? "GET", url: init.url, headers: [] },
    response: {
      status: init.status ?? 200,
      statusText: init.statusText ?? "OK",
      headers: init.headers ?? [],
      content: {
        ...(init.size !== undefined ? { size: init.size } : {}),
        ...(init.mimeType ? { mimeType: init.mimeType } : {}),
        ...(init.encoding ? { encoding: init.encoding } : {}),
        ...(init.body !== undefined ? { text: init.body } : {}),
      },
    },
  };
}

function archive(entries: Record<string, unknown>[]): string {
  return JSON.stringify({ log: { version: "1.2", entries } });
}

describe("parseHar", () => {
  it("turns XHR and fetch calls into endpoints grouped by method and path", async () => {
    const result = await parseHar(fixture("chrome-mixed.har"));

    expect(result.groupName).toBe("api.example.com");
    expect(result.variables).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.environments).toEqual([
      {
        id: expect.any(String),
        name: "api.example.com",
        variables: [
          {
            id: expect.any(String),
            key: "baseUrl",
            value: "https://api.example.com",
            enabled: true,
          },
        ],
      },
    ]);

    const endpoints = result.endpoints.map((endpoint) => ({
      name: endpoint.name,
      method: endpoint.method,
      url: endpoint.url,
      activeVariant: endpoint.variants.find(
        (variant) => variant.id === endpoint.activeVariantId,
      )?.name,
      variants: endpoint.variants.map((variant) => ({
        name: variant.name,
        response: variant.response,
      })),
    }));

    expect(endpoints.map((endpoint) => endpoint.url)).toEqual([
      "{{baseUrl}}/api/users",
      "{{baseUrl}}/api/orders",
      "{{baseUrl}}/api/health",
    ]);

    const users = result.endpoints[0]!;
    expect(users.name).toBe("GET /api/users");
    expect(users.method).toBe("GET");
    expect(users.activeVariantId).toBe(users.variants[0]!.id);
    expect(users.variants.map((variant) => variant.name)).toEqual([
      "200 OK",
      "200 OK (2)",
      "500 Internal Server Error",
    ]);

    const bodies = users.variants.map((variant) =>
      variant.response.kind === "mock" ? variant.response.body : null,
    ) as Body[];
    expect(bodies).toEqual([
      { type: "json", content: '{"items":[{"id":1}]}' },
      { type: "json", content: '{"items":[]}' },
      { type: "json", content: '{"error":"boom"}' },
    ]);

    const headers = users.variants.map((variant) =>
      variant.response.kind === "mock"
        ? variant.response.headers.map((header) => header.key)
        : [],
    );
    expect(headers[0]).toEqual(["content-type", "x-cache"]);
    expect(headers[1]).toEqual(["content-type"]);
  });

  it("drops duplicate responses but keeps distinct ones with the same status", async () => {
    const result = await parseHar(fixture("chrome-mixed.har"));
    const users = result.endpoints.find(
      (endpoint) => endpoint.url === "{{baseUrl}}/api/users",
    )!;

    expect(users.variants).toHaveLength(3);
  });

  it("skips states recorded without a response", async () => {
    const result = await parseHar(
      archive([
        entry({
          resourceType: "xhr",
          url: "https://api.example.com/api/flaky",
          status: 0,
          statusText: "",
          mimeType: "application/json",
          body: '{"error":"network"}',
        }),
        entry({
          resourceType: "xhr",
          url: "https://api.example.com/api/ok",
          mimeType: "application/json",
          body: "{}",
        }),
      ]),
    );

    expect(result.endpoints.map((endpoint) => endpoint.url)).toEqual([
      "{{baseUrl}}/api/ok",
    ]);
    expect(result.warnings).toEqual([
      "Skipped 1 request that received no response.",
    ]);
  });

  it("skips a body over 1 MB and leaves the variant empty", async () => {
    const result = await parseHar(
      archive([
        entry({
          resourceType: "xhr",
          url: "https://api.example.com/api/report",
          mimeType: "text/plain",
          body: "x".repeat(MAX_BODY_BYTES + 1),
        }),
      ]),
    );

    const variant = result.endpoints[0]!.variants[0]!;
    expect(variant.response).toMatchObject({
      kind: "mock",
      body: { type: "empty" },
    });
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain("https://api.example.com/api/report");
    expect(result.warnings[0]).toContain("over 1 MB");
  });

  it("keeps requests from another origin as absolute URLs", async () => {
    const result = await parseHar(
      archive([
        entry({
          resourceType: "fetch",
          url: "https://api.example.com/api/users",
          mimeType: "application/json",
          body: "{}",
        }),
        entry({
          resourceType: "fetch",
          url: "https://api.example.com/api/orders",
          mimeType: "application/json",
          body: "{}",
        }),
        entry({
          resourceType: "xhr",
          url: "https://status.example.net/health",
          mimeType: "application/json",
          body: '{"ok":true}',
        }),
      ]),
    );

    expect(result.endpoints.map((endpoint) => endpoint.url)).toEqual([
      "{{baseUrl}}/api/users",
      "{{baseUrl}}/api/orders",
      "https://status.example.net/health",
    ]);
    expect(result.warnings).toEqual([
      "{{baseUrl}} is https://api.example.com; 1 request from https://status.example.net keep absolute URLs.",
    ]);
  });

  it("rejects a file that is not a HAR archive", async () => {
    await expect(parseHar("not json")).rejects.toThrow(
      "The file is not valid JSON.",
    );
    await expect(parseHar('{"log":{}}')).rejects.toThrow(
      /not a valid HAR archive/,
    );
  });

  it("rejects an archive without XHR or fetch calls", async () => {
    await expect(
      parseHar(
        archive([
          entry({
            resourceType: "document",
            url: "https://api.example.com/",
            mimeType: "text/html",
            body: "<!doctype html>",
          }),
        ]),
      ),
    ).rejects.toThrow(
      "The HAR file contains no XHR or fetch requests to import.",
    );
  });
});
