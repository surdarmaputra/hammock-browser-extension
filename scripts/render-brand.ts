import { chromium, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = (file: string) => path.join(root, "branding/src", file);
const out = (file: string) => path.join(root, file);

type Size = { width: number; height: number };

/** Screenshot one of the self-contained HTML tiles at an exact viewport size. */
export async function renderHtml(
  htmlPath: string,
  outPath: string,
  { width, height }: Size,
): Promise<void> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    await shotHtml(page, htmlPath, outPath, { width, height });
  } finally {
    await browser.close();
  }
}

async function shotHtml(
  page: Page,
  htmlPath: string,
  outPath: string,
  { width, height }: Size,
): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto(pathToFileURL(htmlPath).href);
  await page.evaluate(async () => {
    await document.fonts.ready;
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

async function main(): Promise<void> {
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

await main();
