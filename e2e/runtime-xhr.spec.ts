import type { BrowserContext, Page, Worker } from "@playwright/test";
import { expect, test } from "./fixtures";

// The evaluate callbacks below run inside the extension service worker, where
// the `chrome` global exists at runtime; this is their compile-time shape.
declare const chrome: {
  storage: { local: { set(items: Record<string, unknown>): Promise<void> } };
  scripting: {
    getRegisteredContentScripts(): Promise<
      { id: string; matches?: string[] }[]
    >;
  };
};

interface XhrPayload {
  outcome: string;
  events: string[];
  afterOpen: { responseType: string; timeout: number };
  readyState: number;
  status: number;
  statusText: string;
  responseURL: string;
  allHeaders: string;
  header: string | null;
  text?: string;
  json?: unknown;
  bytes?: number[];
  blob?: { type: string; text: string } | null;
  documentText?: string | null;
}

interface XhrOptions {
  method?: string;
  url?: string;
  responseType?: XMLHttpRequestResponseType;
  timeout?: number;
  headers?: Record<string, string>;
  body?: string;
  abortAfterMs?: number;
  beforeOpen?: {
    responseType?: XMLHttpRequestResponseType;
    timeout?: number;
  };
}

const PAGE_PATH = "/api/users";

function makeState() {
  return {
    schemaVersion: 1,
    settings: { enabled: true, logLevel: "hits" },
    globalVariables: [],
    groups: [
      {
        id: "group-1",
        name: "Local",
        enabled: true,
        sites: ["http://localhost/*"],
        variables: [],
        environments: [],
        activeEnvironmentId: null,
        endpoints: [
          {
            id: "endpoint-users-get",
            name: "Users GET",
            enabled: true,
            method: "GET",
            url: PAGE_PATH,
            urlMatch: "path",
            tags: [],
            selection: "active",
            activeVariantId: "variant-get",
            variants: [
              mockVariant("variant-get", {
                type: "json",
                content: '{"mocked":true,"variant":"get"}',
              }),
            ],
          },
          {
            id: "endpoint-users-post",
            name: "Users POST",
            enabled: true,
            method: "POST",
            url: PAGE_PATH,
            urlMatch: "path",
            tags: [],
            selection: "active",
            activeVariantId: "variant-post",
            variants: [
              mockVariant("variant-post", {
                type: "json",
                content: '{"mocked":true,"variant":"post"}',
              }),
            ],
          },
          {
            id: "endpoint-html",
            name: "HTML",
            enabled: true,
            method: "GET",
            url: "/api/html",
            urlMatch: "path",
            tags: [],
            selection: "active",
            activeVariantId: "variant-html",
            variants: [
              mockVariant("variant-html", {
                type: "html",
                content: "<h1>Hammock</h1>",
              }),
            ],
          },
          {
            id: "endpoint-slow",
            name: "Slow",
            enabled: true,
            method: "GET",
            url: "/api/slow",
            urlMatch: "path",
            tags: [],
            selection: "active",
            activeVariantId: "variant-slow",
            variants: [
              mockVariant(
                "variant-slow",
                { type: "json", content: '{"mocked":true,"variant":"slow"}' },
                { mode: "fixed", ms: 400 },
              ),
            ],
          },
          {
            id: "endpoint-timeout",
            name: "Timeout",
            enabled: true,
            method: "GET",
            url: "/api/timeout",
            urlMatch: "path",
            tags: [],
            selection: "active",
            activeVariantId: "variant-timeout",
            variants: [
              {
                id: "variant-timeout",
                name: "Timeout",
                conditions: null,
                response: {
                  kind: "failure",
                  failure: "timeout",
                  delay: { mode: "none" },
                },
              },
            ],
          },
          {
            id: "endpoint-passthrough",
            name: "Passthrough",
            enabled: true,
            method: "POST",
            url: "/api/passthrough",
            urlMatch: "path",
            tags: [],
            selection: "active",
            activeVariantId: "variant-passthrough",
            variants: [
              {
                id: "variant-passthrough",
                name: "Passthrough",
                conditions: null,
                response: {
                  kind: "passthrough",
                  delay: { mode: "none" },
                },
              },
            ],
          },
        ],
        createdAt: 0,
        updatedAt: 0,
      },
    ],
  };
}

function mockVariant(
  id: string,
  body: { type: "json" | "html"; content: string },
  delay: { mode: "none" } | { mode: "fixed"; ms: number } = { mode: "none" },
) {
  return {
    id,
    name: id,
    conditions: null,
    response: {
      kind: "mock",
      status: 200,
      statusText: "",
      headers: [
        { id: `${id}-header`, key: "x-hammock", value: id, enabled: true },
      ],
      body,
      delay,
    },
  };
}

function workerFor(context: BrowserContext): Worker {
  const worker = context.serviceWorkers()[0];
  if (!worker) throw new Error("extension service worker is not running");
  return worker;
}

async function seed(context: BrowserContext, state: unknown): Promise<void> {
  await workerFor(context).evaluate(
    (value) => chrome.storage.local.set({ "hammock:state": value }),
    state,
  );
}

async function registeredSites(context: BrowserContext): Promise<string[]> {
  return workerFor(context).evaluate(async () => {
    const scripts = await chrome.scripting.getRegisteredContentScripts();
    return scripts
      .filter((script) => script.id.startsWith("hammock-"))
      .flatMap((script) => script.matches ?? []);
  });
}

async function request(page: Page, options: XhrOptions): Promise<XhrPayload> {
  return page.evaluate((opts) => {
    const pageWindow = window as unknown as {
      xhrRequest(options: unknown): Promise<XhrPayload>;
    };
    return pageWindow.xhrRequest(opts);
  }, options);
}

async function openCoveredPage(
  context: BrowserContext,
  extensionId: string,
): Promise<Page> {
  await extensionId;
  await seed(context, makeState());
  await expect
    .poll(() => registeredSites(context))
    .toContain("http://localhost/*");

  const page = await context.newPage();
  await page.goto("/xhr.html");
  return page;
}

test("mock emulates the SPEC event order, headers and responseURL", async ({
  context,
  extensionId,
}) => {
  const page = await openCoveredPage(context, extensionId);

  const payload = await request(page, { url: PAGE_PATH });
  expect(payload.outcome).toBe("load");
  expect(payload.events).toEqual([
    "readystatechange:2",
    "readystatechange:3",
    "progress",
    "readystatechange:4",
    "load",
    "loadend",
  ]);
  expect(payload.readyState).toBe(4);
  expect(payload.status).toBe(200);
  expect(payload.statusText).toBe("OK");
  expect(payload.responseURL).toBe("http://localhost:4317/api/users");
  expect(payload.header).toBe("variant-get");
  expect(JSON.parse(payload.text ?? "")).toEqual({
    mocked: true,
    variant: "get",
  });

  expect(payload.allHeaders.endsWith("\r\n")).toBe(true);
  const headerLines = payload.allHeaders.trimEnd().split("\r\n");
  expect(headerLines).toContain("x-hammock: variant-get");
  expect(headerLines).toContain("content-type: application/json");
  for (const line of headerLines) {
    expect(line).toMatch(/^[a-z0-9-]+: .+$/);
  }

  // The request issued from <head> at load must be mocked as well.
  await expect(page.locator("#head-result")).toContainText('"variant":"get"');
});

test("upload events precede the response events when a body is sent", async ({
  context,
  extensionId,
}) => {
  const page = await openCoveredPage(context, extensionId);

  const payload = await request(page, {
    method: "POST",
    url: PAGE_PATH,
    headers: { "content-type": "application/json" },
    body: '{"name":"Ada"}',
  });

  expect(payload.events).toEqual([
    "upload.loadstart",
    "upload.progress",
    "upload.load",
    "upload.loadend",
    "readystatechange:2",
    "readystatechange:3",
    "progress",
    "readystatechange:4",
    "load",
    "loadend",
  ]);
  expect(payload.header).toBe("variant-post");
  expect(JSON.parse(payload.text ?? "")).toEqual({
    mocked: true,
    variant: "post",
  });
});

test("responseType json, arraybuffer, blob and document", async ({
  context,
  extensionId,
}) => {
  const page = await openCoveredPage(context, extensionId);

  const json = await request(page, { url: PAGE_PATH, responseType: "json" });
  expect(json.json).toEqual({ mocked: true, variant: "get" });

  const arraybuffer = await request(page, {
    url: PAGE_PATH,
    responseType: "arraybuffer",
  });
  expect(
    JSON.parse(Buffer.from(arraybuffer.bytes ?? []).toString("utf8")),
  ).toEqual({ mocked: true, variant: "get" });

  const blob = await request(page, { url: PAGE_PATH, responseType: "blob" });
  expect(blob.blob?.type).toBe("application/json");
  expect(JSON.parse(blob.blob?.text ?? "")).toEqual({
    mocked: true,
    variant: "get",
  });

  const document = await request(page, {
    url: "/api/html",
    responseType: "document",
  });
  expect(document.documentText).toBe("Hammock");
});

test("responseType and timeout set before open are honoured", async ({
  context,
  extensionId,
}) => {
  const page = await openCoveredPage(context, extensionId);

  const json = await request(page, {
    url: PAGE_PATH,
    beforeOpen: { responseType: "json" },
  });
  expect(json.afterOpen).toEqual({ responseType: "json", timeout: 0 });
  expect(json.json).toEqual({ mocked: true, variant: "get" });

  const timeout = await request(page, {
    url: "/api/timeout",
    beforeOpen: { timeout: 100 },
  });
  expect(timeout.afterOpen).toEqual({ responseType: "", timeout: 100 });
  expect(timeout.outcome).toBe("timeout");
  expect(timeout.status).toBe(0);
});

test("failure timeout fires timeout when xhr.timeout is set", async ({
  context,
  extensionId,
}) => {
  const page = await openCoveredPage(context, extensionId);

  const payload = await request(page, { url: "/api/timeout", timeout: 100 });
  expect(payload.outcome).toBe("timeout");
  expect(payload.events).toEqual(["readystatechange:4", "timeout", "loadend"]);
  expect(payload.status).toBe(0);
});

test("failure timeout without xhr.timeout stays pending", async ({
  context,
  extensionId,
}) => {
  const page = await openCoveredPage(context, extensionId);

  const payload = await page.evaluate(() => {
    const pageWindow = window as unknown as {
      xhrPending(options: unknown): Promise<{
        events: string[];
        readyState: number;
        status: number;
      }>;
    };
    return pageWindow.xhrPending({
      url: "/api/timeout",
      timeout: 0,
      waitMs: 300,
    });
  });

  expect(payload.events).toEqual([]);
  expect(payload.readyState).toBe(1);
  expect(payload.status).toBe(0);
});

test("abort during the delay fires abort", async ({ context, extensionId }) => {
  const page = await openCoveredPage(context, extensionId);

  const payload = await request(page, {
    url: "/api/slow",
    abortAfterMs: 50,
  });
  expect(payload.outcome).toBe("abort");
  expect(payload.events).toEqual(["readystatechange:4", "abort", "loadend"]);
  expect(payload.readyState).toBe(0);
});

test("unmatched request reaches the real network", async ({
  context,
  extensionId,
}) => {
  const page = await openCoveredPage(context, extensionId);

  const payload = await request(page, { url: "/api/missing" });
  expect(payload.outcome).toBe("load");
  expect(payload.status).toBe(200);
  expect(JSON.parse(payload.text ?? "")).toEqual({
    real: true,
    method: "GET",
    path: "/api/missing",
  });
});

test("passthrough variant uses the real implementation untouched", async ({
  context,
  extensionId,
}) => {
  const page = await openCoveredPage(context, extensionId);

  const payload = await request(page, {
    method: "POST",
    url: "/api/passthrough",
    headers: { "content-type": "application/json" },
    body: '{"name":"Ada"}',
  });
  expect(payload.status).toBe(200);
  expect(JSON.parse(payload.text ?? "")).toEqual({
    real: true,
    method: "POST",
    path: "/api/passthrough",
  });
});

test("axios GET and POST receive mocks", async ({ context, extensionId }) => {
  const page = await openCoveredPage(context, extensionId);

  const get = await page.evaluate(() => {
    const pageWindow = window as unknown as {
      axiosGet(url: string): Promise<{
        status: number;
        data: unknown;
        header: string;
      }>;
    };
    return pageWindow.axiosGet("/api/users");
  });
  expect(get).toEqual({
    status: 200,
    data: { mocked: true, variant: "get" },
    header: "variant-get",
  });

  const post = await page.evaluate(() => {
    const pageWindow = window as unknown as {
      axiosPost(
        url: string,
        body: unknown,
      ): Promise<{ status: number; data: unknown; header: string }>;
    };
    return pageWindow.axiosPost("/api/users", { name: "Ada" });
  });
  expect(post).toEqual({
    status: 200,
    data: { mocked: true, variant: "post" },
    header: "variant-post",
  });
});
