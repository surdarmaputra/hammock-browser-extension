import { build } from "esbuild";

await build({
  entryPoints: ["mcp/src/main.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  tsconfig: "mcp/tsconfig.json",
  outfile: ".output/mcp/hammock-mcp.mjs",
  // `ws` is CommonJS; the generated ESM bundle needs a `require` in scope.
  banner: {
    js: [
      "#!/usr/bin/env node",
      'import { createRequire } from "node:module";',
      "const require = createRequire(import.meta.url);",
    ].join("\n"),
  },
  logLevel: "info",
});
