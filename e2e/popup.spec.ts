import type { BrowserContext, Page, Worker } from "@playwright/test";
import { expect, test } from "./fixtures";

// `chrome` exists at runtime inside the extension service worker; this is its
// compile-time shape for the evaluate callbacks below.
declare const chrome: {
  storage: { local: { set(items: Record<string, unknown>): Promise<void> } };
  tabs: { query(query: { url?: string }): Promise<{ id?: number }[]> };
};

interface FetchPayload {
  body: Record<string, unknown>;
}

const FIXTURE_URL = "http://localhost:4317/fetch.html";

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
        environments: [
          { id: "env-local", name: "local", variables: [] },
          { id: "env-staging", name: "staging", variables: [] },
        ],
        activeEnvironmentId: "env-local",
        endpoints: [
          {
            id: "endpoint-1",
            name: "Users",
            enabled: true,
            method: "GET",
            url: "/api/users",
            urlMatch: "path",
            tags: [],
            selection: "active",
            activeVariantId: "variant-1",
            variants: [mockVariant("variant-1"), mockVariant("variant-2")],
          },
        ],
        createdAt: 0,
        updatedAt: 0,
      },
    ],
  };
}

function mockVariant(id: string) {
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
        content: `{"mocked":true,"variant":${variantNumber}}`,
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

/** Playwright tabs are not scriptable from the page, so ask the worker. */
async function tabIdFor(context: BrowserContext): Promise<number> {
  const id = await workerFor(context).evaluate(async (pattern) => {
    const tabs = await chrome.tabs.query({ url: pattern });
    return tabs.find((tab) => typeof tab.id === "number")?.id ?? null;
  }, "http://localhost:4317/*");
  if (id === null) throw new Error(`no tab matching ${FIXTURE_URL}`);
  return id;
}

async function fetchNow(page: Page): Promise<FetchPayload> {
  return page.evaluate(() => {
    const pageWindow = window as unknown as {
      fetchNow(): Promise<FetchPayload>;
    };
    return pageWindow.fetchNow();
  });
}

test("toggles endpoints and switches variants from the popup", async ({
  context,
  extensionId,
}) => {
  await extensionId;
  await seed(context, makeState());

  const page = await context.newPage();
  await page.goto(FIXTURE_URL);
  await expect
    .poll(async () => (await fetchNow(page)).body)
    .toMatchObject({ mocked: true, variant: 1 });

  const popup = await context.newPage();
  await popup.goto(
    `chrome-extension://${extensionId}/popup.html?tab=${await tabIdFor(context)}`,
  );

  const endpointSwitch = popup.getByRole("switch", { name: "Enable Users" });
  await expect(endpointSwitch).toHaveAttribute("aria-checked", "true");

  await endpointSwitch.click();
  await expect(endpointSwitch).toHaveAttribute("aria-checked", "false");
  await expect
    .poll(async () => (await fetchNow(page)).body)
    .toEqual({
      real: true,
      method: "GET",
      path: "/api/users",
    });

  await endpointSwitch.click();
  await expect(endpointSwitch).toHaveAttribute("aria-checked", "true");
  await expect
    .poll(async () => (await fetchNow(page)).body)
    .toMatchObject({ mocked: true, variant: 1 });

  const variant = popup.getByRole("combobox", { name: "Variant for Users" });
  await variant.click();
  await popup.getByRole("option", { name: "Variant 2" }).click();
  await expect(variant).toHaveText("Variant 2");
  await expect
    .poll(async () => (await fetchNow(page)).body)
    .toMatchObject({ mocked: true, variant: 2 });

  const environment = popup.getByRole("combobox", {
    name: "Environment for Local",
  });
  await environment.click();
  await popup.getByRole("option", { name: "staging" }).click();
  await expect(environment).toHaveText("staging");
});
