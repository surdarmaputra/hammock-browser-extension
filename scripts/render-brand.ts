import { chromium, type BrowserContext, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { startServer } from "../e2e/server";
import {
  capture,
  FIXTURE_PORT,
  launchExtension,
  openDashboard,
  openRequestLog,
  scrollTo,
  seedState,
} from "./lib/extension";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = (file: string) => path.join(root, "branding/src", file);
const out = (file: string) => path.join(root, file);

const SCREENSHOT_SIZE = { width: 1280, height: 800 };
const CAPTION_BAND_HEIGHT = 72;
const SCREENSHOT_VIEWPORT = {
  width: SCREENSHOT_SIZE.width,
  height: SCREENSHOT_SIZE.height - CAPTION_BAND_HEIGHT,
};

type Size = { width: number; height: number };

/** Screenshot one of the self-contained HTML tiles at an exact viewport size. */
export async function renderHtml(
  htmlPath: string,
  outPath: string,
  { width, height }: Size,
  query?: Record<string, string>,
): Promise<void> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    await shotHtml(page, htmlPath, outPath, { width, height }, query);
  } finally {
    await browser.close();
  }
}

async function shotHtml(
  page: Page,
  htmlPath: string,
  outPath: string,
  { width, height }: Size,
  query?: Record<string, string>,
): Promise<void> {
  await page.setViewportSize({ width, height });
  const url = pathToFileURL(htmlPath);
  if (query) url.search = new URLSearchParams(query).toString();
  await page.goto(url.href);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      [...document.images].map((image) =>
        image.decode().catch(() => undefined),
      ),
    );
  });
  await mkdir(path.dirname(outPath), { recursive: true });
  await page.screenshot({ path: outPath, animations: "disabled" });
}

/** Rasterise a standalone SVG at an exact square size, keeping transparency. */
async function shotSvg(
  page: Page,
  svgPath: string,
  outPath: string,
  size: number,
): Promise<void> {
  await page.setViewportSize({ width: size, height: size });
  await page.goto(pathToFileURL(svgPath).href);
  await page.evaluate((px) => {
    document.documentElement.setAttribute("width", String(px));
    document.documentElement.setAttribute("height", String(px));
  }, size);
  await mkdir(path.dirname(outPath), { recursive: true });
  await page.screenshot({ path: outPath, omitBackground: true });
}

const ICONS: [source: string, size: number, target: string][] = [
  ["icon.svg", 48, "public/icon/48.png"],
  ["icon.svg", 96, "public/icon/96.png"],
  ["icon.svg", 128, "public/icon/128.png"],
  ["icon.svg", 128, "branding/store/icon-128.png"],
  ["icon-small.svg", 16, "public/icon/16.png"],
  ["icon-small.svg", 32, "public/icon/32.png"],
];

async function renderTiles(): Promise<void> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    for (const [source, size, target] of ICONS) {
      await shotSvg(page, src(source), out(target), size);
    }
    await shotHtml(
      page,
      src("promo-small.html"),
      out("branding/store/promo-small-440x280.png"),
      { width: 440, height: 280 },
    );
    await shotHtml(
      page,
      src("promo-marquee.html"),
      out("branding/store/promo-marquee-1400x560.png"),
      { width: 1400, height: 560 },
    );
    await shotHtml(
      page,
      src("brand-preview.html"),
      out("branding/store/brand-preview.png"),
      { width: 760, height: 600 },
    );
  } finally {
    await browser.close();
  }
}

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/** Screenshots are 1280×800 with no alpha channel. */
async function assertStoreScreenshot(file: string): Promise<void> {
  const header = (await readFile(file)).subarray(0, 26);
  if (
    !header.subarray(0, 8).equals(PNG_SIGNATURE) ||
    header.toString("ascii", 12, 16) !== "IHDR"
  ) {
    throw new Error(`${file} is not a PNG`);
  }
  const width = header.readUInt32BE(16);
  const height = header.readUInt32BE(20);
  const colorType = header[25];
  if (width !== SCREENSHOT_SIZE.width || height !== SCREENSHOT_SIZE.height) {
    throw new Error(`${file} is ${width}×${height}, expected 1280×800`);
  }
  if (colorType === 4 || colorType === 6) {
    throw new Error(`${file} has an alpha channel; screenshots must be RGB`);
  }
}

async function composeScreenshot(
  capturePath: string,
  caption: string,
  target: string,
): Promise<void> {
  await renderHtml(src("screenshot-frame.html"), out(target), SCREENSHOT_SIZE, {
    src: pathToFileURL(capturePath).href,
    caption,
  });
  await assertStoreScreenshot(out(target));
}

async function shotEndpoints(
  context: BrowserContext,
  extensionId: string,
  dir: string,
): Promise<string> {
  const page = await openDashboard(context, extensionId, "#/mocks");
  await page.getByText("{{baseUrl}}/api/products", { exact: true }).waitFor();
  await page.getByTitle("184 hits").waitFor();
  return capture(page, dir, "screenshot-1");
}

async function shotResponseEditor(
  context: BrowserContext,
  extensionId: string,
  dir: string,
): Promise<string> {
  const page = await openDashboard(
    context,
    extensionId,
    "#/mocks/endpoint-product",
  );
  await page.getByRole("tab", { name: /200 OK/ }).waitFor();
  await scrollTo(page, "Variants", 24);
  return capture(page, dir, "screenshot-2");
}

async function shotConditions(
  context: BrowserContext,
  extensionId: string,
  dir: string,
): Promise<string> {
  const page = await openDashboard(
    context,
    extensionId,
    "#/mocks/endpoint-orders",
  );
  await page.getByRole("tab", { name: /Out of stock/ }).click();
  await page.getByText("Match when", { exact: true }).waitFor();
  await scrollTo(page, "Variants");
  return capture(page, dir, "screenshot-3");
}

async function shotRequestLog(
  context: BrowserContext,
  extensionId: string,
  dir: string,
): Promise<string> {
  return capture(
    await openRequestLog(context, extensionId),
    dir,
    "screenshot-4",
  );
}

async function shotImport(
  context: BrowserContext,
  extensionId: string,
  dir: string,
): Promise<string> {
  const page = await openDashboard(context, extensionId, "#/mocks");
  await page.getByRole("button", { name: "Group menu" }).click();
  await page.getByRole("menuitem", { name: "Import" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.getByRole("combobox", { name: "Import format" }).click();
  await page.getByRole("option", { name: "OpenAPI / Swagger" }).click();
  await dialog.getByRole("combobox", { name: "Import format" }).waitFor();
  return capture(page, dir, "screenshot-5");
}

const SCREENSHOTS: [
  caption: string,
  target: string,
  shoot: (
    context: BrowserContext,
    extensionId: string,
    dir: string,
  ) => Promise<string>,
][] = [
  [
    "Mock every endpoint of your API, grouped per project",
    "branding/store/screenshot-1-endpoints.png",
    shotEndpoints,
  ],
  [
    "Several responses per endpoint. Switch in one click",
    "branding/store/screenshot-2-response-editor.png",
    shotResponseEditor,
  ],
  [
    "Pick a response by body, query, headers and more",
    "branding/store/screenshot-3-conditions.png",
    shotConditions,
  ],
  [
    "See every request. Turn any of them into a mock",
    "branding/store/screenshot-4-request-log.png",
    shotRequestLog,
  ],
  [
    "Import OpenAPI, Postman, cURL or HAR, or let your AI agent manage mocks",
    "branding/store/screenshot-5-import.png",
    shotImport,
  ],
];

async function renderScreenshots(dir: string): Promise<void> {
  const { context, extensionId } = await launchExtension({
    viewport: SCREENSHOT_VIEWPORT,
  });
  try {
    await seedState(context);
    for (const [caption, target, shoot] of SCREENSHOTS) {
      const raw = await shoot(context, extensionId, dir);
      await composeScreenshot(raw, caption, target);
    }
  } finally {
    await context.close();
  }
}

async function main(): Promise<void> {
  // The screenshots must come from the built extension, not a dev build.
  execFileSync("pnpm", ["build"], { cwd: root, stdio: "inherit" });

  await renderTiles();

  const server = await startServer(FIXTURE_PORT);
  const dir = await mkdtemp(path.join(os.tmpdir(), "hammock-brand-"));
  try {
    await renderScreenshots(dir);
  } finally {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    server.close((error) => (error ? reject(error) : resolve()));
    await promise;
    await rm(dir, { recursive: true, force: true });
  }
}

await main();
