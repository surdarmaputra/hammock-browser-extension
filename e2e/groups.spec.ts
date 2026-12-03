import { expect, test } from "./fixtures";

test("manages groups and environments and persists across reloads", async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);

  const groupMenu = page.getByRole("button", { name: "Group menu" });
  const environment = page.getByRole("combobox", { name: "Environment" });
  const master = page.getByRole("switch", { name: "Hammock enabled" });

  await groupMenu.click();
  await page.getByRole("menuitem", { name: "New group" }).click();

  const createDialog = page.getByRole("dialog");
  await createDialog.getByLabel("Group name").fill("Payments");
  await createDialog.getByRole("button", { name: "Create" }).click();

  await expect(groupMenu).toContainText("Payments");
  await expect(page.getByText("No endpoints in this group.")).toBeVisible();

  await groupMenu.click();
  await page.getByRole("menuitem", { name: "Rename group" }).click();
  const renameDialog = page.getByRole("dialog");
  await renameDialog.getByLabel("Group name").fill("Payments API");
  await renameDialog.getByRole("button", { name: "Save" }).click();
  await expect(groupMenu).toContainText("Payments API");

  await page.getByRole("tab", { name: "Group" }).click();
  await expect(page.getByRole("textbox", { name: "Group name" })).toHaveValue(
    "Payments API",
  );
  await expect(
    page.getByText("http://localhost/*", { exact: true }),
  ).toBeVisible();
  await expect(environment).toHaveText("local");

  await page.getByRole("button", { name: "Add environment" }).click();
  const environmentDialog = page.getByRole("dialog");
  await environmentDialog.getByLabel("Environment name").fill("staging");
  await environmentDialog
    .getByLabel("Base URL")
    .fill("https://staging.example.com");
  await environmentDialog.getByRole("button", { name: "Add" }).click();

  await expect(environment).toHaveText("staging");
  await expect(
    page.getByRole("textbox", { name: "Environment name" }),
  ).toHaveValue("staging");
  await expect(page.getByRole("textbox", { name: "Base URL" })).toHaveValue(
    "https://staging.example.com",
  );

  await environment.click();
  await page.getByRole("option", { name: "local" }).click();
  await expect(environment).toHaveText("local");
  await expect(page.getByRole("textbox", { name: "Base URL" })).toHaveValue(
    "http://localhost:3000",
  );
  await environment.click();
  await page.getByRole("option", { name: "staging" }).click();
  await expect(environment).toHaveText("staging");

  await expect(master).toHaveAttribute("aria-checked", "true");
  await master.click();
  await expect(master).toHaveAttribute("aria-checked", "false");

  await page.reload();

  await expect(page.getByRole("button", { name: "Group menu" })).toContainText(
    "Payments API",
  );
  await expect(page.getByRole("combobox", { name: "Environment" })).toHaveText(
    "staging",
  );
  await expect(
    page.getByRole("switch", { name: "Hammock enabled" }),
  ).toHaveAttribute("aria-checked", "false");
  await expect(page.getByRole("textbox", { name: "Group name" })).toHaveValue(
    "Payments API",
  );
  await expect(
    page.getByRole("textbox", { name: "Environment name" }),
  ).toHaveValue("staging");
  await expect(page.getByRole("textbox", { name: "Base URL" })).toHaveValue(
    "https://staging.example.com",
  );

  const dashboard = await context.newPage();
  await dashboard.goto(`chrome-extension://${extensionId}/dashboard.html`);
  await expect(
    dashboard.getByRole("separator", { name: "Resize group list" }),
  ).toBeVisible();
  await dashboard.getByRole("button", { name: "Payments API" }).click();
  await expect(
    dashboard.getByText("No endpoints in this group."),
  ).toBeVisible();
});

test("shows a recovery notice when the stored state is unreadable", async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);

  await page.evaluate(
    (corrupt) =>
      new Promise<void>((resolve) => {
        const chromeApi = (
          globalThis as unknown as {
            chrome: {
              storage: {
                local: {
                  set(
                    items: Record<string, unknown>,
                    callback: () => void,
                  ): void;
                };
              };
            };
          }
        ).chrome;
        chromeApi.storage.local.set({ "hammock:state": corrupt }, () =>
          resolve(),
        );
      }),
    {
      schemaVersion: 1,
      settings: { enabled: "not-a-boolean" },
      globalVariables: [],
      groups: [],
    },
  );

  await page.reload();

  await expect(page.getByText("could not read the saved state")).toBeVisible();
});

test("creates a group and an environment from the prefilled defaults", async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);

  const groupMenu = page.getByRole("button", { name: "Group menu" });
  await groupMenu.click();
  await page.getByRole("menuitem", { name: "New group" }).click();

  const createDialog = page.getByRole("dialog");
  await expect(createDialog.getByLabel("Group name")).toHaveValue(
    "Untitled group",
  );
  await createDialog.getByRole("button", { name: "Create" }).click();
  await expect(groupMenu).toContainText("Untitled group");

  await page.getByRole("tab", { name: "Group" }).click();
  await page.getByRole("button", { name: "Add environment" }).click();

  const environmentDialog = page.getByRole("dialog");
  await expect(environmentDialog.getByLabel("Environment name")).toHaveValue(
    "Environment 2",
  );
  await expect(environmentDialog.getByLabel("Base URL")).toHaveValue(
    "http://localhost:3000",
  );
  await environmentDialog.getByRole("button", { name: "Add" }).click();

  await expect(page.getByRole("combobox", { name: "Environment" })).toHaveText(
    "Environment 2",
  );
  await expect(page.getByRole("textbox", { name: "Base URL" })).toHaveValue(
    "http://localhost:3000",
  );
});

test("group switch on the toolbar reports and persists the off state", async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);

  const groupMenu = page.getByRole("button", { name: "Group menu" });
  await groupMenu.click();
  await page.getByRole("menuitem", { name: "New group" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Create" })
    .click();
  await expect(groupMenu).toContainText("Untitled group");

  const groupSwitch = page.getByRole("switch", { name: "Group enabled" });
  await expect(groupSwitch).toHaveAttribute("aria-checked", "true");
  await groupSwitch.click();
  await expect(groupSwitch).toHaveAttribute("aria-checked", "false");
  await expect(groupMenu).toContainText("Off");

  await groupMenu.click();
  const groupItem = page.getByRole("menuitem", { name: /Untitled group/ });
  await expect(groupItem).toContainText("Off");
  await groupItem.click();

  await page.reload();
  await expect(
    page.getByRole("switch", { name: "Group enabled" }),
  ).toHaveAttribute("aria-checked", "false");
  await expect(page.getByRole("button", { name: "Group menu" })).toContainText(
    "Off",
  );
});
