import { deserializeAddress } from "@meshsdk/core";

import { hasBundledBlueprint } from "./blueprint.js";
import { Usance } from "./client.js";
import {
  createWalletFromEnv,
  deploymentFile,
  loadDeployment,
  loadEnv,
  resolveNetwork,
  saveDeployment,
  topupOnDevnet,
  waitForTx,
  waitUntil,
  type DeploymentRecord,
  type UsanceEnv,
} from "./node.js";
import { launchSettings, ProtocolSettings } from "./settings.js";
import { seedPreprod } from "./seed.js";
import { fund, fundToken } from "./fund.js";
import { seedSettings } from "./seed-settings.js";
import { seedLive } from "./seed-live.js";
import type { Terms } from "./usance.js";

// Runnable entry point for `just dev` / `npm start`. It submits real transactions
// when the blueprint is bundled and the environment is set, and degrades to
// guidance otherwise. The blueprint is bundled from ../blueprint/plutus.json
// before this runs (the npm "pre" hooks call scripts/bundle-blueprint.mjs).
//
//   npm start                              status
//   npx tsx src/cli.ts deploy [feeBps]     launch Settings, register the deed script
//   npx tsx src/cli.ts issue <ada> <min>   issue a deed that vests <ada> over <min> minutes
//   npx tsx src/cli.ts state               every listing, your deeds and their locks
//   npx tsx src/cli.ts list <deed> <ada>   list a deed for sale
//   npx tsx src/cli.ts buy <deed>          buy a listed deed
//   npx tsx src/cli.ts cancel <deed>       take a listed deed back
//   npx tsx src/cli.ts claim <deed>        claim what has vested
//   npx tsx src/cli.ts pause | unpause     change the paused term
//
// Set USANCE_ROLE=B to act as the second wallet (MNEMONIC_B).

const ADA = 1_000_000n;
const role = (process.env.USANCE_ROLE ?? "A") === "B" ? "B" : "A";

function requireEnv(): UsanceEnv {
  if (!hasBundledBlueprint()) {
    throw new Error("No blueprint bundled. Build on-chain first: just -f ../on-chain/Justfile build");
  }
  const env = loadEnv(undefined, role);
  if (!env.ok) {
    throw new Error(`Missing required configuration: ${env.missing.join(", ")}. See .env.example.`);
  }
  return env.env;
}

const label = (env: UsanceEnv) => (env.provider.kind === "yaci" ? "devnet" : env.network);

async function connect() {
  const env = requireEnv();
  const path = deploymentFile(label(env));
  const deployment = loadDeployment(path);
  if (deployment === null) {
    throw new Error(`No deployment (${path} missing). Launch one first: npx tsx src/cli.ts deploy`);
  }
  const { wallet, provider } = await createWalletFromEnv(env);
  const network = await resolveNetwork(env, provider);
  const address = await wallet.getChangeAddress();
  const usance = new Usance({ provider, network, wallet, deployment });
  const settings = new ProtocolSettings({ provider, wallet, network, deployment });
  return { env, usance, settings, wallet, provider, address, deployment, path };
}

async function submit(
  built: { sign(): Promise<unknown>; submit(): Promise<unknown>; txHash: string },
  provider: Awaited<ReturnType<typeof connect>>["provider"],
  address: string,
): Promise<string> {
  await built.sign();
  await built.submit();
  await waitForTx(provider, built.txHash, address);
  return built.txHash;
}

const keyHashOf = (address: string): string => {
  const h = deserializeAddress(address).pubKeyHash;
  if (!h) throw new Error("address has no payment key");
  return h;
};

async function status(): Promise<void> {
  if (!hasBundledBlueprint()) {
    console.log("No blueprint bundled.");
    console.log("Build the on-chain component first:  just -f ../on-chain/Justfile build");
    return;
  }
  const env = loadEnv(undefined, role);
  if (!env.ok) {
    console.log("Blueprint is bundled. To submit transactions, set (see .env.example):");
    for (const key of env.missing) console.log(`  - ${key}`);
    return;
  }
  const path = deploymentFile(label(env.env));
  const deployment = loadDeployment(path);
  if (deployment === null) {
    console.log("Environment ready. No deployment yet; launch one with:");
    console.log("  npx tsx src/cli.ts deploy");
    return;
  }
  const { usance } = await connect();
  const s = await usance.settings();
  console.log(`Deployment ${path}`);
  console.log(`  deed hash:    ${usance.scripts.deedHash}`);
  console.log(`  market:       ${usance.scripts.marketAddress}`);
  console.log(`  fee:          ${s.terms.feeBps} bps to ${s.terms.feeAddress}`);
  console.log(`  paused:       ${s.terms.paused}`);
  if (s.pending) {
    console.log(`  pending:      paused=${s.pending.terms.paused} fee=${s.pending.terms.feeBps}bps after ${new Date(s.pending.applyAfter).toISOString()}`);
  }
}

async function deploy(feeBps: number): Promise<void> {
  const env = requireEnv();
  const { wallet, provider } = await createWalletFromEnv(env);
  const network = await resolveNetwork(env, provider);
  const address = await wallet.getChangeAddress();
  if (await topupOnDevnet(provider, address, "10000")) console.log("Funded the wallet from the devnet faucet.");

  const terms: Terms = {
    feeBps,
    feeAddress: process.env.FEE_ADDRESS?.trim() || address,
    paused: false,
    minRecoveryGraceMs: Number(process.env.RECOVERY_GRACE_MS ?? 600_000),
    maxAssets: 4,
  };
  const launch = await launchSettings({ provider, wallet, network, applyDelay: 0, terms });
  const settingsTx = await submit(launch.built, provider, address);
  console.log(`Settings launched. tx ${settingsTx}`);

  const usance = new Usance({ provider, network, wallet, deployment: launch.deployment });
  const regTx = await submit(await usance.registerDeed(), provider, address);
  console.log(`Deed script registered. tx ${regTx}`);

  const record: DeploymentRecord = {
    ...launch.deployment,
    network: label(env),
    deedHash: usance.scripts.deedHash,
    marketHash: usance.scripts.marketHash,
    marketAddress: usance.scripts.marketAddress,
    settingsPolicy: usance.scripts.settings.policyId,
    txs: { settings: settingsTx, register: regTx },
  };
  saveDeployment(record, deploymentFile(label(env)));
  console.log(`Saved ${deploymentFile(label(env))}`);
}

async function issue(ada: string, minutes: string): Promise<void> {
  const { usance, provider, address, wallet } = await connect();
  const now = Date.now();
  const mins = Number(minutes);
  const { built, deed } = await usance.issue({
    vesting: [{ policyId: "", assetName: "", total: BigInt(Math.round(Number(ada) * 1e6)) }],
    startTime: now,
    endTime: now + mins * 60_000,
    lockerKeyHash: keyHashOf(await wallet.getChangeAddress()),
    ttlMs: Number(process.env.TTL_MS ?? 120_000),
  });
  const tx = await submit(built, provider, address);
  console.log(`Deed issued: ${deed.name}`);
  console.log(`  tx ${tx}`);
  console.log(`  lock ${deed.lock}`);
}

async function state(): Promise<void> {
  const { usance } = await connect();
  const mine = await usance.myDeeds();
  console.log("Your deeds:");
  for (const d of mine) {
    const lock = await usance.lockOf(d.name);
    const left = lock?.datum.vesting.map((v) => `${v.total}`).join(",") ?? "none";
    console.log(`  ${d.name}  lock total ${left}`);
  }
  console.log("Listings:");
  for (const l of await usance.listings()) {
    console.log(`  ${l.listing.deed}  ${Number(l.listing.price) / 1e6} ADA`);
  }
}

async function actOnDeed(action: "list" | "buy" | "cancel" | "claim" | "retire", name: string, ada?: string) {
  const { usance, provider, address, wallet } = await connect();
  const find = async () => {
    const found = (await usance.listings()).find((l) => l.listing.deed === name);
    if (!found) throw new Error(`Deed ${name} is not listed`);
    return found;
  };
  let built;
  switch (action) {
    case "list": {
      const addr = await wallet.getChangeAddress();
      built = await usance.list(name, BigInt(Math.round(Number(ada) * 1e6)), keyHashOf(addr), addr);
      break;
    }
    case "buy":
      built = await usance.buy(await find());
      break;
    case "cancel":
      built = await usance.cancel(await find());
      break;
    case "claim":
      built = await usance.claim(name);
      break;
    case "retire":
      built = await usance.retire(name);
      break;
  }
  console.log(`${action} ${name}: tx ${await submit(built, provider, address)}`);
}

async function setPaused(paused: boolean): Promise<void> {
  const { settings, provider, address } = await connect();
  const state = await settings.read();
  if (state.terms.paused === paused && state.pending === null) {
    console.log(`Already paused = ${paused}; nothing to do.`);
    return;
  }
  const proposal = await settings.propose({ ...state.terms, paused });
  console.log(`Proposed paused = ${paused}. tx ${await submit(proposal.built, provider, address)}`);
  await waitUntil(provider, proposal.applyAfter);
  console.log(`Applied. tx ${await submit(await settings.apply(), provider, address)}`);
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  const need = (n: number, usage: string) => {
    if (args.length < n) throw new Error(`usage: ${usage}`);
  };
  switch (command) {
    case undefined:
    case "status":
      return status();
    case "deploy":
      return deploy(Number(args[0] ?? "100"));
    case "issue":
      need(2, "issue <ada> <minutes>");
      return issue(args[0]!, args[1]!);
    case "state":
      return state();
    case "seed-live":
      return seedLive();
    case "seed-settings":
      return seedSettings();
    case "fund":
      return fund(args);
    case "fund-token":
      return fundToken(args);
    case "seed-preprod":
      return seedPreprod();
    case "list":
      need(2, "list <deed> <ada>");
      return actOnDeed("list", args[0]!, args[1]);
    case "buy":
    case "cancel":
    case "claim":
    case "retire":
      need(1, `${command} <deed>`);
      return actOnDeed(command, args[0]!);
    case "pause":
      return setPaused(true);
    case "unpause":
      return setPaused(false);
    default:
      throw new Error(
        `Unknown command "${command}". Use: status | deploy | issue | state | list | buy | cancel | claim | retire | pause | unpause`,
      );
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
