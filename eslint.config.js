import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      ".output/**",
      "site/download/**",
      ".wxt/**",
      "node_modules/**",
      "coverage/**",
      "playwright-report/**",
      "test-results/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: {
      globals: { ...globals.browser, ...globals.worker },
    },
  },
  {
    // Static landing page scripts run in the browser.
    files: ["site/**/*.js"],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    // Playwright requires fixtures to destructure their first argument.
    files: ["e2e/fixtures.ts"],
    rules: { "no-empty-pattern": "off" },
  },
  {
    files: [
      "e2e/**/*.ts",
      "mcp/**/*.{ts,mjs}",
      "scripts/**/*.ts",
      "*.config.ts",
      "eslint.config.js",
    ],
    languageOptions: {
      globals: globals.node,
    },
  },
);
