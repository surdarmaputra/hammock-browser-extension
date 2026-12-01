import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "wxt";

export default defineConfig({
  srcDir: "src",
  modules: ["@wxt-dev/module-react"],
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    name: "Hammock",
    description: "Mock REST API responses while you build a frontend.",
    permissions: [
      "storage",
      "unlimitedStorage",
      "scripting",
      "sidePanel",
      "activeTab",
      "alarms",
    ],
    host_permissions: [
      "http://localhost/*",
      "http://127.0.0.1/*",
      "https://localhost/*",
      "https://127.0.0.1/*",
    ],
    optional_host_permissions: ["<all_urls>"],
    side_panel: {
      default_path: "sidepanel.html",
    },
    action: {
      default_title: "Open Hammock",
    },
  },
});
