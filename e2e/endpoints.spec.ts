import type { BrowserContext } from "@playwright/test";
import { z } from "zod";

import { expect, test } from "./fixtures";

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
