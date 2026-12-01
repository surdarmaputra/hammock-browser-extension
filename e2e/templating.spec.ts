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

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
        variables: [
          {
            id: "variable-base",
            key: "baseUrl",
            value: "http://localhost:4317",
            enabled: true,
          },
        ],
        environments: [],
        activeEnvironmentId: null,
        endpoints: [
          {
            id: "endpoint-user",
            name: "User",
            enabled: true,
            method: "POST",
            url: "/api/users/:id",
            urlMatch: "path",
            tags: [],
            selection: "active",
            activeVariantId: "variant-user",
            variants: [
              {
                id: "variant-user",
                name: "User",
                conditions: null,
                response: {
                  kind: "mock",
                  status: 200,
                  statusText: "",
                  headers: [
                    {
                      id: "header-uuid",
                      key: "x-uuid",
                      value: "{{$uuid}}",
                      enabled: true,
                    },
                    {
                      id: "header-name",
                      key: "x-name",
                      value: "{{request.body.name}}",
                      enabled: true,
                    },
                    {
                      id: "header-variable",
                      key: "x-variable",
                      value: "{{baseUrl}}",
                      enabled: true,
                    },
                  ],
                  body: {
                    type: "json",
                    content:
                      '{"id":"{{request.params.id}}","hello":"{{request.body.name}}","path":"{{request.path}}"}',
                  },
                  delay: { mode: "none" },
                },
              },
            ],
          },
          {
            id: "endpoint-form",
            name: "Form",
            enabled: true,
            method: "POST",
            url: "/api/form",
            urlMatch: "path",
            tags: [],
            selection: "active",
            activeVariantId: "variant-form",
            variants: [
              {
                id: "variant-form",
                name: "Form",
                conditions: null,
                response: {
                  kind: "mock",
                  status: 200,
                  statusText: "",
                  headers: [],
                  body: {
                    type: "json",
                    content: '{"phone":"{{request.body.phone}}"}',
                  },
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
  await page.goto("/");
  return page;
}

test("a JSON body and path parameter template the response body and headers", async ({
  context,
  extensionId,
}) => {
  const page = await openCoveredPage(context, extensionId);

  const payload = await page.evaluate(async () => {
    const response = await fetch("/api/users/7", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Ana" }),
    });
    return {
      status: response.status,
      body: (await response.json()) as unknown,
      uuid: response.headers.get("x-uuid"),
      name: response.headers.get("x-name"),
      variable: response.headers.get("x-variable"),
    };
  });

  expect(payload.status).toBe(200);
  expect(payload.body).toEqual({
    id: "7",
    hello: "Ana",
    path: "/api/users/7",
  });
  expect(payload.uuid).toMatch(UUID);
  expect(payload.name).toBe("Ana");
  expect(payload.variable).toBe("http://localhost:4317");
});

test("a fetch FormData field templates the response body", async ({
  context,
  extensionId,
}) => {
  const page = await openCoveredPage(context, extensionId);

  const payload = await page.evaluate(async () => {
    const form = new FormData();
    form.set("phone", "555-0100");
    const response = await fetch("/api/form", { method: "POST", body: form });
    return {
      status: response.status,
      body: (await response.json()) as unknown,
    };
  });

  expect(payload.status).toBe(200);
  expect(payload.body).toEqual({ phone: "555-0100" });
});

test("an XHR FormData field templates the response body", async ({
  context,
  extensionId,
}) => {
  const page = await openCoveredPage(context, extensionId);

  const payload = await page.evaluate(() => {
    const { promise, resolve, reject } = Promise.withResolvers<{
      status: number;
      body: unknown;
    }>();
    const form = new FormData();
    form.set("phone", "555-0199");
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/form");
    xhr.onload = () =>
      resolve({
        status: xhr.status,
        body: JSON.parse(xhr.responseText) as unknown,
      });
    xhr.onerror = () => reject(new Error("XHR failed"));
    xhr.send(form);
    return promise;
  });

  expect(payload.status).toBe(200);
  expect(payload.body).toEqual({ phone: "555-0199" });
});
