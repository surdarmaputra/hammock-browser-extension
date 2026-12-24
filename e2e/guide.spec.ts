import { expect, test } from "./fixtures";

test("toolbar links to the user guide", async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);

  // Create a group so the full toolbar row (environment, test, agent, guide)
  // is rendered at the narrow side-panel width.
  await page.getByRole("button", { name: "Group menu" }).click();
  await page.getByRole("menuitem", { name: "New group" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Create" })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Environment" }),
  ).toBeVisible();

  const guide = page.getByRole("link", { name: "Guide" });
  await expect(guide).toBeVisible();
  await expect(guide).toHaveAttribute(
    "href",
    "https://usehammock.netlify.app/guide/",
  );
  await expect(guide).toHaveAttribute("target", "_blank");
  await expect(guide).toHaveAttribute("rel", "noopener noreferrer");

  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
