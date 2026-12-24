// Renders the annotated feature screenshots used on the website
// (branding/guides/*.png) from the built extension, with the demo state of
// branding/src/demo-state.ts. Run through `pnpm guides`; pass a frame name to
// render only that one.
import type { Locator, Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { startServer } from "../e2e/server";
import { annotate, type Rect } from "./lib/annotate";
import {
  FIXTURE_PORT,
  launchExtension,
  openDashboard,
  openFixtureTab,
  openRequestLog,
  scrollTo,
  seedState,
} from "./lib/extension";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GUIDES_DIR = path.join(root, "branding/guides");

export const GUIDE_VIEWPORT = { width: 1100, height: 680 };
const SCALE = 2;

type Context = Parameters<typeof openDashboard>[0];

interface Frame {
  name: string;
  render: (context: Context, extensionId: string) => Promise<Page>;
  /** Draws the callouts once the page is in its final state. */
  notes: (page: Page) => Promise<void>;
}

async function box(target: Locator): Promise<Rect> {
  const rect = await target.first().boundingBox();
  if (rect === null) throw new Error("element is not visible");
  return rect;
}

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

const byRole = (
  page: Page,
  role: Parameters<Page["getByRole"]>[0],
  name: string,
) => page.getByRole(role, { name });

const STREAM_BODY = [
  '{"type":"start","query":"hammock"}',
  '{"type":"result","id":"prod_01","name":"Travel hammock"}',
  '{"type":"result","id":"prod_02","name":"Hammock stand"}',
  '{"type":"done"}',
].join("\n");

const FRAMES: Frame[] = [
  {
    name: "groups",
    render: (context, id) => openDashboard(context, id, "#/group"),
    notes: async (page) => {
      const list = await box(page.locator("ul").first());
      const menu = await box(byRole(page, "button", "Group menu"));
      const sites = union(
        await box(page.getByText("http://localhost/*")),
        await box(byRole(page, "button", "Add site")),
      );
      await annotate(page, [
        { kind: "box", target: list, pad: 0 },
        { kind: "badge", n: 1, target: list, corner: "tr" },
        {
          kind: "note",
          text: "one group\nper project",
          at: { x: 40, y: 330 },
          to: list,
          side: "bottom",
          bend: -0.3,
        },
        { kind: "box", target: menu },
        { kind: "badge", n: 2, target: menu, corner: "br" },
        {
          kind: "note",
          text: "rename, duplicate,\nexport, reorder",
          at: { x: 130, y: 190 },
          to: menu,
          side: "bottom",
          bend: 0.25,
        },
        { kind: "box", target: sites, pad: 8 },
        { kind: "badge", n: 3, target: sites, corner: "tl" },
        {
          kind: "note",
          text: "mocks run only on the sites you list",
          at: { x: 560, y: 284 },
          to: sites,
          side: "bottom",
          bend: 0.2,
        },
      ]);
    },
  },
  {
    name: "environments",
    render: (context, id) => openDashboard(context, id, "#/variables"),
    notes: async (page) => {
      const top = await box(byRole(page, "combobox", "Environment"));
      const section = await box(byRole(page, "combobox", "Environment").nth(1));
      const baseUrl = union(
        await box(page.locator("input[value='baseUrl']")),
        await box(page.locator("input[value='http://localhost:4317']")),
      );
      await annotate(page, [
        { kind: "box", target: top },
        { kind: "badge", n: 1, target: top, corner: "bl" },
        { kind: "box", target: section },
        { kind: "badge", n: 1, target: section, corner: "tl" },
        {
          kind: "note",
          text: "switch environment here\nor in the top bar",
          at: { x: 700, y: 400 },
          to: section,
          side: "bottom",
          bend: 0.3,
        },
        { kind: "box", target: baseUrl, pad: 6 },
        { kind: "badge", n: 2, target: baseUrl, corner: "bl" },
        {
          kind: "note",
          text: "baseUrl is used as {{baseUrl}}\nin every mock URL of the group",
          at: { x: 360, y: 400 },
          to: baseUrl,
          side: "bottom",
          bend: -0.25,
        },
        {
          kind: "note",
          text: "variables come in three scopes:\nglobal, group and environment.\nThe most specific one wins.",
          at: { x: 60, y: 480 },
          tilt: -1.5,
        },
      ]);
    },
  },
  {
    name: "variants",
    render: async (context, id) => {
      const page = await openDashboard(context, id, "#/mocks/endpoint-orders");
      await scrollTo(page, "Variants", -12);
      return page;
    },
    notes: async (page) => {
      const tabs = await box(page.getByRole("tablist").nth(1));
      const area = { ...tabs, width: tabs.width - 12 };
      const selection = await box(page.getByRole("radiogroup").first());
      const conditional = await box(
        page.getByRole("tab", { name: /Out of stock/ }),
      );
      await annotate(page, [
        { kind: "box", target: area, pad: 4 },
        { kind: "badge", n: 1, target: area },
        {
          kind: "note",
          text: "several responses per endpoint",
          at: { x: 600, y: 60 },
          to: area,
          side: "top",
          bend: 0.35,
        },
        { kind: "box", target: conditional, pad: 3 },
        { kind: "badge", n: 2, target: conditional, corner: "bl" },
        {
          kind: "note",
          text: '"if" = picked by its match rules',
          at: { x: 560, y: 148 },
          to: conditional,
          side: "bottom",
          bend: 0.2,
        },
        { kind: "box", target: selection },
        { kind: "badge", n: 3, target: selection, corner: "tl" },
        {
          kind: "note",
          text: "else: the active variant,\nthe next in order, or a random one",
          at: { x: 600, y: 172 },
          to: selection,
          side: "right",
          bend: -0.25,
        },
      ]);
    },
  },
  {
    name: "conditions",
    render: async (context, id) => {
      const page = await openDashboard(context, id, "#/mocks/endpoint-orders");
      await page.getByRole("tab", { name: /Out of stock/ }).click();
      await page.getByText("Match when", { exact: true }).waitFor();
      await scrollTo(page, "Variants", -12);
      return page;
    },
    notes: async (page) => {
      const logic = union(
        await box(page.getByRole("radio", { name: "AND", exact: true })),
        await box(byRole(page, "button", "Add group")),
      );
      const source = union(
        await box(
          page.getByRole("combobox").filter({ hasText: "Body JSON" }).first(),
        ),
        await box(page.locator("input[value='sku']")),
      );
      await annotate(page, [
        { kind: "box", target: logic, pad: 5 },
        { kind: "badge", n: 1, target: logic, corner: "tl" },
        {
          kind: "note",
          text: "all rules (AND) or any rule (OR),\nwith nested groups",
          at: { x: 660, y: 322 },
          to: logic,
          side: "right",
          bend: 0.25,
        },
        { kind: "box", target: source, pad: 4 },
        { kind: "badge", n: 2, target: source, corner: "tl" },
        {
          kind: "note",
          text: "match on body, query, headers, cookies, method or hit count",
          at: { x: 500, y: 458 },
          to: source,
          side: "bottom",
          bend: -0.2,
        },
      ]);
    },
  },
  {
    name: "delay-failure",
    render: async (context, id) => {
      const page = await openDashboard(context, id, "#/mocks/endpoint-orders");
      // A shorter window scrolls the endpoint form further, so the cut at the
      // top falls between two fields instead of through a label.
      await page.setViewportSize({ width: 1100, height: 640 });
      await page.getByRole("tab", { name: /Network failure/ }).click();
      await scrollTo(page, "Variants", -12);
      return page;
    },
    notes: async (page) => {
      const delay = await box(page.getByRole("radiogroup").nth(1));
      const response = await box(page.getByRole("radiogroup").nth(2));
      await annotate(page, [
        { kind: "box", target: delay },
        { kind: "badge", n: 1, target: delay, corner: "tl" },
        {
          kind: "note",
          text: "answer after a fixed or random delay",
          at: { x: 680, y: 328 },
          to: delay,
          side: "right",
          bend: 0.25,
        },
        { kind: "box", target: response },
        { kind: "badge", n: 2, target: response, corner: "tl" },
        {
          kind: "note",
          text: "mock it, let it through, or fail it (error, timeout, abort)",
          at: { x: 580, y: 500 },
          to: response,
          side: "right",
          bend: 0.25,
        },
      ]);
    },
  },
  {
    name: "import",
    render: async (context, id) => {
      const page = await openDashboard(context, id, "#/mocks");
      await byRole(page, "button", "Group menu").click();
      await page.getByRole("menuitem", { name: "Import" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("combobox", { name: "Import format" }).click();
      await page.getByRole("option", { name: "cURL" }).click();
      await dialog.getByRole("tab", { name: "Paste" }).click();
      await dialog
        .locator("textarea")
        .fill(
          `curl -X POST https://api.example.com/v1/orders -H 'content-type: application/json' -d '{"sku":"HAMMOCK-01","quantity":2}'`,
        );
      await dialog.getByRole("button", { name: "Preview" }).click();
      await dialog.getByText("Endpoints (1 of 1)").waitFor();
      return page;
    },
    notes: async (page) => {
      const dialog = page.getByRole("dialog");
      const format = await box(
        dialog.getByRole("combobox", { name: "Import format" }),
      );
      const sources = await box(dialog.getByRole("tablist"));
      const endpoint = await box(dialog.getByText("{{baseUrl}}/v1/orders"));
      const preview = await box(
        dialog.getByRole("button", { name: "Preview" }),
      );
      await annotate(page, [
        { kind: "box", target: format, pad: 4 },
        { kind: "badge", n: 1, target: format, corner: "tl" },
        {
          kind: "note",
          text: "OpenAPI, Postman, cURL,\nHAR or Hammock JSON",
          at: { x: 790, y: 130 },
          to: format,
          side: "right",
          bend: 0.3,
        },
        { kind: "box", target: sources, pad: 4 },
        { kind: "badge", n: 2, target: sources, corner: "tl" },
        {
          kind: "note",
          text: "from a file,\npasted text or a URL",
          at: { x: 60, y: 150 },
          to: sources,
          side: "left",
          bend: -0.3,
        },
        { kind: "box", target: preview, pad: 4 },
        { kind: "badge", n: 3, target: preview, corner: "tl" },
        {
          kind: "note",
          text: "Preview: see what would\nbe created, change nothing yet",
          at: { x: 790, y: 250 },
          to: preview,
          side: "right",
          bend: -0.25,
        },
        { kind: "box", target: endpoint, pad: 8 },
        { kind: "badge", n: 4, target: endpoint, corner: "tl" },
        {
          kind: "note",
          text: "untick what you do not want,\nthen import into a new or\nexisting group",
          at: { x: 790, y: 400 },
          to: endpoint,
          side: "right",
          bend: 0.25,
        },
      ]);
    },
  },
  {
    name: "test-request",
    render: async (context, id) => {
      const page = await openDashboard(context, id, "#/mocks");
      await byRole(page, "button", "Test a request").click();
      await page.getByText("Test a request", { exact: true }).waitFor();
      await page.getByRole("textbox").first().fill("http://localhost:4317/");
      await page.getByPlaceholder("/api/users").fill("/api/products");
      await page.getByText("Reason", { exact: false }).first().waitFor();
      return page;
    },
    notes: async (page) => {
      const flask = await box(byRole(page, "button", "Test a request"));
      const form = union(
        await box(page.getByRole("textbox").first()),
        await box(page.getByPlaceholder("/api/users")),
      );
      const result = union(
        await box(page.getByText("Result", { exact: true })),
        await box(page.getByText("Reason", { exact: false }).first()),
      );
      await annotate(page, [
        { kind: "box", target: flask },
        { kind: "badge", n: 1, target: flask, corner: "bl" },
        {
          kind: "note",
          text: "the flask button opens this screen",
          at: { x: 570, y: 4 },
          tilt: -1,
        },
        { kind: "box", target: form, pad: 6 },
        { kind: "badge", n: 2, target: form, corner: "tl" },
        {
          kind: "note",
          text: "type any request your app makes",
          at: { x: 560, y: 78 },
          to: form,
          side: "top",
          bend: 0.35,
        },
        { kind: "box", target: result, pad: 8 },
        { kind: "badge", n: 3, target: result, corner: "tl" },
        {
          kind: "note",
          text: "which mock answers, which variant\nand exactly why it matched",
          at: { x: 720, y: 482 },
          to: result,
          side: "right",
          bend: 0.25,
        },
      ]);
    },
  },
  {
    name: "request-log",
    render: async (context, id) => {
      const page = await openRequestLog(context, id);
      await byRole(page, "button", "Back to log").click();
      await page.getByText("Requests", { exact: true }).waitFor();
      return page;
    },
    notes: async (page) => {
      const unmatched = await box(
        page.getByText("unmatched", { exact: true }).first(),
      );
      const mocked = await box(
        page.getByText("mocked", { exact: true }).first(),
      );
      await annotate(page, [
        { kind: "box", target: unmatched, pad: 5 },
        {
          kind: "note",
          text: "unmatched: the real server answered",
          at: { x: 700, y: 172 },
          to: unmatched,
          side: "right",
          bend: 0.05,
        },
        { kind: "box", target: mocked, pad: 5 },
        {
          kind: "note",
          text: "mocked: Hammock answered",
          at: { x: 700, y: 213 },
          to: mocked,
          side: "right",
          bend: 0.05,
        },
        {
          kind: "note",
          text: "every fetch and XHR of the current tab shows up here.\nClick one to inspect it and mock it.",
          at: { x: 380, y: 420 },
          tilt: -1.5,
        },
      ]);
    },
  },
  {
    name: "mock-this",
    render: (context, id) => openRequestLog(context, id),
    notes: async (page) => {
      const mockThis = await box(byRole(page, "button", "Mock this"));
      const unmatched = await box(page.getByText("unmatched", { exact: true }));
      await annotate(page, [
        { kind: "box", target: mockThis },
        { kind: "badge", n: 1, target: mockThis, corner: "bl" },
        {
          kind: "note",
          text: "turn this request into\na mock in one click",
          at: { x: 800, y: 165 },
          to: mockThis,
          side: "bottom",
          bend: -0.25,
        },
        { kind: "box", target: unmatched, pad: 5 },
        { kind: "badge", n: 2, target: unmatched, corner: "tr" },
        {
          kind: "note",
          text: "no mock matched: the real API replied",
          at: { x: 560, y: 84 },
          to: unmatched,
          side: "top",
          bend: 0.3,
        },
      ]);
    },
  },
  {
    name: "agent-access",
    render: async (context, id) => {
      const page = await openDashboard(context, id, "#/mocks");
      await page.getByRole("button", { name: /Agent access/ }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("switch").click();
      await dialog.getByText("Waiting for hammock-mcp").waitFor();
      return page;
    },
    notes: async (page) => {
      const dialog = page.getByRole("dialog");
      const toggle = await box(dialog.getByRole("switch"));
      const status = await box(dialog.getByText("Waiting for hammock-mcp"));
      const url = union(
        await box(dialog.locator("input[value^='http://127.0.0.1']")),
        await box(dialog.getByRole("button", { name: "Copy" })),
      );
      await annotate(page, [
        { kind: "box", target: toggle, pad: 5 },
        { kind: "badge", n: 1, target: toggle, corner: "tr" },
        {
          kind: "note",
          text: "off by default.\nTurn it on here",
          at: { x: 800, y: 130 },
          to: toggle,
          side: "right",
          bend: 0.3,
        },
        { kind: "box", target: status, pad: 5 },
        { kind: "badge", n: 2, target: status, corner: "tl" },
        {
          kind: "note",
          text: "starts working once\nhammock-mcp is running",
          at: { x: 40, y: 300 },
          to: status,
          side: "left",
          bend: -0.3,
        },
        { kind: "box", target: url, pad: 5 },
        { kind: "badge", n: 3, target: url, corner: "tl" },
        {
          kind: "note",
          text: "give this URL to\nyour AI agent",
          at: { x: 800, y: 330 },
          to: url,
          side: "right",
          bend: 0.3,
        },
      ]);
    },
  },
  {
    // Last: it adds an endpoint that the other frames must not show.
    name: "streaming",
    render: async (context, id) => {
      const { fixture } = await openFixtureTab(context);
      const page = await openDashboard(context, id, "#/mocks");
      await byRole(page, "button", "Add endpoint").first().click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("textbox", { name: "URL" }).fill("/api/search?*");
      await dialog.locator(".cm-content").fill(STREAM_BODY);
      await dialog.getByRole("button", { name: "Add endpoint" }).click();
      await page.getByRole("radio", { name: "Step by step" }).click();
      await byRole(page, "button", "Timing and ending").click();

      const next = byRole(page, "button", "Next line");
      // The page gets the new mock a moment after it is saved.
      for (let attempt = 0; attempt < 20; attempt += 1) {
        await fixture.evaluate(() => void fetch("/api/search?q=hammock"));
        await page.waitForTimeout(300);
        if ((await next.count()) > 0) break;
      }
      await next.click();
      await page.getByText("1/4 lines").waitFor();
      await next.click();
      await page.getByText("2/4 lines").waitFor();
      await page.bringToFront();
      await scrollTo(page, "Headers", 32);
      return page;
    },
    notes: async (page) => {
      const body = await box(page.locator(".cm-editor").last());
      const playback = await box(byRole(page, "radiogroup", "Playback"));
      const ending = await box(
        byRole(page, "radiogroup", "After the last line"),
      );
      const controls = union(
        await box(byRole(page, "button", "Next line")),
        await box(byRole(page, "button", "Drop connection")),
      );
      await annotate(page, [
        { kind: "badge", n: 1, target: body, corner: "tl" },
        {
          kind: "note",
          text: "paste NDJSON:\neach line is sent on its own",
          at: { x: 790, y: body.y + 78 },
        },
        { kind: "box", target: playback },
        { kind: "badge", n: 2, target: playback, corner: "tl" },
        {
          kind: "note",
          text: "play by itself, or wait for you",
          at: { x: 790, y: playback.y - 4 },
          to: playback,
          side: "right",
          bend: 0.2,
        },
        { kind: "box", target: ending },
        { kind: "badge", n: 3, target: ending, corner: "tl" },
        {
          kind: "note",
          text: "finish, break or freeze\nthe stream",
          at: { x: 860, y: ending.y - 16 },
          to: ending,
          side: "right",
          bend: 0.2,
        },
        { kind: "box", target: controls, pad: 3 },
        { kind: "badge", n: 4, target: controls, corner: "tl" },
        {
          kind: "note",
          text: "control the open stream",
          at: { x: 600, y: controls.y - 2 },
          to: controls,
          side: "left",
          bend: 0.15,
        },
      ]);
    },
  },
];

async function main(): Promise<void> {
  const only = process.argv[2];
  const frames = FRAMES.filter(
    (frame) => only === undefined || frame.name === only,
  );
  if (frames.length === 0) throw new Error(`no frame named ${only}`);

  // The guides must come from the built extension, not a dev build.
  execFileSync("pnpm", ["build"], { cwd: root, stdio: "pipe" });
  await mkdir(GUIDES_DIR, { recursive: true });

  const server = await startServer(FIXTURE_PORT);
  const { context, extensionId } = await launchExtension({
    viewport: GUIDE_VIEWPORT,
    deviceScaleFactor: SCALE,
  });
  try {
    await seedState(context);
    for (const frame of frames) {
      const page = await frame.render(context, extensionId);
      await page.evaluate(async () => {
        await document.fonts.ready;
        const active = document.activeElement;
        if (active instanceof HTMLElement) active.blur();
      });
      await frame.notes(page);
      await page.screenshot({
        path: path.join(GUIDES_DIR, `${frame.name}.png`),
        animations: "disabled",
      });
      await page.close();
    }
  } finally {
    await context.close();
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    server.close((error) => (error ? reject(error) : resolve()));
    await promise;
  }
}

await main();
