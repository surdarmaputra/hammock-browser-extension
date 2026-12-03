import type { BrowserContext, Page, Worker } from "@playwright/test";
import { z } from "zod";

import { expect, test } from "./fixtures";

declare const chrome: {
  storage: { local: { set(items: Record<string, unknown>): Promise<void> } };
};

function mockVariant(id: string) {
  return {
    id,
    name: "Default",
    conditions: null,
    response: {
      kind: "mock",
      status: 200,
      statusText: "",
      headers: [],
      body: { type: "json", content: "{}" },
      delay: { mode: "none" },
    },
  };
}

function endpoint(
  id: string,
  name: string,
  method: string,
  url: string,
  urlMatch: "path" | "regex" = "path",
) {
  return {
    id,
    name,
    enabled: true,
    method,
    url,
    urlMatch,
    tags: [],
    selection: "active",
    activeVariantId: `${id}-variant`,
    variants: [mockVariant(`${id}-variant`)],
  };
}

function group(id: string, name: string, endpoints: unknown[]) {
  return {
    id,
    name,
    enabled: true,
    sites: ["http://localhost/*"],
    variables: [],
    environments: [],
    activeEnvironmentId: null,
    endpoints,
    createdAt: 1,
    updatedAt: 1,
  };
}

function seededState(groups: unknown[]) {
  return {
    schemaVersion: 1,
    settings: { enabled: true, logLevel: "hits" },
    globalVariables: [],
    groups,
  };
}

const StoredStateSchema = z.object({
  groups: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      endpoints: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          enabled: z.boolean(),
          method: z.string(),
          url: z.string(),
        }),
      ),
    }),
  ),
});

async function seed(context: BrowserContext, state: unknown): Promise<void> {
  const worker: Worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  await worker.evaluate(
    (value) => chrome.storage.local.set({ "hammock:state": value }),
    state,
  );
}

async function readState(page: Page) {
  const state = await page.evaluate(() => {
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
  return StoredStateSchema.parse(state["hammock:state"]);
}

async function openSourceGroup(page: Page, extensionId: string): Promise<void> {
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await expect(page.getByRole("button", { name: "Group menu" })).toContainText(
    "Source",
  );
}

test("moves selected endpoints to the end of another group", async ({
  context,
  extensionId,
}) => {
  await seed(
    context,
    seededState([
      group("source", "Source", [
        endpoint("users", "Users", "GET", "/users"),
        endpoint("orders", "Orders", "GET", "/orders"),
        endpoint("health", "Health", "GET", "/health"),
      ]),
      group("target", "Target", [
        endpoint("target-users", "Target users", "GET", "/target/users"),
      ]),
    ]),
  );
  const page = await context.newPage();
  await openSourceGroup(page, extensionId);

  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByRole("checkbox", { name: "Select Orders" }).check();
  await page.getByRole("checkbox", { name: "Select Users" }).check();
  await expect(page.getByText("2 selected")).toBeVisible();

  await page.getByRole("button", { name: "Move to group…" }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "Move 2 endpoints" }),
  ).toBeVisible();
  await dialog.getByRole("combobox", { name: "Target group" }).click();
  await page.getByRole("option", { name: "Target" }).click();
  await dialog.getByRole("button", { name: "Move", exact: true }).click();
  await expect(dialog).toBeHidden();

  const { groups } = await readState(page);
  const source = groups.find((entry) => entry.id === "source");
  const target = groups.find((entry) => entry.id === "target");
  expect(source?.endpoints.map((item) => item.id)).toEqual(["health"]);
  expect(target?.endpoints.map((item) => item.id)).toEqual([
    "target-users",
    "users",
    "orders",
  ]);
});

test("warns when a moved endpoint duplicates one in the target", async ({
  context,
  extensionId,
}) => {
  await seed(
    context,
    seededState([
      group("source", "Source", [endpoint("users", "Users", "GET", "/users")]),
      group("target", "Target", [
        endpoint("existing-users", "Existing users", "GET", "/users"),
      ]),
    ]),
  );
  const page = await context.newPage();
  await openSourceGroup(page, extensionId);

  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByRole("checkbox", { name: "Select Users" }).check();
  await page.getByRole("button", { name: "Move to group…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Target group" }).click();
  await page.getByRole("option", { name: "Target" }).click();

  await expect(
    dialog.getByText(
      "1 endpoint already exists in Target with the same method and URL. Both are kept; the existing one keeps matching first.",
    ),
  ).toBeVisible();
});

test("select all only selects the endpoints visible after search", async ({
  context,
  extensionId,
}) => {
  await seed(
    context,
    seededState([
      group("source", "Source", [
        endpoint("users", "Users", "GET", "/users"),
        endpoint("orders", "Orders", "GET", "/orders"),
        endpoint("health", "Health", "GET", "/health"),
      ]),
      group("target", "Target", []),
    ]),
  );
  const page = await context.newPage();
  await openSourceGroup(page, extensionId);

  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByLabel("Search endpoints").fill("users");
  await page.getByRole("checkbox", { name: "Select all endpoints" }).check();

  await expect(page.getByText("1 selected")).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Select Users" }),
  ).toBeChecked();

  await page.getByLabel("Search endpoints").fill("");
  await expect(page.getByText("1 selected")).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Select Orders" }),
  ).not.toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: "Select Health" }),
  ).not.toBeChecked();
});

test("turns the selected endpoints off and on again", async ({
  context,
  extensionId,
}) => {
  await seed(
    context,
    seededState([
      group("source", "Source", [
        endpoint("users", "Users", "GET", "/users"),
        endpoint("orders", "Orders", "GET", "/orders"),
        endpoint("health", "Health", "GET", "/health"),
      ]),
    ]),
  );
  const page = await context.newPage();
  await openSourceGroup(page, extensionId);

  // Bulk actions work with a single group, where a move has no target.
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByRole("checkbox", { name: "Select Users" }).check();
  await page.getByRole("checkbox", { name: "Select Orders" }).check();
  await page.getByRole("button", { name: "Disable", exact: true }).click();

  await expect(
    page.getByRole("switch", { name: "Enable Users" }),
  ).not.toBeChecked();
  await expect(
    page.getByRole("switch", { name: "Enable Orders" }),
  ).not.toBeChecked();
  await expect(
    page.getByRole("switch", { name: "Enable Health" }),
  ).toBeChecked();
  await expect(page.getByText("2 selected")).toBeVisible();
  expect(
    (await readState(page)).groups[0]?.endpoints.map((item) => item.enabled),
  ).toEqual([false, false, true]);

  await page.getByRole("button", { name: "Enable", exact: true }).click();

  await expect(
    page.getByRole("switch", { name: "Enable Users" }),
  ).toBeChecked();
  await expect(
    page.getByRole("switch", { name: "Enable Orders" }),
  ).toBeChecked();
  expect(
    (await readState(page)).groups[0]?.endpoints.map((item) => item.enabled),
  ).toEqual([true, true, true]);
});

test("deletes the selected endpoints after confirmation", async ({
  context,
  extensionId,
}) => {
  await seed(
    context,
    seededState([
      group("source", "Source", [
        endpoint("users", "Users", "GET", "/users"),
        endpoint("orders", "Orders", "GET", "/orders"),
        endpoint("health", "Health", "GET", "/health"),
      ]),
    ]),
  );
  const page = await context.newPage();
  await openSourceGroup(page, extensionId);

  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByRole("checkbox", { name: "Select Users" }).check();
  await page.getByRole("checkbox", { name: "Select Orders" }).check();
  await page.getByRole("button", { name: "Delete", exact: true }).click();

  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "Delete 2 endpoints?" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  expect(
    (await readState(page)).groups[0]?.endpoints.map((item) => item.id),
  ).toEqual(["users", "orders", "health"]);

  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(dialog).toBeHidden();

  expect(
    (await readState(page)).groups[0]?.endpoints.map((item) => item.id),
  ).toEqual(["health"]);
  await expect(
    page.getByRole("checkbox", { name: "Select Users" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Select", exact: true }),
  ).toBeVisible();
});
