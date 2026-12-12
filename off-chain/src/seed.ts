import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

import { deserializeAddress, type BuiltTx } from "@meshsdk/core";
import { Serialization } from "@meshsdk/core-cst";

import { ATTACKS } from "./attacks.js";
import { markInvalid, RefusalEvaluator } from "./attempt.js";
import { Usance } from "./client.js";
import {
  createWalletFromEnv,
  deploymentFile,
  loadDeployment,
  loadEnv,
  resolveNetwork,
  saveDeployment,
  waitForTx,
  type DeploymentRecord,
} from "./node.js";
import { gatherContext, tryAttack } from "./scenario.js";
import { launchSettings } from "./settings.js";
import type { Terms } from "./usance.js";

// `seed-preprod`: the live proof run. Wallet A deploys, issues four deeds and lists
// them; wallet B buys, claims and then attacks. Every honest step is recorded with its
// cost; every attack is sent with the is_valid flag cleared, so the ledger records the
// script failure and takes only the collateral. Output goes to ../deployments/.

const ADA = 1_000_000n;
const out = (name: string, data: unknown) => {
  const path = `../deployments/${name}.json`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
};

type Cost = { action: string; mem: number; steps: number; fee: number; size: number; tx: string };

function costOf(action: string, built: BuiltTx): Cost {
  const tx = Serialization.Transaction.fromCbor(built.tx as never);
  const redeemers = tx.witnessSet().redeemers()?.values() ?? [];
  let mem = 0;
  let steps = 0;
  for (const r of redeemers) {
    mem += Number(r.exUnits().mem());
    steps += Number(r.exUnits().steps());
  }
  return {
    action,
    mem,
    steps,
    fee: Number(tx.body().fee()),
    size: built.tx.length / 2,
    tx: built.txHash,
  };
}

const keyOf = (a: string) => deserializeAddress(a).pubKeyHash!;

export async function seedPreprod(): Promise<void> {
  const envA = loadEnv(undefined, "A");
  const envB = loadEnv(undefined, "B");
  if (!envA.ok || !envB.ok) throw new Error("MNEMONIC and MNEMONIC_B must both be set in .env.local");
  const A = await createWalletFromEnv(envA.env);
  const B = await createWalletFromEnv(envB.env);
  const network = await resolveNetwork(envA.env, A.provider);
  const addrA = await A.wallet.getChangeAddress();
  const addrB = await B.wallet.getChangeAddress();
  const label = envA.env.network;
  const path = deploymentFile(label);
  const costs: Cost[] = [];
  const flow: { step: string; tx: string }[] = [];

  const send = async (step: string, built: BuiltTx, address: string, action?: string) => {
    if (action) costs.push(costOf(action, built));
    await built.sign();
    await built.submit();
    await waitForTx(A.provider, built.txHash, address, 300_000);
    flow.push({ step, tx: built.txHash });
    console.log(`${step}: ${built.txHash}`);
    return built.txHash;
  };

  // ---- deploy (once)
  let record = loadDeployment(path);
  if (record === null) {
    const terms: Terms = {
      feeBps: 100,
      feeAddress: addrA,
      paused: false,
      minRecoveryGraceMs: 600_000,
      maxAssets: 4,
    };
    const launch = await launchSettings({ provider: A.provider, wallet: A.wallet, network, applyDelay: 0, terms });
    const settingsTx = await send("settings launched", launch.built, addrA, "launch settings");
    const tmp = new Usance({ provider: A.provider, network, wallet: A.wallet, deployment: launch.deployment });
    const regTx = await send("deed script registered", await tmp.registerDeed(), addrA, "register deed script");
    record = {
      ...launch.deployment,
      network: label,
      deedHash: tmp.scripts.deedHash,
      marketHash: tmp.scripts.marketHash,
      marketAddress: tmp.scripts.marketAddress,
      settingsPolicy: tmp.scripts.settings.policyId,
      txs: { settings: settingsTx, register: regTx },
    } as DeploymentRecord;
    saveDeployment(record, path);
  }

  const a = new Usance({ provider: A.provider, network, wallet: A.wallet, deployment: record });
  const b = new Usance({ provider: B.provider, network, wallet: B.wallet, deployment: record });

  // ---- issue four deeds: d1, d2 stream over 15 minutes; d3 is the victim; d4 is spare
  const names: string[] = [];
  for (const [ada, minutes] of [[40n, 15], [30n, 15], [25n, 60], [20n, 60]] as const) {
    const now = Date.now();
    const { built, deed } = await a.issue({
      vesting: [{ policyId: "", assetName: "", total: ada * ADA }],
      startTime: now,
      endTime: now + minutes * 60_000,
      lockerKeyHash: keyOf(addrA),
      ttlMs: 300_000,
    });
    await send(`issued ${deed.name.slice(0, 8)} (${ada} ADA over ${minutes} min)`, built, addrA, "issue");
    names.push(deed.name);
  }
  const [d1, d2, d3, d4] = names as [string, string, string, string];

  // ---- list d1, d2, d4 (d3 stays with A)
  for (const [d, price] of [[d1, 45n], [d2, 35n], [d4, 22n]] as const) {
    await send(`listed ${d.slice(0, 8)}`, await a.list(d, price * ADA, keyOf(addrA), addrA), addrA, "list");
  }

  // ---- B buys d1 (single) and claims once the stream has begun
  const listings = await a.listings();
  const l1 = listings.find((l) => l.listing.deed === d1)!;
  await send(`bought ${d1.slice(0, 8)}`, await b.buy(l1), addrB, "buy");
  await new Promise((r) => setTimeout(r, 120_000));
  await send(`claimed ${d1.slice(0, 8)}`, await b.claim(d1), addrB, "claim");

  // ---- the attacks, as wallet B
  const refusal = new RefusalEvaluator(B.provider);
  const evil = new Usance({ provider: B.provider, network, wallet: B.wallet, deployment: record, evaluator: refusal });
  const ctx = await gatherContext(evil, d3);
  const refusals: unknown[] = [];
  for (const attack of ATTACKS) {
    const r = await tryAttack(evil, refusal, attack, ctx);
    const row: Record<string, unknown> = { id: attack.id, rule: attack.rule, goal: attack.goal, refusedBy: "scripts" };
    if (!r.built || !r.refused) {
      row.refusedBy = r.buildError ? `build: ${r.buildError.slice(0, 120)}` : "NOT REFUSED";
      refusals.push(row);
      console.log(`!! ${attack.id}: ${row.refusedBy}`);
      continue;
    }
    row.reason = r.reason.split("\n").slice(-3).join(" ").slice(0, 300);
    const signed = (await r.built.sign()) as unknown;
    const cbor = typeof signed === "string" ? signed : (r.built as unknown as { tx: string }).tx;
    try {
      const hash = await B.provider.submitTx(markInvalid(cbor));
      row.tx = hash;
      row.at = new Date().toISOString();
      console.log(`refused ${attack.id}: ${hash}`);
    } catch (e) {
      row.submitError = e instanceof Error ? e.message.slice(0, 200) : String(e);
      console.log(`?? ${attack.id}: ${row.submitError}`);
    }
    refusals.push(row);
    await new Promise((r) => setTimeout(r, 4000));
  }

  out("preprod-flow", flow);
  out("costs", costs.map(({ tx: _t, ...c }) => c));
  out("preprod-refusals", refusals);
  console.log("Wrote deployments/preprod-flow.json, costs.json and preprod-refusals.json");
}
