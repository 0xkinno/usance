#!/usr/bin/env node
// Creates the three throwaway preprod wallets (deploy, buyer, faucet) and writes their
// mnemonics to gitignored .env.local files. Prints public addresses only; never a mnemonic.
// Safe to re-run: existing mnemonics are kept.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(new URL("../off-chain/package.json", import.meta.url));
const { MeshWallet } = require("@meshsdk/core");

const FILE = new URL("../off-chain/.env.local", import.meta.url).pathname;
const read = () => Object.fromEntries(
  (existsSync(FILE) ? readFileSync(FILE, "utf8") : "").split("\n")
    .filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));

const env = read();
const names = ["MNEMONIC", "MNEMONIC_B", "FAUCET_MNEMONIC"];
for (const n of names) if (!env[n]) env[n] = MeshWallet.brew().join(" ");
mkdirSync(new URL("../off-chain/", import.meta.url).pathname, { recursive: true });
writeFileSync(FILE, Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n") + "\n", { mode: 0o600 });

const labels = { MNEMONIC: "deploy / seller", MNEMONIC_B: "buyer", FAUCET_MNEMONIC: "judge faucet" };
for (const n of names) {
  const w = new MeshWallet({ networkId: 0, key: { type: "mnemonic", words: env[n].split(" ") } });
  await w.init();
  console.log(`${labels[n].padEnd(16)} ${(await w.getChangeAddress())}`);
}
