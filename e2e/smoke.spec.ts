import { expect, test } from "./fixtures";

// `chrome` exists at runtime inside the extension service worker.
declare const chrome: {
  sidePanel: {
    getPanelBehavior(): Promise<{ openPanelOnActionClick?: boolean }>;
  };
  runtime: {
    getManifest(): { action?: { default_popup?: string } };
  };
};

test("side panel renders the app shell", async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);

  await expect(page.getByRole("button", { name: "Group menu" })).toBeVisible();
});

test("fixture page reaches the real API", async ({ context }) => {
  const page = await context.newPage();
  await page.goto("/ping.html");

  const result = page.locator("#result");
  await expect(result).not.toHaveText("pending");
  const payload = JSON.parse((await result.textContent()) ?? "null");
  expect(payload).toEqual({
    real: true,
    method: "GET",
    path: "/api/ping",
  });
});

test("the toolbar icon opens the side panel", async ({
  context,
  extensionId,
}) => {
  await extensionId;
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));

  await expect
    .poll(() =>
      worker.evaluate(
        async () =>
          (await chrome.sidePanel.getPanelBehavior()).openPanelOnActionClick,
      ),
    )
    .toBe(true);

  const defaultPopup = await worker.evaluate(
    () => chrome.runtime.getManifest().action?.default_popup ?? null,
  );
  expect(defaultPopup).toBeNull();
});
