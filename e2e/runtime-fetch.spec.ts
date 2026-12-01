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

interface FetchPayload {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  url: string;
  redirected: boolean;
  type: string;
  body: Record<string, unknown>;
}

interface StateOptions {
  enabled?: boolean;
  sites?: string[];
  endpointEnabled?: boolean;
  activeVariantId?: string;
}

const PAGE_PATH = "/api/users";
const MOCK_HEADER = "x-hammock";

function makeState({
  enabled = true,
  sites = ["http://localhost/*"],
  endpointEnabled = true,
  activeVariantId = "variant-1",
}: StateOptions = {}) {
  return {
    schemaVersion: 1,
    settings: { enabled, logLevel: "hits" },
    globalVariables: [],
    groups: [
      {
        id: "group-1",
        name: "Local",
        enabled: true,
        sites,
        variables: [],
        environments: [],
        activeEnvironmentId: null,
        endpoints: [
          {
            id: "endpoint-1",
            name: "Users",
            enabled: endpointEnabled,
            method: "GET",
            url: PAGE_PATH,
            urlMatch: "path",
            tags: [],
            selection: "active",
            activeVariantId,
            variants: [
              mockVariant("variant-1", "/api/*"),
              mockVariant("variant-2", "/api/*"),
            ],
          },
        ],
        createdAt: 0,
        updatedAt: 0,
      },
    ],
  };
}

function mockVariant(id: string, pattern: string) {
  const variantNumber = id.endsWith("2") ? 2 : 1;
  return {
    id,
    name: `Variant ${variantNumber}`,
    conditions: null,
    response: {
      kind: "mock",
      status: 200,
      statusText: "",
      headers: [
        { id: `${id}-header`, key: "x-hammock", value: id, enabled: true },
      ],
      body: {
        type: "json",
        content: `{"mocked":true,"variant":${variantNumber},"pattern":"${pattern}"}`,
      },
      delay: { mode: "none" },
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

async function fetchNow(page: Page, path?: string): Promise<FetchPayload> {
  return page.evaluate((requestPath) => {
    // The page installs `fetchNow` at load; its DOM type has no such member.
    const pageWindow = window as unknown as {
      fetchNow(path?: string): Promise<FetchPayload>;
    };
    return pageWindow.fetchNow(requestPath);
  }, path);
}

test("mocked GET on a covered site, including the inline head fetch", async ({
  context,
  extensionId,
}) => {
  await extensionId;
  await seed(context, makeState());
  await expect
    .poll(() => registeredSites(context))
    .toContain("http://localhost/*");

  const page = await context.newPage();
  await page.goto("/fetch.html");

  const payload = await fetchNow(page);
  expect(payload).toMatchObject({
    status: 200,
    statusText: "OK",
    url: "http://localhost:4317/api/users",
    redirected: false,
    type: "basic",
  });
  expect(payload.headers["content-type"]).toBe("application/json");
  expect(payload.headers[MOCK_HEADER]).toBe("variant-1");
  expect(payload.body).toEqual({
    mocked: true,
    variant: 1,
    pattern: "/api/*",
  });

  // The request issued from <head> at load must be mocked as well.
  await expect(page.locator("#head-result")).toContainText('"variant":1');
});

test("disabled endpoint reaches the real network", async ({
  context,
  extensionId,
}) => {
  await extensionId;
  await seed(context, makeState({ endpointEnabled: false }));
  await expect
    .poll(() => registeredSites(context))
    .toContain("http://localhost/*");

  const page = await context.newPage();
  await page.goto("/fetch.html");

  const payload = await fetchNow(page);
  expect(payload.body).toEqual({
    real: true,
    method: "GET",
    path: PAGE_PATH,
  });
});

test("master switch off reaches the real network", async ({
  context,
  extensionId,
}) => {
  await extensionId;
  await seed(context, makeState({ enabled: false }));
  await expect
    .poll(() => registeredSites(context))
    .toContain("http://localhost/*");

  const page = await context.newPage();
  await page.goto("/fetch.html");

  const payload = await fetchNow(page);
  expect(payload.body).toEqual({
    real: true,
    method: "GET",
    path: PAGE_PATH,
  });
});

test("a group whose site does not match reaches the real network", async ({
  context,
  extensionId,
}) => {
  await extensionId;
  await seed(context, makeState({ sites: ["https://example.com/*"] }));
  await expect.poll(() => registeredSites(context)).toEqual([]);

  const page = await context.newPage();
  await page.goto("/fetch.html");

  const payload = await fetchNow(page);
  expect(payload.body).toEqual({
    real: true,
    method: "GET",
    path: PAGE_PATH,
  });
});

test("changing the active variant applies without reloading the page", async ({
  context,
  extensionId,
}) => {
  await extensionId;
  await seed(context, makeState());
  await expect
    .poll(() => registeredSites(context))
    .toContain("http://localhost/*");

  const page = await context.newPage();
  await page.goto("/fetch.html");
  expect((await fetchNow(page)).body.variant).toBe(1);

  const marker = "hammock-e2e-marker";
  await page.evaluate((key) => {
    // Test-only marker proving the document was never reloaded.
    const pageWindow = window as unknown as Record<string, unknown>;
    pageWindow[key] = 42;
  }, marker);

  await seed(context, makeState({ activeVariantId: "variant-2" }));

  await expect.poll(async () => (await fetchNow(page)).body.variant).toBe(2);
  expect(
    await page.evaluate((key) => {
      const pageWindow = window as unknown as Record<string, unknown>;
      return pageWindow[key];
    }, marker),
  ).toBe(42);
});

test("matches only requests whose query fits the pattern", async ({
  context,
  extensionId,
}) => {
  await extensionId;
  const state = makeState();
  state.groups[0]!.endpoints[0]!.url = "/api/users?role=admin";
  await seed(context, state);
  await expect
    .poll(() => registeredSites(context))
    .toContain("http://localhost/*");

  const page = await context.newPage();
  await page.goto("/fetch.html");

  const matched = await fetchNow(page, "/api/users?role=admin");
  expect(matched.body).toEqual({
    mocked: true,
    variant: 1,
    pattern: "/api/*",
  });

  for (const path of [
    "/api/users?role=guest",
    "/api/users?role=admin&page=2",
  ]) {
    expect((await fetchNow(page, path)).body).toEqual({
      real: true,
      method: "GET",
      path: PAGE_PATH,
    });
  }

  state.groups[0]!.endpoints[0]!.url = "/api/users?role=admin&*";
  await seed(context, state);

  await expect
    .poll(
      async () => (await fetchNow(page, "/api/users?role=admin&page=2")).body,
    )
    .toEqual({ mocked: true, variant: 1, pattern: "/api/*" });
});
