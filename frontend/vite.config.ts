import react from "@vitejs/plugin-react";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";

const here = dirname(fileURLToPath(import.meta.url));

// The protocol library lives in ../off-chain and is imported from source, so there is
// one code path for the CLI, the tests and this app. Its dependencies resolve from
// ../off-chain/node_modules.
export default defineConfig({
  // No injected globals: main.tsx sets Buffer itself, so no shim import lands in the
  // modules that live in ../off-chain.
  plugins: [
    react(),
    nodePolyfills({
      include: ["crypto", "stream", "util", "buffer", "events", "vm", "string_decoder"],
      globals: { Buffer: false, global: false, process: false },
    }),
  ],
  server: { fs: { allow: [".."] }, proxy: { "/koios": { target: "https://preprod.koios.rest", changeOrigin: true, rewrite: (p) => p.replace(/^\/koios/, "/api/v1") } } },
  preview: { proxy: { "/koios": { target: "https://preprod.koios.rest", changeOrigin: true, rewrite: (p) => p.replace(/^\/koios/, "/api/v1") } } },
  build: { target: "es2022", chunkSizeWarningLimit: 4000, commonjsOptions: { strictRequires: true, include: [/node_modules/, /off-chain\/node_modules/] } },
  define: { global: "globalThis" },
  resolve: {
    dedupe: ["react", "react-dom"],
    alias: {
      "usance-lib": resolve(here, "../off-chain/src/browser.ts"),
    },
  },
});
