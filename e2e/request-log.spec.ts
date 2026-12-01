import type { BrowserContext, Page, Worker } from "@playwright/test";

import { expect, test } from "./fixtures";

// Compile-time shape of the MV3 `chrome` global inside the service worker.
interface ChromeGlobal {
  storage: {
    local: {
      set(items: Record<string, unknown>): Promise<void>;
      get(key: string): Promise<Record<string, unknown>>;
    };
    session: { get(key: string): Promise<Record<string, unknown>> };
  };
  tabs: {
    query(query: { url?: string }): Promise<{ id?: number }[]>;
  };
}

interface StoredVariant {
  name: string;
  response: {
    kind: string;
    status?: number;
    body?: { type: string; content?: string };
  };
}

interface StoredEndpoint {
  id: string;
  method: string;
  url: string;
  variants: StoredVariant[];
}

const FIXTURE_URL = "http://localhost:4317/index.html";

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
          {
            id: "env-1",
            name: "local",
            variables: [
              {
                id: "var-base",
                key: "baseUrl",
                value: "http://localhost:4317",
                enabled: true,
              },
            ],
          },
        ],
        activeEnvironmentId: "env-1",
        endpoints: [
          {
            id: "endpoint-users",
            name: "Users",
            enabled: true,
            method: "GET",
            url: "/api/users",
            urlMatch: "path",
            tags: [],
            selection: "active",
            activeVariantId: "variant-users",
            variants: [
              {
                id: "variant-users",
                name: "Mocked",
                conditions: null,
                response: {
                  kind: "mock",
                  status: 200,
                  statusText: "",
                  headers: [],
                  body: { type: "json", content: '{"mocked":true}' },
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
  await workerFor(context).evaluate((value) => {
    const browserGlobal = globalThis as unknown as { chrome: ChromeGlobal };
    return browserGlobal.chrome.storage.local.set({
      "hammock:state": value,
    });
  }, state);
}

async function tabIdFor(context: BrowserContext): Promise<number> {
  const id = await workerFor(context).evaluate(async () => {
    const browserGlobal = globalThis as unknown as { chrome: ChromeGlobal };
    const tabs = await browserGlobal.chrome.tabs.query({
      url: "http://localhost:4317/*",
    });
    return tabs.find((tab) => typeof tab.id === "number")?.id ?? null;
  });
  if (id === null) throw new Error(`no tab matching ${FIXTURE_URL}`);
  return id;
}

async function readEndpoints(
  context: BrowserContext,
): Promise<StoredEndpoint[]> {
  const state = await workerFor(context).evaluate(async () => {
    const browserGlobal = globalThis as unknown as { chrome: ChromeGlobal };
    const stored =
      await browserGlobal.chrome.storage.local.get("hammock:state");
    return stored["hammock:state"] ?? null;
  });
  if (typeof state !== "object" || state === null) return [];
  if (!("groups" in state) || !Array.isArray(state.groups)) return [];
  const group: unknown = state.groups[0];
  if (typeof group !== "object" || group === null) return [];
  if (!("endpoints" in group) || !Array.isArray(group.endpoints)) return [];
  return group.endpoints as StoredEndpoint[];
}

async function tabHitCount(
  context: BrowserContext,
  tabId: number,
  endpointId: string,
): Promise<number> {
  return workerFor(context).evaluate(
    async ({ id, endpoint }) => {
      const browserGlobal = globalThis as unknown as { chrome: ChromeGlobal };
      const key = `hammock:tab-hits:${id}`;
      const stored = await browserGlobal.chrome.storage.session.get(key);
      const totals: unknown = stored[key];
      if (typeof totals !== "object" || totals === null) return 0;
      if (!("endpoints" in totals)) return 0;
      const storedEntries = totals.endpoints;
      if (typeof storedEntries !== "object" || storedEntries === null) {
        return 0;
      }
      // chrome.storage returns plain JSON objects keyed by endpoint id.
      const entries = storedEntries as Record<string, unknown>;
      if (!(endpoint in entries)) return 0;
      const entry = entries[endpoint];
      if (typeof entry !== "object" || entry === null) return 0;
      if (!("count" in entry) || typeof entry.count !== "number") return 0;
      return entry.count;
    },
    { id: tabId, endpoint: endpointId },
  );
}

async function fetchJson(page: Page, path: string): Promise<unknown> {
  return page.evaluate(async (url) => {
    const response = await fetch(url);
    return response.json() as Promise<unknown>;
  }, path);
}

test("logs the tab's requests and mocks a captured real response", async ({
  context,
  extensionId,
}) => {
  await extensionId;
  await seed(context, makeState());

  const page = await context.newPage();
  await page.goto(FIXTURE_URL);
  const tabId = await tabIdFor(context);

  // Unmatched traffic before the Log view opens is not captured (SPEC §8.3).
  const realBody = await fetchJson(page, "/api/widgets");
  expect(realBody).toMatchObject({ real: true, path: "/api/widgets" });

  const panel = await context.newPage();
  await panel.goto(
    `chrome-extension://${extensionId}/sidepanel.html?tab=${tabId}#/log`,
  );
  await expect(panel.getByText("No requests logged yet.")).toBeVisible();

  // One mocked request and one real one, both while the Log view is open.
  expect(await fetchJson(page, "/api/users")).toEqual({ mocked: true });

  const matchedUnmatchedRow = panel.getByRole("button", {
    name: /GET.*unmatched/,
  });
  const mockedRow = panel.getByRole("button", { name: /GET.*mocked/ });
  await expect(mockedRow).toBeVisible();
  // The watch flag travels UI -> background -> bridge -> interceptor; keep
  // requesting until the first unmatched entry is captured.
  await expect
    .poll(
      async () => {
        expect(await fetchJson(page, "/api/widgets")).toEqual(realBody);
        return matchedUnmatchedRow.count();
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(0);

  // The Log view lives in the side panel (400 px wide): both filters must fit
  // and narrow the list by text and by outcome.
  await panel.setViewportSize({ width: 400, height: 720 });
  const filterInput = panel.getByRole("textbox", { name: "Filter requests" });
  expect((await filterInput.boundingBox())?.width ?? 0).toBeGreaterThan(100);

  await filterInput.fill("users");
  await expect(mockedRow).toBeVisible();
  await expect(matchedUnmatchedRow).toHaveCount(0);

  await filterInput.fill("");
  const outcomeSelect = panel.getByRole("combobox", { name: "Outcome" });
  await outcomeSelect.click();
  await panel.getByRole("option", { name: "Unmatched" }).click();
  await expect(matchedUnmatchedRow).toBeVisible();
  await expect(mockedRow).toHaveCount(0);
  await outcomeSelect.click();
  await panel.getByRole("option", { name: "All outcomes" }).click();

  await matchedUnmatchedRow.first().click();
  await expect(panel.getByText("Response body")).toBeVisible();
  await panel.getByRole("button", { name: "Mock this" }).click();

  const dialog = panel.getByRole("dialog");
  await expect(dialog.getByRole("combobox", { name: "Group" })).toHaveText(
    "Local",
  );
  await expect(dialog.getByText("{{baseUrl}}/api/widgets")).toBeVisible();
  await dialog.getByRole("button", { name: "Add mock" }).click();
  await expect(panel.getByText("Added a new endpoint to Local.")).toBeVisible();

  await expect
    .poll(async () =>
      (await readEndpoints(context)).some(
        (endpoint) => endpoint.url === "{{baseUrl}}/api/widgets",
      ),
    )
    .toBe(true);
  const endpoint = (await readEndpoints(context)).find(
    (candidate) => candidate.url === "{{baseUrl}}/api/widgets",
  );
  if (endpoint === undefined)
    throw new Error("captured endpoint was not added");
  expect(endpoint).toMatchObject({
    method: "GET",
    variants: [
      {
        name: "200 captured",
        response: { kind: "mock", status: 200, body: { type: "json" } },
      },
    ],
  });
  expect(
    JSON.parse(endpoint.variants[0]?.response.body?.content ?? "null"),
  ).toEqual(realBody);

  // The next request is mocked with the captured body once the ruleset lands.
  await expect
    .poll(
      async () => {
        await fetchJson(page, "/api/widgets");
        return tabHitCount(context, tabId, endpoint.id);
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(0);
  expect(await fetchJson(page, "/api/widgets")).toEqual(realBody);
});
