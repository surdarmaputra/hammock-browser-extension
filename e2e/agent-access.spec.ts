import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { freePort, startMcpServer } from "./mcp-helpers";

// Evaluated in the extension service worker, where `chrome` exists at runtime.
declare const chrome: {
  storage: {
    local: { get(key: string): Promise<Record<string, unknown>> };
  };
};

interface AgentSettings {
  enabled: boolean;
  port: number;
}

test.setTimeout(90_000);

async function readAgentSettings(
  context: BrowserContext,
): Promise<AgentSettings | null> {
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  const stored = await worker.evaluate(async () => {
    const items = await chrome.storage.local.get("hammock:agent");
    return items["hammock:agent"] ?? null;
  });
  return stored as AgentSettings | null;
}

async function openAgentAccess(page: Page) {
  await page.getByRole("button", { name: "Agent access: off" }).click();
  return page.getByRole("dialog", { name: "Agent access" });
}

test("agent access toggle persists in storage", async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await expect(
    page.getByRole("button", { name: "Agent access: off" }),
  ).toBeVisible();
  const dialog = await openAgentAccess(page);

  const toggle = dialog.getByRole("switch", {
    name: "Allow agents to connect",
  });
  await expect(toggle).toHaveAttribute("aria-checked", "false");

  await toggle.click();

  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect
    .poll(async () => (await readAgentSettings(context))?.enabled)
    .toBe(true);

  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(
    page.getByRole("button", { name: "Agent access: waiting" }),
  ).toBeVisible();
});

test("invalid port shows an error and keeps the saved port", async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  const dialog = await openAgentAccess(page);

  const port = dialog.getByLabel("Port");
  await port.fill("18000");
  await port.press("Enter");
  await expect
    .poll(async () => (await readAgentSettings(context))?.port)
    .toBe(18000);

  await port.fill("70000");
  await expect(
    dialog.getByText("Enter a port between 1024 and 65535."),
  ).toBeVisible();
  await port.press("Enter");

  await expect
    .poll(async () => (await readAgentSettings(context))?.port)
    .toBe(18000);
});

test("status reads Connected when hammock-mcp runs on the saved port", async ({
  context,
  extensionId,
}) => {
  const port = await freePort();
  const server = await startMcpServer(port);

  try {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    const dialog = await openAgentAccess(page);

    const portInput = dialog.getByLabel("Port");
    await portInput.fill(String(port));
    await portInput.press("Enter");
    await expect
      .poll(async () => (await readAgentSettings(context))?.port)
      .toBe(port);

    await dialog
      .getByRole("switch", { name: "Allow agents to connect" })
      .click();

    await expect(dialog.getByText("Connected", { exact: true })).toBeVisible({
      timeout: 20_000,
    });
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(
      page.getByRole("button", { name: "Agent access: connected" }),
    ).toBeVisible();
  } finally {
    await server.stop();
  }
});
