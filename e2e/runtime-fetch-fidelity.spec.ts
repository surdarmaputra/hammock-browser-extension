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

interface FailureResult {
  settled: boolean;
  name: string;
  message: string;
  typeError: boolean;
  abortError: boolean;
}

interface AbortResult {
  settled: "resolved" | "rejected";
  name: string;
  message: string;
  elapsed: number;
  sameReason: boolean;
}

function mockResponse(overrides: Record<string, unknown> = {}) {
  return {
    kind: "mock",
    status: 200,
    statusText: "",
    headers: [],
    body: { type: "json", content: '{"mocked":true}' },
    delay: { mode: "none" },
    ...overrides,
  };
}

function endpoint(
  id: string,
  url: string,
  response: Record<string, unknown>,
  method = "ANY",
) {
  return {
    id,
    name: id,
    enabled: true,
    method,
    url,
    urlMatch: "path",
    tags: [],
    selection: "active",
    activeVariantId: `${id}-variant`,
    variants: [
      { id: `${id}-variant`, name: "Variant", conditions: null, response },
    ],
  };
}

function fidelityState(): unknown {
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
          endpoint("mock", "/api/fidelity/mock", mockResponse()),
          endpoint(
            "binary",
            "/api/fidelity/binary",
            mockResponse({
              body: {
                type: "binary",
                base64: "AAEC/w==",
                mimeType: "application/octet-stream",
                fileName: "blob.bin",
              },
            }),
          ),
          endpoint("passthrough", "/api/fidelity/passthrough", {
            kind: "passthrough",
            delay: { mode: "fixed", ms: 300 },
          }),
          endpoint("network-error", "/api/fidelity/network-error", {
            kind: "failure",
            failure: "network-error",
            delay: { mode: "none" },
          }),
          endpoint("timeout", "/api/fidelity/timeout", {
            kind: "failure",
            failure: "timeout",
            delay: { mode: "none" },
          }),
          endpoint("abort", "/api/fidelity/abort", {
            kind: "failure",
            failure: "abort",
            delay: { mode: "none" },
          }),
          endpoint(
            "slow",
            "/api/fidelity/slow",
            mockResponse({ delay: { mode: "fixed", ms: 2000 } }),
          ),
          endpoint("body", "/api/fidelity/body", mockResponse(), "POST"),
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

async function openPage(
  context: BrowserContext,
  extensionId: string,
): Promise<Page> {
  await extensionId;
  await seed(context, fidelityState());
  await expect
    .poll(() => registeredSites(context))
    .toContain("http://localhost/*");

  const page = await context.newPage();
  await page.goto("/fetch-fidelity.html");
  return page;
}

/** Call one of the page's `hammockFidelity` helpers. */
async function fidelity<T>(
  page: Page,
  name: string,
  args: unknown[] = [],
): Promise<T> {
  const result = await page.evaluate(
    ({ name, args }) => {
      // Injected by the page fixture; the DOM lib knows no such global.
      const pageWindow = window as unknown as {
        hammockFidelity?: Record<string, (...params: unknown[]) => unknown>;
      };
      const fn = pageWindow.hammockFidelity?.[name];
      if (!fn) throw new Error(`missing fetch fidelity helper: ${name}`);
      return fn(...args);
    },
    { name, args },
  );
  return result as T;
}

test("passthrough waits for the delay and reaches the real network", async ({
  context,
  extensionId,
}) => {
  const page = await openPage(context, extensionId);

  const result = await fidelity<{
    body: Record<string, unknown>;
    url: string;
    elapsed: number;
  }>(page, "passthrough", ["/api/fidelity/passthrough"]);

  expect(result.body).toEqual({
    real: true,
    method: "GET",
    path: "/api/fidelity/passthrough",
  });
  expect(result.url).toBe("http://localhost:4317/api/fidelity/passthrough");
  expect(result.elapsed).toBeGreaterThanOrEqual(250);
});

test("network-error rejects with a fetch TypeError", async ({
  context,
  extensionId,
}) => {
  const page = await openPage(context, extensionId);

  const result = await fidelity<FailureResult>(page, "failure", [
    "/api/fidelity/network-error",
  ]);

  expect(result).toEqual({
    settled: false,
    name: "TypeError",
    message: "Failed to fetch",
    typeError: true,
    abortError: false,
  });
});

test("timeout never settles", async ({ context, extensionId }) => {
  const page = await openPage(context, extensionId);

  const result = await fidelity<{ settled: boolean }>(page, "staysPending", [
    "/api/fidelity/timeout",
    300,
  ]);

  expect(result.settled).toBe(false);
});

test("abort failure rejects with an AbortError DOMException", async ({
  context,
  extensionId,
}) => {
  const page = await openPage(context, extensionId);

  const result = await fidelity<FailureResult>(page, "failure", [
    "/api/fidelity/abort",
  ]);

  expect(result).toEqual({
    settled: false,
    name: "AbortError",
    message: "The user aborted a request.",
    typeError: false,
    abortError: true,
  });
});

test("a caller signal aborts a pending delay with its reason", async ({
  context,
  extensionId,
}) => {
  const page = await openPage(context, extensionId);

  const result = await fidelity<AbortResult>(page, "abortDuringDelay", [
    "/api/fidelity/slow",
    50,
    false,
  ]);

  expect(result.settled).toBe("rejected");
  expect(result.name).toBe("AbortError");
  expect(result.elapsed).toBeLessThan(1000);
});

test("a custom abort reason is used as the rejection", async ({
  context,
  extensionId,
}) => {
  const page = await openPage(context, extensionId);

  const result = await fidelity<AbortResult>(page, "abortDuringDelay", [
    "/api/fidelity/slow",
    50,
    true,
  ]);

  expect(result.settled).toBe("rejected");
  expect(result.name).toBe("Error");
  expect(result.message).toBe("caller cancelled");
  expect(result.sameReason).toBe(true);
  expect(result.elapsed).toBeLessThan(1000);
});

test("a mock response reports the request URL, redirected and type", async ({
  context,
  extensionId,
}) => {
  const page = await openPage(context, extensionId);

  const result = await fidelity<{
    status: number;
    url: string;
    redirected: boolean;
    type: string;
    body: Record<string, unknown>;
  }>(page, "mock", ["http://localhost:4317/api/fidelity/mock?probe=1"]);

  expect(result.status).toBe(200);
  expect(result.url).toBe("http://localhost:4317/api/fidelity/mock?probe=1");
  expect(result.redirected).toBe(false);
  expect(result.type).toBe("basic");
  expect(result.body).toEqual({ mocked: true });
});

test("binary mock bodies arrive intact", async ({ context, extensionId }) => {
  const page = await openPage(context, extensionId);

  const result = await fidelity<{
    status: number;
    contentType: string | null;
    bytes: number[];
  }>(page, "binary", ["/api/fidelity/binary"]);

  expect(result).toEqual({
    status: 200,
    contentType: "application/octet-stream",
    bytes: [0, 1, 2, 255],
  });
});

test("a Request body stays readable after the call", async ({
  context,
  extensionId,
}) => {
  const page = await openPage(context, extensionId);

  const result = await fidelity<{
    status: number;
    body: Record<string, unknown>;
    reread: string | null;
  }>(page, "requestWithBody", ["/api/fidelity/body", "caller-body"]);

  expect(result.status).toBe(200);
  expect(result.body).toEqual({ mocked: true });
  expect(result.reread).toBe("caller-body");
});

test("the patched fetch keeps its native identity", async ({
  context,
  extensionId,
}) => {
  const page = await openPage(context, extensionId);

  const result = await fidelity<{
    name: string;
    length: number;
    source: string;
  }>(page, "fetchIdentity");

  expect(result.source).toContain("[native code]");
  expect(result.name).toBe("fetch");
  expect(result.length).toBe(1);
});
