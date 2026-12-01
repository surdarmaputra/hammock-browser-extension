import { expect, test } from "./fixtures";

test("side panel shows the Hammock title", async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);

  await expect(
    page.getByRole("heading", { level: 1, name: "Hammock" }),
  ).toBeVisible();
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
