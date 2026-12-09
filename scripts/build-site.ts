// Assembles the website for Netlify: brand assets plus the downloadable
// extension zip and MCP server with their SHA-256 checksums.
//
// Run through `pnpm build:site`, which builds the zip and the MCP bundle first.
// Everything written under site/assets and site/download is git-ignored.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const at = (...parts: string[]) => path.join(root, ...parts);

const pkg = JSON.parse(await readFile(at("package.json"), "utf8")) as {
  version: string;
};
const zipName = `hammock-${pkg.version}-chrome.zip`;
const mcpName = "hammock-mcp.mjs";

const sha256 = async (file: string) =>
  createHash("sha256")
    .update(await readFile(file))
    .digest("hex");

function commit(): string {
  const ref = process.env.COMMIT_REF;
  if (ref) return ref;
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: root,
      encoding: "utf8",
    }).trim();
  } catch {
    return "unknown";
  }
}

// Brand assets: one source of truth in branding/.
const assets = at("site/assets");
await rm(assets, { recursive: true, force: true });
await mkdir(assets, { recursive: true });
const storeFiles = await readdir(at("branding/store"));
const guideFiles = await readdir(at("branding/guides"));
const brandAssets = [
  { from: at("branding/src/mark.svg"), name: "mark.svg" },
  ...storeFiles
    .filter(
      (name) =>
        name === "screenshot-1-endpoints.png" ||
        name === "promo-marquee-1400x560.png",
    )
    .map((name) => ({ from: at("branding/store", name), name })),
  // Annotated feature screenshots and the usage video.
  ...guideFiles.map((name) => ({
    from: at("branding/guides", name),
    name: path.join("guides", name),
  })),
];
await mkdir(path.join(assets, "guides"), { recursive: true });
for (const { from, name } of brandAssets) {
  await cp(from, path.join(assets, name));
}

// Downloads.
const download = at("site/download");
await rm(download, { recursive: true, force: true });
await mkdir(download, { recursive: true });
const files = [
  { from: at(".output", zipName), name: zipName },
  { from: at(".output/mcp", mcpName), name: mcpName },
];
const hashes = new Map<string, string>();
for (const { from, name } of files) {
  await cp(from, path.join(download, name));
  hashes.set(name, await sha256(from));
}
await writeFile(
  path.join(download, "SHA256SUMS"),
  [...hashes].map(([name, hash]) => `${hash}  ${name}`).join("\n") + "\n",
);

// Download page: the template is plain HTML with {{PLACEHOLDER}} markers.
const values: Record<string, string> = {
  VERSION: pkg.version,
  COMMIT: commit().slice(0, 12),
  ZIP_NAME: zipName,
  ZIP_SHA256: hashes.get(zipName) ?? "",
  MCP_NAME: mcpName,
  MCP_SHA256: hashes.get(mcpName) ?? "",
};
const template = await readFile(at("scripts/download.template.html"), "utf8");
const page = template.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_, key: string) => {
  const value = values[key];
  if (value === undefined) throw new Error(`Unknown placeholder {{${key}}}`);
  return value;
});
await writeFile(path.join(download, "index.html"), page);

console.log(`site: ${zipName} sha256 ${values.ZIP_SHA256}`);
console.log(`site: ${mcpName} sha256 ${values.MCP_SHA256}`);
