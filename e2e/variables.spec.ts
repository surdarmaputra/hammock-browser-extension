import type { BrowserContext, Page, Worker } from "@playwright/test";
import { z } from "zod";

import { expect, test } from "./fixtures";

// `chrome` exists at runtime inside the extension service worker; this is its
// compile-time shape for the evaluate callbacks below.
declare const chrome: {
  storage: {
    local: {
      get(key: string): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
    };
  };
  scripting: {
    getRegisteredContentScripts(): Promise<
      { id: string; matches?: string[] }[]
    >;
  };
};

const VariableSchema = z.object({ key: z.string(), value: z.string() });
const StateSchema = z.object({
  globalVariables: z.array(VariableSchema),
  groups: z.array(
    z.object({
      environments: z.array(
        z.object({ id: z.string(), variables: z.array(VariableSchema) }),
      ),
    }),
  ),
});

const BASE = "http://localhost:4317";

interface FetchPayload {
  status: number;
  mocked: string | null;
  body: Record<string, unknown>;
}

function variable(id: string, key: string, value: string) {
  return { id, key, value, enabled: true };
}

function makeState() {
  return {
    schemaVersion: 1,
    settings: { enabled: true, logLevel: "hits" },
    globalVariables: [
      variable("global-region", "region", "global-region"),
      variable("global-team", "team", "global-team"),
    ],
    groups: [
      {
        id: "group-1",
        name: "Local",
        enabled: true,
        sites: ["http://localhost/*"],
        variables: [
          variable("group-region", "region", "group-region"),
          variable("group-team", "team", "core"),
        ],
        environments: [
          {
            id: "env-local",
            name: "local",
            variables: [
              variable("local-base", "baseUrl", `${BASE}/api/local`),
              variable("local-region", "region", "local-region"),
            ],
          },
          {
            id: "env-staging",
            name: "staging",
            variables: [
              variable("staging-base", "baseUrl", `${BASE}/api/staging`),
              variable("staging-region", "region", "staging-region"),
            ],
          },
        ],
        activeEnvironmentId: "env-local",
        endpoints: [
          endpoint("endpoint-1", "Users", "{{baseUrl}}/users"),
          endpoint(
            "endpoint-2",
            "Unknown variable",
            "{{baseUrl}}/{{missing}}/users",
          ),
        ],
        createdAt: 0,
        updatedAt: 0,
      },
    ],
  };
}

function endpoint(id: string, name: string, url: string) {
  return {
    id,
    name,
    enabled: true,
    method: "GET",
    url,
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
          headers: [
            {
              id: "variant-1-header",
              key: "x-hammock",
              value: "variant-1",
              enabled: true,
            },
          ],
          body: { type: "json", content: '{"mocked":true}' },
          delay: { mode: "none" },
        },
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

async function readState(context: BrowserContext) {
  const stored = await workerFor(context).evaluate(async () => {
    const result = await chrome.storage.local.get("hammock:state");
    return result["hammock:state"] ?? null;
  });
  return StateSchema.parse(stored);
}

async function callFetch(page: Page, path: string): Promise<FetchPayload> {
  return page.evaluate(async (target) => {
    const response = await fetch(target);
    return {
      status: response.status,
      mocked: response.headers.get("x-hammock"),
      body: (await response.json()) as Record<string, unknown>,
    };
  }, path);
}

async function switchEnvironment(page: Page, name: string): Promise<void> {
  await page.getByRole("combobox", { name: "Environment" }).click();
  await page.getByRole("option", { name }).click();
}

test("variables scopes, overrides and resolved previews follow the environment", async ({
  context,
  extensionId,
}) => {
  await extensionId;
  await seed(context, makeState());
  await expect
    .poll(() => registeredSites(context))
    .toContain("http://localhost/*");

  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await expect(page.getByRole("tab", { name: "Mocks" })).toBeVisible();

  // The toolbar entry opens the view.
  await page.getByRole("button", { name: "Variables" }).click();
  await expect(
    page.getByRole("group", { name: "Global variables" }),
  ).toBeVisible();
  await expect(
    page.getByRole("group", { name: "Group variables" }),
  ).toBeVisible();
  await expect(
    page.getByRole("group", { name: "Environment variables" }),
  ).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Variables environment" }),
  ).toHaveText("local");

  // Narrower scopes shadow global and group rows.
  await expect(page.getByText("overridden by environment")).toHaveCount(2);
  await expect(page.getByText("overridden by group")).toHaveCount(1);

  // Edits reach the stored state.
  const globalRows = page.getByRole("group", { name: "Global variables" });
  await globalRows.getByPlaceholder("Value").first().fill("global-region-2");
  await expect
    .poll(async () => (await readState(context)).globalVariables[0]?.value)
    .toBe("global-region-2");

  await page.getByRole("tab", { name: "Mocks" }).click();
  await page.locator('a[href="#/mocks/endpoint-1"]').click();
  await expect(page.locator('[aria-label="Resolved URL"]')).toHaveText(
    `${BASE}/api/local/users`,
  );

  // Switching the environment resolves the same template differently.
  await switchEnvironment(page, "staging");
  await expect(page.locator('[aria-label="Resolved URL"]')).toHaveText(
    `${BASE}/api/staging/users`,
  );

  // Row hover shows the resolved URL.
  await page.getByRole("button", { name: "Back to endpoints" }).click();
  await page.locator('a[href="#/mocks/endpoint-1"]').hover();
  await expect(page.getByRole("tooltip")).toContainText(
    `${BASE}/api/staging/users`,
  );

  // Unknown names stay in the URL and are called out in danger.
  await page.locator('a[href="#/mocks/endpoint-2"]').click();
  const unknown = page.locator('[aria-label="Resolved URL"] .text-danger');
  await expect(unknown).toHaveText("{{missing}}");
  await expect(unknown).toHaveCSS("color", "rgb(180, 35, 24)");
  await expect(
    page.getByText(/Unknown variable \{\{missing\}\}\./),
  ).toBeVisible();

  // The active environment decides which path is mocked without a reload.
  const fixture = await context.newPage();
  await fixture.goto("/fetch.html");

  const staging = await callFetch(fixture, "/api/staging/users");
  expect(staging.mocked).toBe("variant-1");
  expect(staging.body).toEqual({ mocked: true });
  const localReal = await callFetch(fixture, "/api/local/users");
  expect(localReal.mocked).toBeNull();
  expect(localReal.body).toEqual({
    real: true,
    method: "GET",
    path: "/api/local/users",
  });

  await switchEnvironment(page, "local");
  await expect
    .poll(async () => (await callFetch(fixture, "/api/local/users")).mocked)
    .toBe("variant-1");
  await expect
    .poll(async () => (await callFetch(fixture, "/api/staging/users")).mocked)
    .toBeNull();
});
