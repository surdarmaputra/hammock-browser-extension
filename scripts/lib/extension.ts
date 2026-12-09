// Shared helpers for the scripts that drive the built extension in Chromium
// (store screenshots in render-brand.ts, website guides in render-guides.ts).
import {
  chromium,
  type BrowserContext,
  type Page,
  type Worker,
} from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { demoHits, demoState } from "../../branding/src/demo-state";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

export const FIXTURE_PORT = 4317;
const EXTENSION_PATH = path.join(root, ".output", "chrome-mv3");

/** MV3 `chrome` surface the script needs inside the extension worker. */
interface ChromeWorker {
  storage: {
    local: { set(items: Record<string, unknown>): Promise<void> };
  };
  tabs: {
    query(query: { url?: string }): Promise<{ id?: number }[]>;
  };
}

export async function extensionWorker(
  context: BrowserContext,
): Promise<Worker> {
  return (
    context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"))
  );
}

export async function launchExtension(options: {
  viewport: { width: number; height: number };
  deviceScaleFactor?: number;
  recordVideo?: { dir: string; size: { width: number; height: number } };
}): Promise<{
  context: BrowserContext;
  extensionId: string;
}> {
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    viewport: options.viewport,
    deviceScaleFactor: options.deviceScaleFactor ?? 1,
    colorScheme: "light",
    recordVideo: options.recordVideo,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
    ],
  });
  const worker = await extensionWorker(context);
  return { context, extensionId: new URL(worker.url()).host };
}

export async function seedState(context: BrowserContext): Promise<void> {
  const worker = await extensionWorker(context);
  const setStorage = (items: Record<string, unknown>) =>
    worker.evaluate((values) => {
      const browserGlobal = globalThis as unknown as { chrome: ChromeWorker };
      return browserGlobal.chrome.storage.local.set(values);
    }, items);

  await setStorage({ "hammock:state": demoState });
  // The background applies the state on a storage event and prunes counters
  // for endpoints it does not know yet; seed the hits once that settled.
  await new Promise((resolve) => setTimeout(resolve, 500));
  await setStorage({ "hammock:hits": demoHits });
}

export async function fixtureTabId(
  context: BrowserContext,
  url: string,
): Promise<number> {
  const worker = await extensionWorker(context);
  const tabId = await worker.evaluate(async (pattern) => {
    const browserGlobal = globalThis as unknown as { chrome: ChromeWorker };
    const tabs = await browserGlobal.chrome.tabs.query({ url: pattern });
    return tabs.find((tab) => typeof tab.id === "number")?.id ?? null;
  }, url);
  if (tabId === null) throw new Error(`no tab matching ${url}`);
  return tabId;
}

export function dashboardUrl(extensionId: string, hash: string): string {
  return `chrome-extension://${extensionId}/dashboard.html${hash}`;
}

export async function openDashboard(
  context: BrowserContext,
  extensionId: string,
  hash: string,
): Promise<Page> {
  const page = await context.newPage();
  await page.goto(dashboardUrl(extensionId, hash));
  await page.getByRole("button", { name: "Group menu" }).waitFor();
  return page;
}

/** Scroll the dashboard content pane so `text` starts under the tabs. */
export async function scrollTo(
  page: Page,
  text: string,
  offset = 0,
): Promise<void> {
  await page.getByText(text, { exact: true }).evaluate((element, by) => {
    element.scrollIntoView({ block: "start" });
    let node: HTMLElement | null = element.parentElement;
    while (
      node !== null &&
      !/(auto|scroll)/.test(getComputedStyle(node).overflowY)
    ) {
      node = node.parentElement;
    }
    if (node !== null) node.scrollTop += by;
  }, offset);
}

export async function capture(
  page: Page,
  dir: string,
  name: string,
): Promise<string> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  });
  await page.waitForTimeout(150);
  const file = path.join(dir, `${name}.png`);
  await page.screenshot({ path: file, animations: "disabled" });
  return file;
}

export async function sendRequest(
  page: Page,
  requestPath: string,
  init?: RequestInit,
): Promise<void> {
  await page.evaluate(
    async ({ requestPath: target, init: requestInit }) => {
      const response = await fetch(target, requestInit);
      await response.text();
    },
    { requestPath, init },
  );
}

/** Opens the fixture page and returns it with the id of its browser tab. */
export async function openFixtureTab(
  context: BrowserContext,
): Promise<{ fixture: Page; tabId: number }> {
  const fixture = await context.newPage();
  await fixture.goto(`http://localhost:${FIXTURE_PORT}/index.html`);
  const tabId = await fixtureTabId(
    context,
    `http://localhost:${FIXTURE_PORT}/*`,
  );
  return { fixture, tabId };
}

/**
 * Sends a few requests from the fixture page while `logPage` shows the Log
 * tab of that page, and waits until the log lists them.
 */
export async function feedRequestLog(
  fixture: Page,
  logPage: Page,
): Promise<void> {
  // The watch flag travels UI -> background -> bridge -> interceptor; retry
  // until the first unmatched request is captured.
  const unmatched = logPage.getByRole("button", { name: /unmatched/ });
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if ((await unmatched.count()) > 0) break;
    await sendRequest(fixture, "/api/recommendations?limit=8");
    await logPage.waitForTimeout(400);
  }
  if ((await unmatched.count()) === 0) {
    throw new Error("the request log did not capture the fixture requests");
  }

  await sendRequest(fixture, "/api/products");
  await sendRequest(fixture, "/api/products/prod_02");
  await sendRequest(fixture, "/api/cart", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sku: "HAMMOCK-02", quantity: 1 }),
  });
  await sendRequest(fixture, "/api/inventory?page=1");

  await logPage
    .getByRole("button", { name: /mocked/ })
    .first()
    .waitFor();
}

/**
 * Opens the dashboard on the Log tab of the fixture page, sends a few
 * requests through it and selects the first unmatched one.
 */
export async function openRequestLog(
  context: BrowserContext,
  extensionId: string,
): Promise<Page> {
  const { fixture, tabId } = await openFixtureTab(context);

  const page = await context.newPage();
  await page.goto(dashboardUrl(extensionId, `?tab=${tabId}#/log`));
  await page.getByText("No requests logged yet.").waitFor();
  await feedRequestLog(fixture, page);
  await page
    .getByRole("button", { name: /GET.*unmatched/ })
    .first()
    .click();
  await page.getByText("Response body", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Mock this" }).waitFor();
  return page;
}
