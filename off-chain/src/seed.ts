import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

import { deserializeAddress, output, type BuiltTx } from "@meshsdk/core";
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

type Flow = { key: string; step: string; tx: string };
type State = { names: string[]; flow: Flow[]; costs: Cost[]; refusals?: Record<string, unknown>[] };
const STATE = "../deployments/preprod-state.json";

function loadState(): State {
  try {
    return JSON.parse(readFileSync(STATE, "utf8")) as State;
  } catch {
    return { names: [], flow: [], costs: [] };
  }
}

/** Fee and execution units of a transaction already on chain, read from its CBOR. */
export async function costOfHash(action: string, hash: string): Promise<Cost> {
  const res = await fetch("https://preprod.koios.rest/api/v1/tx_cbor", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ _tx_hashes: [hash] }),
  });
  const cbor = ((await res.json()) as { cbor: string }[])[0]!.cbor;
  const tx = Serialization.Transaction.fromCbor(cbor as never);
  let mem = 0;
  let steps = 0;
  for (const r of tx.witnessSet().redeemers()?.values() ?? []) {
    mem += Number(r.exUnits().mem());
    steps += Number(r.exUnits().steps());
  }
  return { action, mem, steps, fee: Number(tx.body().fee()), size: cbor.length / 2, tx: hash };
}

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
  const state = loadState();
  const costs = state.costs;
  const flow = state.flow;
  const save = () => out("preprod-state", state);
  const hasStep = (key: string) => flow.find((f) => f.key === key);

  // Every step is recorded as it lands, so a run that stops can be resumed without repeating it.
  const send = async (key: string, step: string, built: BuiltTx, address: string, action?: string) => {
    const known = hasStep(key);
    if (known) return known.tx;
    if (action) costs.push(costOf(action, built));
    await built.sign();
    await built.submit();
    await waitForTx(A.provider, built.txHash, address, 300_000);
    flow.push({ key, step, tx: built.txHash });
    save();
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
    const settingsTx = await send("settings", "settings launched", launch.built, addrA, "launch settings");
    const tmp = new Usance({ provider: A.provider, network, wallet: A.wallet, deployment: launch.deployment });
    const regTx = await send("register", "deed script registered", await tmp.registerDeed(), addrA, "register deed script");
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
  const names = state.names;
  let i = 0;
  for (const [ada, minutes] of [[40n, 15], [30n, 15], [25n, 60], [20n, 60]] as const) {
    i += 1;
    if (names.length >= i) continue;
    const now = Date.now();
    const { built, deed } = await a.issue({
      vesting: [{ policyId: "", assetName: "", total: ada * ADA }],
      startTime: now,
      endTime: now + minutes * 60_000,
      lockerKeyHash: keyOf(addrA),
      ttlMs: 300_000,
    });
    await send(`issue${i}`, `issued ${deed.name.slice(0, 8)} (${ada} ADA over ${minutes} min)`, built, addrA, "issue");
    names.push(deed.name);
    save();
  }
  const [d1, d2, d3, d4] = names as [string, string, string, string];

  // ---- list d1, d2, d4 (d3 stays with A)
  for (const [d, price] of [[d1, 45n], [d2, 35n], [d4, 22n]] as const) {
    if (hasStep(`list-${d}`)) continue;
    await send(`list-${d}`, `listed ${d.slice(0, 8)}`, await a.list(d, price * ADA, keyOf(addrA), addrA), addrA, "list");
  }

  // ---- B buys d1 (single) and claims once the stream has begun
  if (!hasStep("buy")) {
    const listings = await a.listings();
    const l1 = listings.find((l) => l.listing.deed === d1)!;
    await send("buy", `bought ${d1.slice(0, 8)}`, await b.buy(l1), addrB, "buy");
    await new Promise((r) => setTimeout(r, 120_000));
  }
  if (!hasStep("claim")) await send("claim", `claimed ${d1.slice(0, 8)}`, await b.claim(d1), addrB, "claim");

  // The claim leaves wallet B with one UTxO that also holds the deed. The attacks need a plain
  // ADA UTxO as an issue seed, so split one off first.
  if (!(await b.plainUtxo())) {
    await send("split", "split a plain UTxO for the attacker", await b.buildParts([output({ address: addrB, value: { lovelace: 60n * ADA } })]), addrB);
  }

  // ---- the attacks, as wallet B
  const refusal = new RefusalEvaluator(B.provider);
  const evil = new Usance({ provider: B.provider, network, wallet: B.wallet, deployment: record, evaluator: refusal });
  const refusals = (state.refusals ??= []);
  for (const attack of ATTACKS) {
    // A refused transaction consumes the collateral input, so each attack starts from fresh UTxOs.
    if (refusals.find((x) => x.id === attack.id && x.tx)) continue;
    const prior = refusals.findIndex((x) => x.id === attack.id);
    if (prior >= 0) refusals.splice(prior, 1);
    const ctx = await gatherContext(evil, d3);
    const r = await tryAttack(evil, refusal, attack, ctx);
    const row: Record<string, unknown> = { id: attack.id, rule: attack.rule, goal: attack.goal, refusedBy: "scripts" };
    if (!r.built || !r.refused) {
      row.refusedBy = r.buildError ? `build: ${r.buildError.slice(0, 120)}` : "NOT REFUSED";
      refusals.push(row);
      console.log(`!! ${attack.id}: ${row.refusedBy}`);
      continue;
    }
    row.reason = r.reason.split("\n").slice(-3).join(" ").slice(0, 300);
    const cbor = (await r.built.sign()).signedTx!;
    try {
      const hash = await B.provider.submitTx(markInvalid(cbor));
      row.tx = hash;
      row.at = new Date().toISOString();
      console.log(`refused ${attack.id}: ${hash}`);
      await waitForTx(B.provider, hash, addrB, 150_000).catch(() => new Promise((r) => setTimeout(r, 45_000)));
    } catch (e) {
      row.submitError = e instanceof Error ? e.message.slice(0, 200) : String(e);
      console.log(`?? ${attack.id}: ${row.submitError}`);
    }
    refusals.push(row);
    save();
  }

  out("preprod-flow", flow.map(({ key: _k, ...f }) => f));
  out("costs", costs.map(({ tx: _t, ...c }) => c));
  out("preprod-refusals", refusals);
  console.log("Wrote deployments/preprod-flow.json, costs.json and preprod-refusals.json");
}
