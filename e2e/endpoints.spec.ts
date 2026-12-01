import type { BrowserContext, Page, Worker } from "@playwright/test";
import { z } from "zod";

import { expect, test } from "./fixtures";

// `chrome` exists at runtime inside the extension service worker; this is its
// compile-time shape for the evaluate callbacks below.
declare const chrome: {
  storage: { local: { set(items: Record<string, unknown>): Promise<void> } };
  tabs: { query(query: { url?: string }): Promise<{ id?: number }[]> };
  scripting: {
    getRegisteredContentScripts(): Promise<
      { id: string; matches?: string[] }[]
    >;
  };
};

const FIXTURE_URL = "http://localhost:4317/fetch.html";

interface FetchPayload {
  status: number;
  body: Record<string, unknown>;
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

function runtimeState() {
  return {
    schemaVersion: 1,
    settings: { enabled: true, logLevel: "hits" },
    globalVariables: [],
    groups: [
      {
        id: "group-1",
        name: "Local",
        enabled: true,
        sites: ["http://localhost:4317/*"],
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
        endpoints: [],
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

/** Playwright tabs are not scriptable from the page, so ask the worker. */
async function tabIdFor(context: BrowserContext): Promise<number> {
  const id = await workerFor(context).evaluate(async (pattern) => {
    const tabs = await chrome.tabs.query({ url: pattern });
    return tabs.find((tab) => typeof tab.id === "number")?.id ?? null;
  }, "http://localhost:4317/*");
  if (id === null) throw new Error(`no tab matching ${FIXTURE_URL}`);
  return id;
}

async function fetchNow(page: Page, path?: string): Promise<FetchPayload> {
  return page.evaluate((requestPath) => {
    const pageWindow = window as unknown as {
      fetchNow(path?: string): Promise<FetchPayload>;
    };
    return pageWindow.fetchNow(requestPath);
  }, path);
}

const BodySchema = z.object({
  type: z.string(),
  content: z.string().optional(),
});

const VariantSchema = z.object({
  id: z.string(),
  name: z.string(),
  response: z.object({
    kind: z.string(),
    status: z.number().optional(),
    body: BodySchema.optional(),
  }),
});

const EndpointSchema = z.object({
  id: z.string(),
  name: z.string(),
  method: z.string(),
  url: z.string(),
  urlMatch: z.string(),
  enabled: z.boolean(),
  selection: z.string(),
  activeVariantId: z.string(),
  variants: z.array(VariantSchema),
});

const StateSchema = z.object({
  groups: z.array(z.object({ endpoints: z.array(EndpointSchema) })),
});

type StoredEndpoint = z.infer<typeof EndpointSchema>;

// The extension service worker exposes the MV3 Chrome API; this is the only
// surface the spec needs from that global.
interface ChromeGlobal {
  storage: {
    local: { get(key: string): Promise<Record<string, unknown>> };
  };
}

async function readState(
  context: BrowserContext,
): Promise<z.infer<typeof StateSchema>> {
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  const stored = await worker.evaluate(async () => {
    const browserGlobal = globalThis as unknown as { chrome: ChromeGlobal };
    const result =
      await browserGlobal.chrome.storage.local.get("hammock:state");
    return result["hammock:state"] ?? null;
  });
  return StateSchema.parse(stored);
}

async function firstEndpoint(
  context: BrowserContext,
): Promise<StoredEndpoint | undefined> {
  const state = await readState(context);
  return state.groups[0]?.endpoints[0];
}

test("creates an endpoint with variants, edits a response, switches active and disables", async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);

  await page.getByRole("button", { name: "Group menu" }).click();
  await page.getByRole("menuitem", { name: "New group" }).click();
  const createGroup = page.getByRole("dialog");
  await createGroup.getByLabel("Group name").fill("API");
  await createGroup.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("No endpoints in this group.")).toBeVisible();

  await page.getByRole("button", { name: "Add endpoint" }).click();
  const addEndpoint = page.getByRole("dialog");
  await expect(
    addEndpoint.getByRole("combobox", { name: "Method" }),
  ).toHaveText("GET");
  await addEndpoint
    .getByRole("textbox", { name: "URL", exact: true })
    .fill("{{baseUrl}}/api/users");
  await addEndpoint.getByRole("button", { name: "Add endpoint" }).click();

  await expect(
    page.getByRole("textbox", { name: "Endpoint name" }),
  ).toBeVisible();

  await expect
    .poll(async () => (await firstEndpoint(context))?.url)
    .toBe("{{baseUrl}}/api/users");
  await expect
    .poll(async () => (await firstEndpoint(context))?.method)
    .toBe("GET");
  await expect
    .poll(async () => (await firstEndpoint(context))?.urlMatch)
    .toBe("path");
  await expect
    .poll(async () => (await firstEndpoint(context))?.enabled)
    .toBe(true);

  await page.getByRole("button", { name: "Variant actions" }).click();
  await page.getByRole("menuitem", { name: "Rename variant" }).click();
  const renameVariant = page.getByRole("dialog");
  await renameVariant.getByLabel("Variant name").fill("List");
  await renameVariant.getByRole("button", { name: "Save" }).click();

  await expect
    .poll(async () => (await firstEndpoint(context))?.variants[0]?.name)
    .toBe("List");
  await expect
    .poll(
      async () => (await firstEndpoint(context))?.variants[0]?.response.status,
    )
    .toBe(200);

  await page.getByRole("button", { name: "Add variant" }).click();
  const addVariant = page.getByRole("dialog");
  await addVariant.getByLabel("Variant name").fill("Empty");
  await addVariant.getByRole("button", { name: "Add" }).click();

  await expect
    .poll(async () => (await firstEndpoint(context))?.variants.length)
    .toBe(2);
  await expect
    .poll(async () => (await firstEndpoint(context))?.variants[1]?.name)
    .toBe("Empty");
  await expect
    .poll(
      async () => (await firstEndpoint(context))?.variants[1]?.response.status,
    )
    .toBe(200);

  const bodyEditor = page.locator(".cm-content");
  await bodyEditor.fill("[]");

  await expect
    .poll(
      async () =>
        (await firstEndpoint(context))?.variants[1]?.response.body?.content,
    )
    .toBe("[]");

  await page.getByRole("button", { name: "Variant actions" }).click();
  await page.getByRole("menuitem", { name: "Set active" }).click();

  await expect
    .poll(async () => {
      const endpoint = await firstEndpoint(context);
      if (!endpoint) return false;
      return endpoint.activeVariantId === endpoint.variants[1]?.id;
    })
    .toBe(true);

  await page.getByRole("switch", { name: "Endpoint enabled" }).click();
  await expect
    .poll(async () => (await firstEndpoint(context))?.enabled)
    .toBe(false);

  await page.getByRole("button", { name: "Back to endpoints" }).click();
  await expect(page.getByText("{{baseUrl}}/api/users")).toBeVisible();
  await expect(
    page.getByRole("switch", { name: "Enable {{baseUrl}}/api/users" }),
  ).toHaveAttribute("aria-checked", "false");
});

test("adds a variant under the generated name when the name is cleared", async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);

  await page.getByRole("button", { name: "Group menu" }).click();
  await page.getByRole("menuitem", { name: "New group" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Create" })
    .click();

  await page.getByRole("button", { name: "Add endpoint" }).click();
  const addEndpoint = page.getByRole("dialog");
  await addEndpoint
    .getByRole("textbox", { name: "URL", exact: true })
    .fill("/api/users");
  await addEndpoint.getByRole("button", { name: "Add endpoint" }).click();

  await page.getByRole("button", { name: "Add variant" }).click();
  const addVariant = page.getByRole("dialog");
  await expect(addVariant.getByLabel("Variant name")).toHaveValue("Variant 2");
  await addVariant.getByLabel("Variant name").fill("");
  await addVariant.getByRole("button", { name: "Add" }).click();

  await expect
    .poll(async () =>
      (await firstEndpoint(context))?.variants.map((variant) => variant.name),
    )
    .toEqual(["Default", "Variant 2"]);
});

test("toggles endpoints and switches variants from the side panel", async ({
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

  const panel = await context.newPage();
  await panel.goto(
    `chrome-extension://${extensionId}/sidepanel.html?tab=${await tabIdFor(context)}`,
  );

  const endpointSwitch = panel.getByRole("switch", { name: "Enable Users" });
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

  const variant = panel.getByRole("combobox", { name: "Variant for Users" });
  await variant.click();
  await panel.getByRole("option", { name: "Variant 2" }).click();
  await expect(variant).toHaveText("Variant 2");
  await expect
    .poll(async () => (await fetchNow(page)).body)
    .toMatchObject({ mocked: true, variant: 2 });

  const environment = panel.getByRole("combobox", { name: "Environment" });
  await environment.click();
  await panel.getByRole("option", { name: "staging" }).click();
  await expect(environment).toHaveText("staging");
});

test("creates a mock from a url and response", async ({
  context,
  extensionId,
}) => {
  await extensionId;
  await seed(context, runtimeState());
  await expect
    .poll(() => registeredSites(context))
    .toContain("http://localhost:4317/*");

  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await panel.getByRole("button", { name: "Add endpoint" }).click();

  const dialog = panel.getByRole("dialog");
  await dialog
    .getByRole("textbox", { name: "URL", exact: true })
    .fill("{{baseUrl}}/api/users?role=admin");
  await dialog.getByLabel("Status").fill("201");
  await dialog.locator(".cm-content").fill('{"mocked":true}');
  await dialog.getByRole("button", { name: "Add endpoint" }).click();

  await expect
    .poll(async () => {
      const endpoint = await firstEndpoint(context);
      return {
        url: endpoint?.url,
        urlMatch: endpoint?.urlMatch,
        status: endpoint?.variants[0]?.response.status,
        body: endpoint?.variants[0]?.response.body,
      };
    })
    .toEqual({
      url: "{{baseUrl}}/api/users?role=admin",
      urlMatch: "path",
      status: 201,
      body: { type: "json", content: '{"mocked":true}' },
    });

  const page = await context.newPage();
  await page.goto("/fetch.html");

  const mocked = await fetchNow(page, "/api/users?role=admin");
  expect(mocked.status).toBe(201);
  expect(mocked.body).toEqual({ mocked: true });

  const real = await fetchNow(page, "/api/users?role=guest");
  expect(real.status).toBe(200);
  expect(real.body).toEqual({
    real: true,
    method: "GET",
    path: "/api/users",
  });
});
