import fs from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";

import type { BrowserContext, Page, Worker } from "@playwright/test";

import { expect, test } from "./fixtures";

const variant = {
  id: "variant",
  name: "Default",
  conditions: null,
  response: {
    kind: "mock",
    status: 200,
    statusText: "",
    headers: [],
    body: { type: "json", content: '{"ok":true}' },
    delay: { mode: "none" },
  },
};

const group = {
  id: "group",
  name: "Payments",
  enabled: true,
  sites: ["http://localhost/*"],
  variables: [],
  environments: [{ id: "environment", name: "local", variables: [] }],
  activeEnvironmentId: "environment",
  endpoints: [
    {
      id: "endpoint",
      name: "List users",
      enabled: true,
      method: "GET",
      url: "/users",
      urlMatch: "path",
      tags: [],
      selection: "active",
      activeVariantId: "variant",
      variants: [variant],
    },
  ],
  createdAt: 1,
  updatedAt: 1,
};

const seededState = {
  schemaVersion: 1,
  settings: { enabled: true, logLevel: "hits" },
  globalVariables: [],
  groups: [group],
};

interface StoredState {
  groups: {
    name: string;
    endpoints: {
      method: string;
      url: string;
      variants: { name: string }[];
    }[];
  }[];
}

async function seed(context: BrowserContext, state: unknown): Promise<void> {
  const worker: Worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  await worker.evaluate(async (value) => {
    const chromeApi = (
      globalThis as unknown as {
        chrome: {
          storage: {
            local: { set(items: Record<string, unknown>): Promise<void> };
          };
        };
      }
    ).chrome;
    await chromeApi.storage.local.set({ "hammock:state": value });
  }, state);
}

async function readGroups(page: Page): Promise<StoredState["groups"]> {
  const stored = await page.evaluate(() => {
    const storage = (
      globalThis as unknown as {
        chrome: {
          storage: {
            local: {
              get(
                keys: string[],
                callback: (items: Record<string, unknown>) => void,
              ): void;
            };
          };
        };
      }
    ).chrome.storage.local;
    const { promise, resolve } =
      Promise.withResolvers<Record<string, unknown>>();
    storage.get(["hammock:state"], resolve);
    return promise;
  });
  return (stored["hammock:state"] as StoredState).groups;
}

test("exports a group and imports the file as a new group", async ({
  context,
  extensionId,
}) => {
  await seed(context, seededState);

  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);

  const groupMenu = page.getByRole("button", { name: "Group menu" });
  await expect(groupMenu).toContainText("Payments");

  await groupMenu.click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Export group" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("hammock-payments.json");

  const exportPath = test.info().outputPath("hammock-payments.json");
  await download.saveAs(exportPath);
  const exported = JSON.parse(await fs.readFile(exportPath, "utf8"));

  expect(exported.format).toBe("hammock");
  expect(exported.version).toBe(1);
  expect(exported.groups).toHaveLength(1);
  expect(exported.groups[0].name).toBe("Payments");
  expect(exported.groups[0].endpoints).toHaveLength(1);

  await groupMenu.click();
  await page.getByRole("menuitem", { name: "Import" }).click();

  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Import file").setInputFiles(exportPath);
  await expect(
    dialog.getByRole("checkbox", { name: "Include GET /users" }),
  ).toBeChecked();

  await dialog.getByLabel("New group name").fill("Payments imported");
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect(dialog).toBeHidden();

  await expect(groupMenu).toContainText("Payments imported");

  const groups = await readGroups(page);
  const imported = groups.find((entry) => entry.name === "Payments imported");
  expect(imported).toBeDefined();
  expect(imported?.endpoints).toHaveLength(1);
  expect(imported?.endpoints[0]).toMatchObject({
    method: "GET",
    url: "/users",
  });
  expect(imported?.endpoints[0]?.variants).toHaveLength(1);
});

test("imports a Hammock file fetched from a URL", async ({
  context,
  extensionId,
}) => {
  await seed(context, seededState);

  const { promise: listening, resolve: onListening } =
    Promise.withResolvers<number>();
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        format: "hammock",
        version: 1,
        exportedAt: "2026-01-01T00:00:00.000Z",
        groups: [{ ...group, name: "Payments remote" }],
      }),
    );
  });
  server.listen(0, "127.0.0.1", () => {
    const address = server.address();
    if (address && typeof address === "object") onListening(address.port);
  });
  const port = await listening;

  try {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);

    await page.getByRole("button", { name: "Group menu" }).click();
    await page.getByRole("menuitem", { name: "Import" }).click();
    const dialog = page.getByRole("dialog");

    await dialog.getByRole("tab", { name: "URL" }).click();
    await dialog
      .getByLabel("Import URL")
      .fill(`http://127.0.0.1:${port}/hammock.json`);
    await dialog.getByRole("button", { name: "Load" }).click();

    await expect(
      dialog.getByRole("checkbox", { name: "Include GET /users" }),
    ).toBeChecked();
    await expect(dialog.getByLabel("New group name")).toHaveValue(
      "Payments remote",
    );

    await dialog.getByRole("button", { name: "Import", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Group menu" }),
    ).toContainText("Payments remote");
  } finally {
    const { promise: closed, resolve } = Promise.withResolvers<void>();
    server.close(() => resolve());
    await closed;
  }
});

test("imports pasted JSON into an existing group with variant merge", async ({
  context,
  extensionId,
}) => {
  await seed(context, seededState);

  const pasted = {
    format: "hammock",
    version: 1,
    exportedAt: "2026-01-01T00:00:00.000Z",
    groups: [
      {
        ...group,
        name: "Payments pasted",
        endpoints: [
          {
            ...group.endpoints[0],
            id: "pasted-endpoint",
            activeVariantId: "pasted-variant",
            variants: [
              { ...variant, id: "pasted-variant" },
              {
                ...variant,
                id: "rich-variant",
                name: "Rich",
                response: {
                  ...variant.response,
                  status: 201,
                  body: { type: "json", content: '{"created":true}' },
                },
              },
            ],
          },
          {
            ...group.endpoints[0],
            id: "pasted-orders",
            name: "Create order",
            method: "POST",
            url: "/orders",
          },
        ],
      },
    ],
  };

  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);

  await page.getByRole("button", { name: "Group menu" }).click();
  await page.getByRole("menuitem", { name: "Import" }).click();
  const dialog = page.getByRole("dialog");

  await dialog.getByRole("tab", { name: "Paste" }).click();
  await dialog
    .getByLabel("Paste import text")
    .fill(JSON.stringify(pasted, null, 2));
  await dialog.getByRole("button", { name: "Preview" }).click();
  await expect(
    dialog.getByRole("checkbox", { name: "Include GET /users" }),
  ).toBeChecked();

  await dialog.getByRole("radio", { name: "Existing group" }).click();
  await expect(dialog.getByText("Conflict")).toBeVisible();
  await expect(dialog.getByLabel("Decision for GET /users")).toContainText(
    "Merge variants",
  );

  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect(dialog).toBeHidden();

  const groups = await readGroups(page);
  const target = groups.find((entry) => entry.name === "Payments");
  expect(target?.endpoints).toHaveLength(2);
  expect(target?.endpoints[0]?.variants.map((item) => item.name)).toEqual([
    "Default",
    "Rich",
  ]);
  expect(target?.endpoints[1]).toMatchObject({
    method: "POST",
    url: "/orders",
  });
});

test("imports a YAML OpenAPI file from the file picker", async ({
  context,
  extensionId,
}) => {
  await seed(context, seededState);

  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);

  await page.getByRole("button", { name: "Group menu" }).click();
  await page.getByRole("menuitem", { name: "Import" }).click();
  const dialog = page.getByRole("dialog");

  await dialog.getByRole("combobox", { name: "Import format" }).click();
  await page.getByRole("option", { name: "OpenAPI / Swagger" }).click();

  const fileInput = dialog.getByLabel("Import file");
  await expect(fileInput).toHaveAttribute("accept", /\.yaml/);
  await expect(fileInput).toHaveAttribute("accept", /\.yml/);

  const yamlPath = test.info().outputPath("petstore.yml");
  await fs.copyFile(
    path.resolve("src/core/importers/__fixtures__/openapi/petstore-3.0.yaml"),
    yamlPath,
  );
  await fileInput.setInputFiles(yamlPath);

  await expect(
    dialog.getByRole("checkbox", {
      name: "Include GET {{baseUrl}}/pets/:petId",
    }),
  ).toBeChecked();
  await expect(dialog.getByLabel("New group name")).toHaveValue("Pet Store");

  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Group menu" })).toContainText(
    "Pet Store",
  );

  const groups = await readGroups(page);
  const imported = groups.find((entry) => entry.name === "Pet Store");
  expect(imported?.endpoints).toHaveLength(1);
  expect(imported?.endpoints[0]).toMatchObject({
    method: "GET",
    url: "{{baseUrl}}/pets/:petId",
  });
});
