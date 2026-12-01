import type { BrowserContext, Page, Worker } from "@playwright/test";

import { expect, test } from "./fixtures";

// `chrome` exists at runtime inside the extension service worker; this is its
// compile-time shape for the evaluate callbacks below.
declare const chrome: {
  storage: { local: { set(items: Record<string, unknown>): Promise<void> } };
  scripting: {
    getRegisteredContentScripts(): Promise<
      { id: string; matches?: string[] }[]
    >;
  };
};

function mockVariant(
  id: string,
  name: string,
  body: unknown,
  options: { status?: number; conditions?: unknown } = {},
) {
  return {
    id,
    name,
    conditions: options.conditions ?? null,
    response: {
      kind: "mock",
      status: options.status ?? 200,
      statusText: "",
      headers: [
        { id: `${id}-header`, key: "x-hammock", value: id, enabled: true },
      ],
      body: { type: "json", content: JSON.stringify(body) },
      delay: { mode: "none" },
    },
  };
}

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
            id: "endpoint-plan",
            name: "Plan",
            enabled: true,
            method: "POST",
            url: "/api/plan",
            urlMatch: "path",
            tags: [],
            selection: "active",
            activeVariantId: "variant-plan-free",
            variants: [
              mockVariant(
                "variant-plan-premium",
                "Premium",
                {
                  variant: "premium",
                  greeting: "{{request.body.plan}}",
                },
                {
                  status: 201,
                  conditions: {
                    id: "conditions-plan",
                    op: "and",
                    items: [
                      {
                        id: "condition-plan",
                        source: "body-json",
                        key: "plan",
                        operator: "equals",
                        value: "premium",
                        caseSensitive: false,
                      },
                    ],
                  },
                },
              ),
              mockVariant("variant-plan-free", "Free", { variant: "free" }),
            ],
          },
          {
            id: "endpoint-plant",
            name: "Plant",
            enabled: true,
            method: "POST",
            url: "/api/plant",
            urlMatch: "path",
            tags: [],
            selection: "active",
            activeVariantId: "variant-plant",
            variants: [
              mockVariant("variant-plant", "Default", { plant: true }),
            ],
          },
          {
            id: "endpoint-other",
            name: "Other",
            enabled: true,
            method: "POST",
            url: "/other",
            urlMatch: "path",
            tags: [],
            selection: "active",
            activeVariantId: "variant-other",
            variants: [
              mockVariant("variant-other", "Default", { other: true }),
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

async function openTestView(
  context: BrowserContext,
  extensionId: string,
): Promise<Page> {
  await extensionId;
  await seed(context, makeState());
  await expect
    .poll(() => registeredSites(context))
    .toContain("http://localhost/*");

  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await page.getByRole("button", { name: "Test a request" }).click();
  await expect(
    page.getByRole("heading", { name: "Test a request" }),
  ).toBeVisible();
  return page;
}

async function chooseMethod(page: Page, method: string): Promise<void> {
  await page.getByRole("combobox", { name: "Request method" }).click();
  await page.getByRole("option", { name: method }).click();
}

async function fillHeaders(page: Page): Promise<void> {
  const editor = page.getByRole("group", { name: "Request headers" });
  await editor.getByPlaceholder("Key").fill("content-type");
  await editor.getByPlaceholder("Value").first().fill("application/json");
}

test("test a request shows the conditional variant, trace and rendered response, then candidates", async ({
  context,
  extensionId,
}) => {
  const page = await openTestView(context, extensionId);

  // The page URL defaults to the current group's site, as a concrete URL.
  await expect(page.getByRole("textbox", { name: "Page URL" })).toHaveValue(
    "http://localhost/",
  );

  await chooseMethod(page, "POST");
  await page.getByRole("textbox", { name: "Request URL" }).fill("/api/plan");
  await fillHeaders(page);
  await page.locator(".cm-content").fill('{"plan":"premium"}');

  // Conditional variant wins, with the reason and the passing condition.
  await expect(
    page.getByText("Variant Premium", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(/conditions matched: body-json "plan" equals "premium"/),
  ).toBeVisible();
  await expect(
    page.getByText('pass: body-json "plan" equals "premium"', {
      exact: true,
    }),
  ).toBeVisible();

  // The rendered response uses the variant status, headers and templating.
  await expect(page.getByText("201", { exact: true })).toBeVisible();
  await expect(page.getByText("Created", { exact: true })).toBeVisible();
  await expect(page.getByText("x-hammock:", { exact: true })).toBeVisible();
  await expect(
    page.getByText('{"variant":"premium","greeting":"premium"}', {
      exact: true,
    }),
  ).toBeVisible();

  // A failed condition leaves the active variant and explains the failure.
  await page.locator(".cm-content").fill('{"plan":"free"}');
  await expect(page.getByText("Variant Free", { exact: true })).toBeVisible();
  await expect(page.getByText("active variant", { exact: true })).toBeVisible();
  await expect(
    page.getByText('fail: body-json "plan" equals "premium" (got "free")', {
      exact: true,
    }),
  ).toBeVisible();

  // A non-matching URL lists the nearest same-method candidates.
  await page.getByRole("textbox", { name: "Request URL" }).fill("/api/plans");
  await expect(page.getByText("No endpoint matches.")).toBeVisible();
  await expect(page.getByText("Nearest candidates")).toBeVisible();
  await expect(page.getByText("/api/plan", { exact: true })).toBeVisible();
  await expect(page.getByText("/api/plant", { exact: true })).toBeVisible();
  await expect(page.getByText("Plan · Local")).toBeVisible();

  // Candidates are restricted to the request method.
  await chooseMethod(page, "DELETE");
  await expect(page.getByText("No endpoint matches.")).toBeVisible();
  await expect(
    page.getByText("No endpoint with this method exists", { exact: false }),
  ).toBeVisible();
  await expect(page.getByText("/api/plan", { exact: true })).toHaveCount(0);
});
