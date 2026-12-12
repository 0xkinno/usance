// Copies the public deployment record and the proof records next to the app so the
// browser can read them. Both are public chain data. Blank is fine: the app then
// shows its "not deployed yet" state instead of failing.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const out = resolve(here, "..", "public", "data");
mkdirSync(out, { recursive: true });
for (const f of ["preprod.json", "preprod-refusals.json", "preprod-flow.json", "preprod-live.json", "preprod-settings.json", "preprod-browser-run.json", "costs.json"]) {
  const src = resolve(root, "deployments", f);
  if (existsSync(src)) copyFileSync(src, resolve(out, f));
}
