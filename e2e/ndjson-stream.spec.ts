import type { BrowserContext, Page, Worker } from "@playwright/test";

import { expect, test } from "./fixtures";

// `chrome` exists at runtime inside the extension service worker; this is its
// compile-time shape for the evaluate callbacks below.
declare const chrome: {
  storage: {
    local: {
      set(items: Record<string, unknown>): Promise<void>;
      get(key: string): Promise<Record<string, unknown>>;
    };
  };
  tabs: { query(query: { url?: string }): Promise<{ id?: number }[]> };
};

interface StreamResult {
  headersAt: number;
  contentType: string | null;
  chunks: { at: number; text: string }[];
  outcome: string;
}

/** What the page has received so far; read while the stream is open. */
interface StreamWindow extends Window {
  stream: StreamResult;
  abortStream: () => void;
}

const LINES = ['{"n":1}', '{"n":2}', '{"n":3}'];

function ndjson(patch: Record<string, unknown> = {}) {
  return {
    type: "ndjson",
    lines: LINES.map((text) => ({ text, delayMs: null })),
    interval: { mode: "fixed", ms: 200 },
    playback: "auto",
    end: "close",
    ...patch,
  };
}

function makeState(body?: unknown) {
  return {
    schemaVersion: 1,
    settings: { enabled: true, logLevel: "off" },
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
        endpoints:
          body === undefined
            ? []
            : [
                {
                  id: "endpoint-1",
                  name: "Scan",
                  enabled: true,
                  method: "GET",
                  url: "/api/scan?*",
                  urlMatch: "path",
                  tags: [],
                  selection: "active",
                  activeVariantId: "variant-1",
                  variants: [
                    {
                      id: "variant-1",
                      name: "Default",
                      conditions: null,
                      response: {
                        kind: "mock",
                        status: 200,
                        statusText: "",
                        headers: [],
                        body,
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

async function workerFor(context: BrowserContext): Promise<Worker> {
  return (
    context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"))
  );
}

async function openPage(context: BrowserContext, body?: unknown) {
  const worker = await workerFor(context);
  await worker.evaluate(
    (value) => chrome.storage.local.set({ "hammock:state": value }),
    makeState(body),
  );
  const page = await context.newPage();
  // Scripts register shortly after the state lands; reload until they run.
  await expect
    .poll(async () => {
      await page.goto("/ping.html");
      return page.evaluate(() =>
        Object.prototype.hasOwnProperty.call(window.fetch, "toString"),
      );
    })
    .toBe(true);
  return page;
}

/** Start reading a stream the way an NDJSON client does. */
async function startFetch(page: Page, url = "/api/scan?user=ana") {
  await page.evaluate((path) => {
    const target = window as unknown as StreamWindow;
    const abort = new AbortController();
    const startedAt = performance.now();
    const result: StreamResult = {
      headersAt: -1,
      contentType: null,
      chunks: [],
      outcome: "open",
    };
    target.stream = result;
    target.abortStream = () => abort.abort();
    void (async () => {
      try {
        const response = await fetch(path, { signal: abort.signal });
        result.headersAt = performance.now() - startedAt;
        result.contentType = response.headers.get("content-type");
        const reader = response.body!.getReader();
        const decoder = new TextDecoder();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          result.chunks.push({
            at: performance.now() - startedAt,
            text: decoder.decode(value, { stream: true }),
          });
        }
        result.outcome = "done";
      } catch (error) {
        result.outcome = error instanceof Error ? error.name : String(error);
      }
    })();
  }, url);
}

function readStream(page: Page): Promise<StreamResult> {
  return page.evaluate(() => (window as unknown as StreamWindow).stream);
}

async function expectOutcome(page: Page, outcome: string) {
  await expect.poll(async () => (await readStream(page)).outcome).toBe(outcome);
  return readStream(page);
}

function received(result: StreamResult): string {
  return result.chunks.map((chunk) => chunk.text).join("");
}

async function openPanel(context: BrowserContext, id: string, hash = "") {
  const panel = await context.newPage();
  await panel.setViewportSize({ width: 360, height: 800 });
  await panel.goto(`chrome-extension://${id}/sidepanel.html${hash}`);
  return panel;
}

test("fetch receives each line after its own delay", async ({ context }) => {
  const page = await openPage(
    context,
    ndjson({
      lines: [
        { text: '{"user":"{{request.query.user}}"}', delayMs: 0 },
        { text: LINES[1], delayMs: null },
        { text: LINES[2], delayMs: 500 },
      ],
    }),
  );
  await startFetch(page);
  const result = await expectOutcome(page, "done");

  expect(result.contentType).toBe("application/x-ndjson");
  expect(result.chunks.map((chunk) => chunk.text)).toEqual([
    '{"user":"ana"}\n',
    `${LINES[1]}\n`,
    `${LINES[2]}\n`,
  ]);
  const [first, second, third] = result.chunks.map((chunk) => chunk.at);
  expect(first! - result.headersAt).toBeLessThan(150);
  expect(second! - first!).toBeGreaterThanOrEqual(190);
  expect(third! - second!).toBeGreaterThanOrEqual(490);
});

test("a dropped connection still delivers the lines before it", async ({
  context,
}) => {
  const page = await openPage(
    context,
    ndjson({ interval: { mode: "none" }, end: "error" }),
  );
  await startFetch(page);
  const result = await expectOutcome(page, "TypeError");
  expect(received(result)).toBe(`${LINES.join("\n")}\n`);
});

test("a stream that stays open ends when the page aborts", async ({
  context,
}) => {
  const page = await openPage(
    context,
    ndjson({ interval: { mode: "none" }, end: "open" }),
  );
  await startFetch(page);
  await expect.poll(async () => (await readStream(page)).chunks.length).toBe(3);
  await page.waitForTimeout(300);
  expect((await readStream(page)).outcome).toBe("open");

  await page.evaluate(() => (window as unknown as StreamWindow).abortStream());
  await expectOutcome(page, "AbortError");
});

test("XHR exposes partial text, then load or error", async ({ context }) => {
  const page = await openPage(context, ndjson());
  const run = () =>
    page.evaluate(() => {
      const { promise, resolve } = Promise.withResolvers<string[]>();
      const xhr = new XMLHttpRequest();
      const seen: string[] = [];
      xhr.open("GET", "/api/scan?user=ana");
      xhr.onprogress = () =>
        seen.push(
          `${xhr.readyState}:${xhr.responseText.split("\n").length - 1}`,
        );
      xhr.onload = () => seen.push(`load:${xhr.readyState}`);
      xhr.onerror = () => seen.push(`error:${xhr.responseText.length}`);
      xhr.onloadend = () => resolve(seen);
      xhr.send();
      return promise;
    });
  expect(await run()).toEqual(["3:1", "3:2", "3:3", "load:4"]);

  const worker = await workerFor(context);
  await worker.evaluate(
    (value) => chrome.storage.local.set({ "hammock:state": value }),
    makeState(ndjson({ interval: { mode: "none" }, end: "error" })),
  );
  await expect.poll(run).toEqual(["3:1", "3:2", "3:3", "error:0"]);
});

test("the side panel steps, plays, finishes and drops a stream", async ({
  context,
  extensionId,
}) => {
  const page = await openPage(context, ndjson({ playback: "manual" }));
  const panel = await openPanel(context, extensionId);
  const bar = panel.getByRole("region", { name: "Open streams" });
  const next = bar.getByRole("button", { name: "Next line" });

  await startFetch(page);
  await expect(bar.getByText("0/3 lines · paused")).toBeVisible();
  expect((await readStream(page)).chunks).toEqual([]);

  await next.click();
  await expect(bar.getByText("1/3 lines · paused")).toBeVisible();
  expect(received(await readStream(page))).toBe(`${LINES[0]}\n`);
  await bar.getByRole("button", { name: "Play" }).click();
  await expectOutcome(page, "done");
  await expect(bar).toBeHidden();

  await startFetch(page);
  await next.click();
  await bar.getByRole("button", { name: "Send the rest and close" }).click();
  expect(received(await expectOutcome(page, "done"))).toBe(
    `${LINES.join("\n")}\n`,
  );

  await startFetch(page);
  await next.click();
  await bar.getByRole("button", { name: "Drop connection" }).click();
  expect(received(await expectOutcome(page, "TypeError"))).toBe(
    `${LINES[0]}\n`,
  );

  // Leaving the page removes its open streams.
  await startFetch(page);
  await expect(bar).toBeVisible();
  await page.goto("/index.html");
  await expect(bar).toBeHidden();
});

test("pasting NDJSON in the new endpoint dialog mocks a stream", async ({
  context,
  extensionId,
}) => {
  const page = await openPage(context, ndjson());
  const panel = await openPanel(context, extensionId);
  await panel.getByRole("button", { name: "Add endpoint" }).first().click();
  const dialog = panel.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "URL" }).fill("/api/pasted");
  await dialog.locator(".cm-content").fill(LINES.join("\n"));
  await expect(
    dialog.getByText("NDJSON stream: 3 lines over 900 ms, then closes."),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Add endpoint" }).click();

  await expect(panel.getByRole("combobox", { name: "Body type" })).toHaveText(
    "NDJSON stream",
  );
  await startFetch(page, "/api/pasted");
  expect((await expectOutcome(page, "done")).chunks).toHaveLength(3);
});

test("the editor starts with a working stream and keeps what is typed", async ({
  context,
  extensionId,
}) => {
  const page = await openPage(context, { type: "json", content: "{}" });
  const panel = await openPanel(context, extensionId, "#/mocks/endpoint-1");
  await panel.getByRole("combobox", { name: "Body type" }).click();
  await panel.getByRole("option", { name: "NDJSON stream" }).click();
  await expect(
    panel.getByText(/4 lines over 1.2 s, then closes/),
  ).toBeVisible();

  const editor = panel.locator(".cm-content");
  await editor.click();
  await panel.keyboard.press("ControlOrMeta+End");
  await panel.keyboard.press("Enter");
  await panel.keyboard.type("oops", { delay: 5 });
  await expect(panel.getByText("Line 5 is not valid JSON")).toBeVisible();

  await panel.getByRole("button", { name: "Timing and ending" }).click();
  await panel
    .getByRole("radiogroup", { name: "Delay between lines" })
    .getByText("None")
    .click();
  const lineDelay = panel.getByRole("textbox", {
    name: "Delay before line 2 in milliseconds",
  });
  await lineDelay.fill("400");
  await lineDelay.press("Enter");
  await expect(
    panel.getByText(/5 lines over 400 ms, then closes/),
  ).toBeVisible();
  expect(
    await panel.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);

  await startFetch(page);
  const result = await expectOutcome(page, "done");
  expect(received(result)).toMatch(/\{"type":"done"\}\noops\n$/);
  expect(result.chunks[1]!.at - result.chunks[0]!.at).toBeGreaterThan(390);
});

test("Mock this turns a real NDJSON response into a stream", async ({
  context,
  extensionId,
}) => {
  const page = await openPage(context);
  const worker = await workerFor(context);
  const tabId = await worker.evaluate(async () => {
    const tabs = await chrome.tabs.query({ url: "http://localhost:4317/*" });
    return tabs[0]?.id;
  });
  const panel = await openPanel(context, extensionId, `?tab=${tabId}#/log`);
  await expect(panel.getByText("No requests logged yet.")).toBeVisible();

  const row = panel.getByRole("button", { name: /GET.*unmatched/ });
  // The watch flag needs a moment to reach the page.
  await expect
    .poll(
      async () => {
        await startFetch(page, "/api/stream?gap=300");
        await expectOutcome(page, "done");
        return row.count();
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(0);
  await row.first().click();
  await panel.getByRole("button", { name: "Mock this" }).click();
  const dialog = panel.getByRole("dialog");
  await expect(
    dialog.getByText(/3 lines over .* recorded timing/),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Add mock" }).click();
  await panel.getByRole("button", { name: "Open mock" }).click();
  await expect(panel.getByRole("combobox", { name: "Body type" })).toHaveText(
    "NDJSON stream",
  );

  // Same URL, now answered by Hammock with the same lines and pace.
  await startFetch(page, "/api/stream?gap=300");
  const bar = panel.getByRole("region", { name: "Open streams" });
  await expect(bar).toBeVisible();
  const result = await expectOutcome(page, "done");
  expect(result.chunks).toHaveLength(3);
  const gap = result.chunks[2]!.at - result.chunks[1]!.at;
  expect(gap).toBeGreaterThan(200);
  expect(gap).toBeLessThan(600);
});
