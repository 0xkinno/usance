import react from "@vitejs/plugin-react";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync, existsSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { measure, relay, type Env } from "./relay/relay";
import { nodePolyfills } from "vite-plugin-node-polyfills";

const here = dirname(fileURLToPath(import.meta.url));

/** Dev and preview twin of the Vercel functions in /api: the same relay code, the runner's env. */
function relayPlugin(): Plugin {
  const env: Env = { ...loadEnv("development", here, "") };
  // The off-chain CLI keeps its keys in off-chain/.env.local; use the same ones when present.
  const shared = resolve(here, "../off-chain/.env.local");
  if (existsSync(shared)) {
    for (const line of readFileSync(shared, "utf8").split("\n")) {
      const m = /^(DEMETER_BLOCKFROST_URL|DEMETER_API_KEY|BLOCKFROST_PROJECT_ID)=(.*)$/.exec(line);
      if (m && !env[m[1]!]) env[m[1]!] = m[2]!.replace(/^"|"$/g, "");
    }
  }
  const handle = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = new URL(req.url ?? "/", "http://local");
    if (url.pathname === "/api/status") {
      let deployment = null;
      const file = resolve(here, "public/data/preprod.json");
      if (existsSync(file)) deployment = JSON.parse(readFileSync(file, "utf8"));
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(await measure(env, deployment)));
      return;
    }
    if (url.pathname.startsWith("/api/chain/")) {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = chunks.length ? new Uint8Array(Buffer.concat(chunks)) : undefined;
      const out = await relay(env, req.method ?? "GET", url.pathname.slice("/api/chain/".length), url.searchParams.toString(), body, req.headers["content-type"]);
      res.statusCode = out.status;
      res.setHeader("content-type", out.type);
      res.end(typeof out.body === "string" ? out.body : Buffer.from(out.body));
      return;
    }
    next();
  };
  return {
    name: "usance-relay",
    configureServer: (server) => void server.middlewares.use(handle),
    configurePreviewServer: (server) => void server.middlewares.use(handle),
  };
}

// The protocol library lives in ../off-chain and is imported from source, so there is
// one code path for the CLI, the tests and this app. Its dependencies resolve from
// ../off-chain/node_modules.
export default defineConfig({
  // No injected globals: main.tsx sets Buffer itself, so no shim import lands in the
  // modules that live in ../off-chain.
  plugins: [
    react(),
    relayPlugin(),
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
