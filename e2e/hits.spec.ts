import type {
  BrowserContext,
  ConsoleMessage,
  Page,
  Worker,
} from "@playwright/test";
import { expect, test } from "./fixtures";

// `chrome` exists at runtime inside the extension service worker; this is its
// compile-time shape for the evaluate callbacks below.
declare const chrome: {
  storage: {
    local: {
      set(items: Record<string, unknown>): Promise<void>;
      get(keys: string | string[] | null): Promise<Record<string, unknown>>;
    };
    session: {
      get(keys: string | string[] | null): Promise<Record<string, unknown>>;
      remove(keys: string | string[]): Promise<void>;
    };
  };
  action: {
    getBadgeText(details: { tabId: number }): Promise<string>;
  };
  tabs: {
    query(query: { url?: string }): Promise<{ id?: number }[]>;
  };
};

interface StateOptions {
  enabled?: boolean;
  logLevel?: "off" | "hits" | "verbose";
}

const FIXTURE_URL = "http://localhost:4317/index.html";

function makeState({ enabled = true, logLevel = "hits" }: StateOptions = {}) {
  return {
    schemaVersion: 1,
    settings: { enabled, logLevel },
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
            id: "endpoint-1",
            name: "Users",
            enabled: true,
            method: "GET",
            url: "/api/users",
            urlMatch: "path",
            tags: [],
            selection: "active",
            activeVariantId: "variant-1",
            variants: [
              {
                id: "variant-1",
                name: "Variant 1",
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

/** Playwright keeps `%c` markers and style args in `text()`; strip them. */
function consoleText(message: ConsoleMessage): string {
  return message
    .text()
    .replace(/%c/g, "")
    .replace(/\s*color:[^;]+;font-weight:600\s*$/, "")
    .trim();
}

async function seed(context: BrowserContext, state: unknown): Promise<void> {
  await workerFor(context).evaluate(
    (value) => chrome.storage.local.set({ "hammock:state": value }),
    state,
  );
}

async function tabIdFor(context: BrowserContext): Promise<number> {
  const id = await workerFor(context).evaluate(async (pattern) => {
    const tabs = await chrome.tabs.query({ url: pattern });
    return tabs.find((tab) => typeof tab.id === "number")?.id ?? null;
  }, "http://localhost:4317/*");
  if (id === null) throw new Error(`no tab matching ${FIXTURE_URL}`);
  return id;
}

async function badgeText(
  context: BrowserContext,
  tabId: number,
): Promise<string> {
  return workerFor(context).evaluate(
    (id) => chrome.action.getBadgeText({ tabId: id }),
    tabId,
  );
}

type CounterScope = "tab" | "lifetime";

async function endpointCount(
  context: BrowserContext,
  tabId: number,
  scope: CounterScope,
): Promise<number> {
  return workerFor(context).evaluate(
    async ({ id, where }) => {
      const key = where === "tab" ? `hammock:tab-hits:${id}` : "hammock:hits";
      const area =
        where === "tab" ? chrome.storage.session : chrome.storage.local;
      const stored = (await area.get(key))[key] as
        { endpoints?: Record<string, { count: number }> } | undefined;
      return stored?.endpoints?.["endpoint-1"]?.count ?? 0;
    },
    { id: tabId, where: scope },
  );
}

async function openFixture(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.goto(FIXTURE_URL);
  return page;
}

async function fetchUsers(page: Page): Promise<{ mocked?: boolean }> {
  return page.evaluate(async () => {
    const response = await fetch("/api/users");
    return (await response.json()) as { mocked?: boolean };
  });
}

test("counts mocked fetches per tab and lifetime, and shows the badge", async ({
  context,
  extensionId,
}) => {
  await extensionId;
  await seed(context, makeState());
  const page = await openFixture(context);

  await expect.poll(async () => (await fetchUsers(page)).mocked).toBe(true);
  await fetchUsers(page);
  await fetchUsers(page);

  const tabId = await tabIdFor(context);
  await expect.poll(() => badgeText(context, tabId)).toBe("3");
  await expect.poll(() => endpointCount(context, tabId, "tab")).toBe(3);
  await expect.poll(() => endpointCount(context, tabId, "lifetime")).toBe(3);
});

test("a reload resets tab totals and keeps lifetime totals", async ({
  context,
  extensionId,
}) => {
  await extensionId;
  await seed(context, makeState());
  const page = await openFixture(context);

  for (let index = 0; index < 3; index += 1) await fetchUsers(page);
  const tabId = await tabIdFor(context);
  await expect.poll(() => endpointCount(context, tabId, "lifetime")).toBe(3);
  await expect.poll(() => badgeText(context, tabId)).toBe("3");

  await page.reload();
  await expect.poll(() => endpointCount(context, tabId, "tab")).toBe(0);
  await expect.poll(() => badgeText(context, tabId)).toBe("");
  expect(await endpointCount(context, tabId, "lifetime")).toBe(3);

  await fetchUsers(page);
  await expect.poll(() => badgeText(context, tabId)).toBe("1");
  await expect.poll(() => endpointCount(context, tabId, "lifetime")).toBe(4);
});

test("master off shows the off badge", async ({ context, extensionId }) => {
  await extensionId;
  await seed(context, makeState({ enabled: false }));
  const page = await openFixture(context);
  const tabId = await tabIdFor(context);

  await expect.poll(() => badgeText(context, tabId)).toBe("off");
  await expect
    .poll(async () => (await fetchUsers(page)).mocked)
    .toBeUndefined();
  expect(await badgeText(context, tabId)).toBe("off");
});

test("logs one Hammock group per mocked request", async ({
  context,
  extensionId,
}) => {
  await extensionId;
  await seed(context, makeState());

  const page = await context.newPage();
  const logs: string[] = [];
  page.on("console", (message) => logs.push(consoleText(message)));

  await page.goto(FIXTURE_URL);
  await expect.poll(async () => (await fetchUsers(page)).mocked).toBe(true);
  await expect
    .poll(() =>
      logs.some((line) =>
        /^Hammock GET \/api\/users -> 200 Variant 1 \d+ms$/.test(line),
      ),
    )
    .toBe(true);
});

test("logLevel off silences Hammock console output", async ({
  context,
  extensionId,
}) => {
  await extensionId;
  await seed(context, makeState({ logLevel: "off" }));

  const page = await context.newPage();
  const logs: string[] = [];
  page.on("console", (message) => logs.push(consoleText(message)));

  await page.goto(FIXTURE_URL);
  await expect.poll(async () => (await fetchUsers(page)).mocked).toBe(true);
  await page.waitForTimeout(300);

  expect(logs.filter((line) => line.includes("Hammock"))).toEqual([]);
});

test("the side panel row count follows lifetime hits and reset", async ({
  context,
  extensionId,
}) => {
  await extensionId;
  await seed(context, makeState());
  const page = await openFixture(context);
  const tabId = await tabIdFor(context);

  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await expect(
    panel.getByRole("switch", { name: "Enable Users" }),
  ).toBeVisible();
  await expect(panel.getByTitle("0 hits")).toBeVisible();

  await fetchUsers(page);
  await expect(panel.getByTitle("1 hit")).toBeVisible();
  await expect.poll(() => badgeText(context, tabId)).toBe("1");

  await panel.getByRole("button", { name: "Group menu" }).click();
  await panel.getByRole("menuitem", { name: "Reset counters" }).click();

  await expect(panel.getByTitle("0 hits")).toBeVisible();
  await expect.poll(() => badgeText(context, tabId)).toBe("");
  await expect.poll(() => endpointCount(context, tabId, "lifetime")).toBe(0);
});

test("the popup row count follows the tab hits", async ({
  context,
  extensionId,
}) => {
  await extensionId;
  await seed(context, makeState());
  const page = await openFixture(context);
  const tabId = await tabIdFor(context);

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html?tab=${tabId}`);
  await expect(
    popup.getByRole("switch", { name: "Enable Users" }),
  ).toBeVisible();
  await expect(popup.getByTitle("0 hits")).toBeVisible();

  await fetchUsers(page);
  await expect(popup.getByTitle("1 hit")).toBeVisible();
});
