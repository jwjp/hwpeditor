import { statSync } from "node:fs";
import { defineConfig } from "vite";

export default defineConfig({
  base: process.env.BASE ?? "/hwpeditor/",
  define: {
    __WASM_SIZE__: statSync("node_modules/@rhwp/core/rhwp_bg.wasm").size,
    __VERSION__: JSON.stringify(process.env.npm_package_version ?? "0.0.0"),
  },
  build: {
    outDir: process.env.OUT ?? "dist",
    target: "es2023",
    chunkSizeWarningLimit: 2000,
    rolldownOptions: { input: { ko: "index.html", en: "en/index.html" } },
  },
  test: { include: ["test/**/*.test.ts"] },
} as never);
