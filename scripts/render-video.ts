// Records the usage walkthrough shown on the website: a scripted session on the
// built extension with captions, zoom, highlights and a visible cursor.
// Writes branding/guides/usage.mp4 and usage-poster.png. Run `pnpm video`.
import type { Locator, Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { startServer } from "../e2e/server";
import { annotate, clearAnnotations, type Rect } from "./lib/annotate";
import {
  dashboardUrl,
  FIXTURE_PORT,
  feedRequestLog,
  launchExtension,
  openFixtureTab,
  scrollTo,
  seedState,
} from "./lib/extension";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(root, "branding/guides");
const SIZE = { width: 1280, height: 720 };

/** Runs in the page: caption pill, cursor with click ripples, body zoom. */
const OVERLAY = `(() => {
  if (window.__hv) return;
  const style = document.createElement("style");
  style.textContent = \`
    html { overflow: hidden; background: #fff; }
    body { transform-origin: 0 0; }
    #hv-cap { position: fixed; left: 50%; bottom: 28px; z-index: 2147483646;
      max-width: 1040px; padding: 12px 24px; border-radius: 12px;
      transform: translateX(-50%); background: rgba(20, 24, 38, 0.9);
      color: #fff; font: 600 26px/1.3 system-ui, sans-serif;
      letter-spacing: -0.2px; text-align: center; opacity: 0;
      transition: opacity 0.35s; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
      pointer-events: none; }
    #hv-cur { position: fixed; left: 0; top: 0; z-index: 2147483647;
      width: 26px; height: 26px; pointer-events: none;
      transition: transform 0.04s linear; }
    .hv-ring { position: fixed; z-index: 2147483646; width: 14px; height: 14px;
      margin: -7px 0 0 -7px; border: 3px solid #e8590c; border-radius: 50%;
      pointer-events: none; animation: hv-ring 0.6s ease-out forwards; }
    @keyframes hv-ring { to { transform: scale(4.5); opacity: 0; } }
  \`;
  document.documentElement.append(style);
  const cap = document.createElement("div");
  cap.id = "hv-cap";
  const cur = document.createElement("div");
  cur.id = "hv-cur";
  cur.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="26" height="26"><path d="M3 2l7.5 18 2.6-7.4L20.5 10z" fill="#1a1a19" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>';
  document.documentElement.append(cap, cur);
  addEventListener("mousemove", (event) => {
    cur.style.transform = "translate(" + event.clientX + "px," + event.clientY + "px)";
  }, true);
  addEventListener("mousedown", (event) => {
    const ring = document.createElement("div");
    ring.className = "hv-ring";
    ring.style.left = event.clientX + "px";
    ring.style.top = event.clientY + "px";
    document.documentElement.append(ring);
    setTimeout(() => ring.remove(), 700);
  }, true);
  window.__hv = {
    caption(text) {
      cap.style.opacity = "0";
      setTimeout(() => {
        cap.textContent = text;
        cap.style.opacity = text ? "1" : "0";
      }, text && cap.textContent ? 350 : 0);
    },
    zoom(tx, ty, scale, ms) {
      document.body.style.transition = "transform " + ms + "ms cubic-bezier(0.4, 0, 0.2, 1)";
      document.body.style.transform = "translate(" + tx + "px," + ty + "px) scale(" + scale + ")";
    },
  };
})()`;

/** What OVERLAY puts on `window`. */
interface HammockVideoApi {
  caption(text: string): void;
  zoom(tx: number, ty: number, scale: number, ms: number): void;
}

declare global {
  interface Window {
    __hv?: HammockVideoApi;
  }
}

let zoomed = false;

async function say(page: Page, text: string): Promise<void> {
  await page.evaluate((value) => window.__hv?.caption(value), text);
}

async function rectOf(target: Locator | Rect): Promise<Rect> {
  if (!("boundingBox" in target)) return target;
  const rect = await target.first().boundingBox();
  if (rect === null) throw new Error("element is not visible");
  return rect;
}

function union(rects: Rect[]): Rect {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return {
    x,
    y,
    width: Math.max(...rects.map((r) => r.x + r.width)) - x,
    height: Math.max(...rects.map((r) => r.y + r.height)) - y,
  };
}

async function setZoom(
  page: Page,
  tx: number,
  ty: number,
  scale: number,
  ms: number,
): Promise<void> {
  await page.evaluate(
    ({ tx: x, ty: y, scale: s, ms: duration }) =>
      window.__hv?.zoom(x, y, s, duration),
    { tx, ty, scale, ms },
  );
}

async function unzoom(page: Page): Promise<void> {
  if (!zoomed) return;
  await setZoom(page, 0, 0, 1, 800);
  await page.waitForTimeout(900);
  zoomed = false;
}

/** Zooms so that `targets` fill the window, then waits for the move to end. */
async function zoomOn(
  page: Page,
  targets: (Locator | Rect)[],
  maxScale = 2.2,
): Promise<void> {
  await unzoom(page);
  const rect = union(await Promise.all(targets.map(rectOf)));
  const scale = Math.max(
    1.15,
    Math.min(
      maxScale,
      (SIZE.width * 0.8) / rect.width,
      (SIZE.height * 0.62) / rect.height,
    ),
  );
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  const tx = Math.min(
    0,
    Math.max(SIZE.width - SIZE.width * scale, SIZE.width / 2 - cx * scale),
  );
  const ty = Math.min(
    0,
    Math.max(SIZE.height - SIZE.height * scale, SIZE.height / 2 - cy * scale),
  );
  await setZoom(page, tx, ty, scale, 900);
  zoomed = true;
  await page.waitForTimeout(1000);
}

let cursor = { x: SIZE.width / 2, y: SIZE.height / 2 };

/** Glides the visible cursor to the middle of `target`. */
async function glide(
  page: Page,
  target: Locator | Rect,
  ms = 650,
): Promise<void> {
  const rect = await rectOf(target);
  const to = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  const from = cursor;
  const steps = Math.max(8, Math.round(ms / 25));
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    await page.mouse.move(
      from.x + (to.x - from.x) * eased,
      from.y + (to.y - from.y) * eased,
    );
    await page.waitForTimeout(25);
  }
  cursor = to;
}

async function click(page: Page, target: Locator): Promise<void> {
  await glide(page, target);
  await page.waitForTimeout(150);
  await target.first().click();
}

/** Draws highlight boxes for a beat, then removes them. */
async function highlight(
  page: Page,
  targets: (Locator | Rect)[],
  ms = 1800,
): Promise<void> {
  await annotate(
    page,
    targets.map((target) => ({ kind: "box" as const, target, pad: 5 })),
  );
  await page.waitForTimeout(ms);
  await clearAnnotations(page);
}

async function main(): Promise<void> {
  const raw = await mkdtemp(path.join(os.tmpdir(), "hammock-video-"));
  const server = await startServer(FIXTURE_PORT);
  const { context, extensionId } = await launchExtension({
    viewport: SIZE,
    recordVideo: { dir: raw, size: SIZE },
  });
  try {
    await seedState(context);
    const { fixture, tabId } = await openFixtureTab(context);

    const startedAt = Date.now();
    const page = await context.newPage();
    await page.goto(dashboardUrl(extensionId, `?tab=${tabId}#/mocks`));
    await page.getByText("{{baseUrl}}/api/products", { exact: true }).waitFor();
    await page.evaluate(OVERLAY);
    await page.mouse.move(cursor.x, cursor.y);
    const trimFrom = (Date.now() - startedAt) / 1000;

    const tabs = (name: string) => page.getByRole("tab", { name, exact: true });
    const groups = page.locator("ul").first();

    // 1. Intro.
    await say(page, "Hammock: mock REST APIs right in your browser");
    await page.waitForTimeout(3000);

    // 2. Groups.
    await say(page, "Keep each project's mocks in its own group");
    await zoomOn(
      page,
      [groups, page.getByRole("button", { name: "Group menu" })],
      1.9,
    );
    await highlight(page, [groups], 1200);
    await click(page, groups.getByText("Auth", { exact: true }));
    await page.waitForTimeout(1500);
    await click(page, groups.getByText("Shop API", { exact: true }));
    await page.waitForTimeout(1200);

    // 3. Endpoint list.
    await say(
      page,
      "Each endpoint shows its method, URL, active response and hits",
    );
    await zoomOn(page, [page.locator("ul").nth(1)], 1.5);
    await highlight(page, [page.locator("ul").nth(1)], 2400);

    // 4. Variants.
    await say(page, "Open an endpoint to edit its responses");
    await unzoom(page);
    await click(
      page,
      page.getByText("{{baseUrl}}/api/products/:id", { exact: true }),
    );
    await page.getByRole("tab", { name: /Not found/ }).waitFor();
    await page.waitForTimeout(600);
    await say(page, "Several responses per endpoint");
    const variantTabs = page.getByRole("tablist").nth(1);
    await zoomOn(page, [variantTabs], 2.4);
    await highlight(page, [variantTabs], 1200);
    await click(page, page.getByRole("tab", { name: /Not found/ }));
    await page.waitForTimeout(1400);
    await click(page, page.getByRole("tab", { name: /200 OK/ }));
    await page.waitForTimeout(1000);

    // 5. Conditions.
    await say(page, "Pick a variant automatically with conditions");
    await unzoom(page);
    await page.evaluate(() => {
      window.location.hash = "#/mocks/endpoint-orders";
    });
    await page.getByRole("tab", { name: /Out of stock/ }).click();
    await scrollTo(page, "Variants", -12);
    await page.waitForTimeout(800);
    const rules = [
      page.getByRole("radio", { name: "AND", exact: true }),
      page.locator("input[value='5']"),
    ];
    await zoomOn(page, rules, 1.7);
    await highlight(page, rules, 2600);

    // 6. Delay and failure.
    await say(page, "Add delays to see your loading states");
    await unzoom(page);
    await click(page, page.getByRole("tab", { name: /Slow 3 s/ }));
    await scrollTo(page, "Variants", -12);
    const delay = page.getByRole("radiogroup").nth(1);
    await zoomOn(page, [delay, page.locator("input[value='3000']")], 2);
    await highlight(page, [delay], 1800);
    await say(page, "Or simulate a network failure, timeout or abort");
    await unzoom(page);
    await click(page, page.getByRole("tab", { name: /Network failure/ }));
    await scrollTo(page, "Variants", -12);
    const response = page.getByRole("radiogroup").nth(2);
    await zoomOn(
      page,
      [response, page.getByText("Network error", { exact: true })],
      1.9,
    );
    await highlight(page, [response], 2200);

    // 7. Request log.
    await say(page, "See every request of the current tab");
    await unzoom(page);
    await click(page, tabs("Log"));
    await feedRequestLog(fixture, page);
    await page.waitForTimeout(500);
    const list = page.locator("ul").nth(1);
    await zoomOn(page, [list], 1.6);
    await highlight(
      page,
      [
        page.getByText("unmatched", { exact: true }).first(),
        page.getByText("mocked", { exact: true }).first(),
      ],
      2200,
    );
    await say(page, "Mock any request in a click");
    await unzoom(page);
    await click(
      page,
      page.getByRole("button", { name: /GET.*unmatched/ }).first(),
    );
    await page.getByRole("button", { name: "Mock this" }).waitFor();
    await page.waitForTimeout(600);
    await click(page, page.getByRole("button", { name: "Mock this" }));
    await page.getByRole("dialog").waitFor();
    await page.waitForTimeout(2200);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(600);

    // 8. Test a request.
    await say(page, "Test which mock a request hits, and why");
    await click(page, page.getByRole("button", { name: "Test a request" }));
    await page.getByText("Test a request", { exact: true }).waitFor();
    const pageUrl = page.getByRole("textbox").first();
    await click(page, pageUrl);
    await pageUrl.fill("http://localhost:4317/");
    const requestUrl = page.getByPlaceholder("/api/users");
    await click(page, requestUrl);
    await requestUrl.pressSequentially("/api/products/prod_02", { delay: 70 });
    await page.getByText("Reason", { exact: false }).first().waitFor();
    await page.waitForTimeout(500);
    const result = [
      page.getByText("Result", { exact: true }),
      page.getByText("Reason", { exact: false }).first(),
    ];
    await zoomOn(page, result, 1.8);
    await highlight(page, [union(await Promise.all(result.map(rectOf)))], 2600);

    // 9. Environments. The select opens at full size: its popup is placed
    // from layout coordinates and lands in the wrong spot inside a zoom.
    await say(page, "Switch environments in one click");
    await unzoom(page);
    await click(page, tabs("Group"));
    await page.getByRole("button", { name: "Add environment" }).waitFor();
    await page.waitForTimeout(600);
    const env = page.getByRole("combobox", { name: "Environment" }).first();
    const environments = [
      page.getByText("Environments", { exact: true }),
      page.getByRole("button", { name: "Add environment" }),
    ];
    await click(page, env);
    await click(page, page.getByRole("option", { name: "staging" }));
    await page.waitForTimeout(500);
    await zoomOn(page, environments, 1.6);
    await highlight(page, [page.getByText("Active", { exact: true })], 2200);
    await unzoom(page);
    await click(page, env);
    await click(page, page.getByRole("option", { name: "local" }));
    await page.waitForTimeout(800);

    // 10. Agents.
    await say(
      page,
      "Let your AI agent manage mocks too, over a local MCP server",
    );
    await unzoom(page);
    await click(page, page.getByRole("button", { name: /Agent access/ }));
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await page.waitForTimeout(800);
    await zoomOn(page, [dialog], 1.5);
    await highlight(
      page,
      [dialog.locator("input[value^='http://127.0.0.1']")],
      2600,
    );
    await unzoom(page);
    await click(page, dialog.getByRole("button", { name: "Done" }));

    // 11. Outro.
    await say(page, "Free, local, no account: usehammock.netlify.app");
    await page.waitForTimeout(3200);
    await say(page, "");
    await page.waitForTimeout(600);

    const videoPath = await page.video()?.path();
    await page.close();
    await context.close();
    if (videoPath === undefined) throw new Error("no video was recorded");

    await mkdir(OUT_DIR, { recursive: true });
    const mp4 = path.join(OUT_DIR, "usage.mp4");
    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-ss",
        trimFrom.toFixed(2),
        "-i",
        videoPath,
        "-an",
        "-c:v",
        "libx264",
        "-preset",
        "slow",
        "-crf",
        "26",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        mp4,
      ],
      { stdio: "pipe" },
    );
    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-ss",
        "4",
        "-i",
        mp4,
        "-frames:v",
        "1",
        path.join(OUT_DIR, "usage-poster.png"),
      ],
      { stdio: "pipe" },
    );
  } finally {
    await context.close().catch(() => undefined);
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    server.close((error) => (error ? reject(error) : resolve()));
    await promise;
    await rm(raw, { recursive: true, force: true });
  }
}

await main();
