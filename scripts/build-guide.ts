// Generates the website user guide (site/guide/index.html) from
// docs/USER_GUIDE.md. Run through `pnpm build:guide`; `pnpm build:site` also
// runs it before publishing. The generated page shares the site's header,
// footer and styles so the markdown source stays the single source of truth.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { marked } from "marked";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = path.join(root, "docs/USER_GUIDE.md");
const OUTPUT = path.join(root, "site/guide/index.html");

const SITE_URL = "https://usehammock.netlify.app";
const GUIDE_PATH = "/guide/";

interface TocEntry {
  level: 2 | 3;
  id: string;
  html: string;
}

/** GitHub-style heading slug: lowercase, drop punctuation, spaces to hyphens. */
function slugify(text: string): string {
  return text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&#x27;", "'")
    .replaceAll("&amp;", "&")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s+/g, "-");
}

function addHeadingIds(html: string): { html: string; toc: TocEntry[] } {
  const toc: TocEntry[] = [];
  const ids = new Map<string, number>();
  const withIds = html.replace(
    /<h([23])>(.*?)<\/h\1>/g,
    (_match, rawLevel: string, inner: string) => {
      const base = slugify(inner);
      const count = ids.get(base) ?? 0;
      ids.set(base, count + 1);
      const id = count === 0 ? base : `${base}-${count}`;
      const level = rawLevel === "2" ? 2 : 3;
      toc.push({ level, id, html: inner });
      return `<h${level} id="${id}">${inner}</h${level}>`;
    },
  );
  return { html: withIds, toc };
}

function checkInternalLinks(html: string, toc: TocEntry[]): void {
  const targets = new Set(toc.map((entry) => entry.id));
  for (const match of html.matchAll(/href="#([^"]*)"/g)) {
    const id = match[1] ?? "";
    if (!targets.has(id)) {
      throw new Error(`Broken in-page link in USER_GUIDE.md: #${id}`);
    }
  }
}

function renderToc(toc: TocEntry[]): string {
  if (toc.length === 0) return "";
  const items = toc
    .map(
      (entry) =>
        `<li class="toc-h${entry.level}"><a href="#${entry.id}">${entry.html}</a></li>`,
    )
    .join("\n          ");
  return `<aside class="toc" aria-label="On this page">
        <p class="toc-title">On this page</p>
        <ol class="toc-list">
          ${items}
        </ol>
      </aside>`;
}

function page(article: string, toc: TocEntry[]): string {
  const canonical = `${SITE_URL}${GUIDE_PATH}`;
  return `<!-- Generated from docs/USER_GUIDE.md by scripts/build-guide.ts. -->
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Hammock user guide · Hammock</title>
    <meta
      name="description"
      content="How to use Hammock: add your site, create mocks, switch response variants with conditions, use environments and variables, read the request log, import API specs and connect AI agents."
    />
    <meta name="robots" content="index, follow, max-image-preview:large" />
    <meta property="og:site_name" content="Hammock" />
    <meta property="og:title" content="Hammock user guide" />
    <meta
      property="og:description"
      content="Quick start, concepts, URL patterns, conditions, variables, troubleshooting and AI agent setup for Hammock."
    />
    <meta property="og:type" content="article" />
    <meta property="og:url" content="${canonical}" />
    <meta
      property="og:image"
      content="${SITE_URL}/assets/promo-marquee-1400x560.png"
    />
    <link rel="canonical" href="${canonical}" />
    <link rel="icon" type="image/svg+xml" href="/assets/mark.svg" />
    <link
      rel="preload"
      href="/fonts/geist-latin-wght-normal.woff2"
      as="font"
      type="font/woff2"
      crossorigin
    />
    <link rel="stylesheet" href="/style.css" />
    <script src="/nav.js"></script>
  </head>
  <body>
    <div class="leaves" aria-hidden="true">
      <div class="leaf"><span></span></div>
      <div class="leaf"><span></span></div>
      <div class="leaf"><span></span></div>
      <div class="leaf"><span></span></div>
      <div class="leaf"><span></span></div>
      <div class="leaf"><span></span></div>
    </div>
    <header class="site">
      <div class="wrap">
        <a class="brand" href="/">
          <img src="/assets/mark.svg" alt="" width="28" height="28" />
          Hammock
        </a>
        <button
          class="nav-toggle"
          type="button"
          aria-expanded="false"
          aria-controls="site-nav"
          aria-label="Open menu"
        >
          <span></span>
        </button>
        <nav id="site-nav" aria-label="Primary">
          <a href="/">Home</a>
          <a href="/download/">Install</a>
          <a href="/guide/" aria-current="page">Guide</a>
          <a href="/privacy">Privacy</a>
          <a href="https://github.com/surdarmaputra/hammock-browser-extension" rel="noopener">GitHub</a>
          <a class="support" href="https://ko-fi.com/bbbrosur" rel="noopener">
            <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2v2" /><path d="M14 2v2" /><path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1" /><path d="M6 2v2" /></svg>Support
          </a>
        </nav>
      </div>
    </header>

    <main class="wrap guide-layout">
      ${renderToc(toc)}
      <article class="guide">
${article}
      </article>
    </main>

    <footer class="site">
      <div class="wrap">
        <a href="/">Home</a>
        <a href="/download/">Install</a>
        <a href="/privacy">Privacy policy</a>
        <a href="/mock-rest-api-in-browser">How to mock a REST API in Chrome</a>
        <a href="https://github.com/surdarmaputra/hammock-browser-extension/blob/main/docs/USER_GUIDE.md" rel="noopener">Guide source</a>
        <a href="https://github.com/surdarmaputra/hammock-browser-extension" rel="noopener">Source code</a>
        <a href="https://github.com/surdarmaputra" rel="noopener">Contact</a>
        <a href="https://ko-fi.com/bbbrosur" rel="noopener">Support Hammock</a>
      </div>
    </footer>
    <script src="/zoom.js" defer></script>
  </body>
</html>
`;
}

const markdown = await readFile(SOURCE, "utf8");
const parsed = await marked.parse(markdown, { gfm: true });
if (typeof parsed !== "string") {
  throw new Error("marked returned a non-string result");
}
// Markdown images point at the repository source screenshots; the website
// serves the same files copied by scripts/build-site.ts under /assets/guides.
let article = parsed
  .replaceAll('src="../branding/guides/', 'src="/assets/guides/')
  .replaceAll("<img ", '<img class="shot" ')
  .replaceAll("<table>", '<div class="table-wrap"><table>')
  .replaceAll("</table>", "</table></div>");
const { html: withIds, toc } = addHeadingIds(article);
checkInternalLinks(withIds, toc);
article = withIds;

await mkdir(path.dirname(OUTPUT), { recursive: true });
await writeFile(OUTPUT, page(article, toc));

const relative = path.relative(root, OUTPUT);
console.log(`guide: ${relative} (${toc.length} headings)`);
