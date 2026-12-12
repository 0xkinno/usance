import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { deserializeAddress, type BuiltTx } from "@meshsdk/core";

import { markInvalid, RefusalEvaluator } from "./attempt.js";
import { Usance } from "./client.js";
import { createWalletFromEnv, loadDeployment, loadEnv, resolveNetwork, waitForTx } from "./node.js";
import { chainTime, ProtocolSettings } from "./settings.js";

// `seed-settings`: the governance proof on preprod. The protocol's terms live in a Settings UTxO
// that only the auth key can change. This run changes the fee, then pauses the protocol and shows
// the three things pause must do: a buy is refused, a new issue is refused, and a seller can still
// cancel. Every transaction hash is recorded in deployments/preprod-settings.json.

const ADA = 1_000_000n;
const FILE = "../deployments/preprod-settings.json";
const REFUSALS = "../deployments/preprod-refusals.json";

type Step = { key: string; what: string; tx: string; at: string };
type Rec = { feeFromBps?: number; feeToBps?: number; steps: Step[]; refusals: Record<string, unknown>[] };

const load = (): Rec => {
  try {
    return JSON.parse(readFileSync(FILE, "utf8")) as Rec;
  } catch {
    return { steps: [], refusals: [] };
  }
};
const write = (path: string, v: unknown) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(v, null, 2)}\n`);
};

export async function seedSettings(): Promise<void> {
  const envA = loadEnv(undefined, "A");
  const envB = loadEnv(undefined, "B");
  if (!envA.ok || !envB.ok) throw new Error("MNEMONIC and MNEMONIC_B must both be set in .env.local");
  const A = await createWalletFromEnv(envA.env);
  const B = await createWalletFromEnv(envB.env);
  const network = await resolveNetwork(envA.env, A.provider);
  const addrA = await A.wallet.getChangeAddress();
  const addrB = await B.wallet.getChangeAddress();
  const keyA = deserializeAddress(addrA).pubKeyHash!;
  const record = loadDeployment("../deployments/preprod.json");
  if (!record) throw new Error("Deploy first: seed-preprod");
  const a = new Usance({ provider: A.provider, network, wallet: A.wallet, deployment: record });
  const settings = new ProtocolSettings({ provider: A.provider, wallet: A.wallet, network, deployment: record });
  const rec = load();
  const save = () => write(FILE, rec);
  const done = (k: string) => rec.steps.find((s) => s.key === k);

  const land = async (key: string, what: string, built: BuiltTx) => {
    const known = done(key);
    if (known) return known.tx;
    await built.sign();
    await built.submit();
    await waitForTx(A.provider, built.txHash, addrA, 300_000);
    rec.steps.push({ key, what, tx: built.txHash, at: new Date().toISOString() });
    save();
    console.log(`${what}: ${built.txHash}`);
    return built.txHash;
  };
  const waitUntil = async (t: number) => {
    while ((await chainTime(A.provider)) <= t + 45_000) await new Promise((r) => setTimeout(r, 5000));
  };
  const change = async (key: string, what: string, edit: (t: Awaited<ReturnType<typeof settings.read>>["terms"]) => Awaited<ReturnType<typeof settings.read>>["terms"]) => {
    if (done(`${key}-apply`)) return;
    const state = await settings.read();
    if (state.pending === null) {
      const p = await settings.propose(edit(state.terms));
      await land(`${key}-propose`, `${what} (propose)`, p.built);
      await waitUntil(p.applyAfter);
    } else {
      await waitUntil(state.pending.applyAfter);
    }
    await land(`${key}-apply`, `${what} (apply)`, await settings.apply());
  };

  const now0 = await settings.read();
  rec.feeFromBps ??= now0.terms.feeBps === 80 && done("fee-apply") ? 100 : now0.terms.feeBps;

  // 1. the fee: 100 to 80 basis points
  await change("fee", "Fee 100 to 80 bps", (t) => ({ ...t, feeBps: 80 }));
  rec.feeToBps = 80;
  save();

  // 2. a deed to list, so the pause has something to act on
  let name = rec.steps.find((s) => s.key === "issue")?.what.split(" ")[1];
  if (!done("issue")) {
    const t = await chainTime(A.provider);
    const { built, deed } = await a.issue({
      vesting: [{ policyId: "", assetName: "", total: 10n * ADA }],
      startTime: t,
      endTime: t + 20 * 60_000,
      lockerKeyHash: keyA,
      ttlMs: 300_000,
    });
    name = deed.name;
    await land("issue", `issued ${deed.name} (10 ADA, 20 min)`, built);
  }
  name = rec.steps.find((s) => s.key === "issue")!.what.split(" ")[1]!;
  if (!done("list")) await land("list", "listed for 12 ADA", await a.list(name, 12n * ADA, keyA, addrA));

  // 3. pause
  await change("pause", "Pause on", (t) => ({ ...t, paused: true }));

  // 4. while paused: a buy and an issue by wallet B are refused on chain; A can still cancel
  const refusal = new RefusalEvaluator(B.provider);
  const evil = new Usance({ provider: B.provider, network, wallet: B.wallet, deployment: record, evaluator: refusal });
  const refused = async (id: string, rule: string, goal: string, build: () => Promise<BuiltTx>) => {
    if (rec.refusals.find((r) => r.id === id && r.tx)) return;
    const built = await build();
    if (!refusal.last.refused) {
      console.log(`!! ${id}: NOT REFUSED`);
      rec.refusals.push({ id, rule, goal, refusedBy: "NOT REFUSED" });
      save();
      return;
    }
    const cbor = (await built.sign()).signedTx!;
    const tx = await B.provider.submitTx(markInvalid(cbor));
    await waitForTx(B.provider, tx, addrB, 150_000).catch(() => new Promise((r) => setTimeout(r, 45_000)));
    rec.refusals.push({ id, rule, goal, refusedBy: "scripts", reason: refusal.last.reason.split("\n").slice(-3).join(" ").slice(0, 300), tx, at: new Date().toISOString() });
    save();
    console.log(`refused ${id}: ${tx}`);
  };
  await refused("buy-while-paused", "M2", "Buy a listed deed while the protocol is paused", async () => {
    const listed = (await evil.listings()).find((l) => l.listing.deed === name)!;
    return evil.buy(listed);
  });
  await refused("issue-while-paused", "I8", "Issue a new deed while the protocol is paused", async () => {
    const t = await chainTime(B.provider);
    return (
      await evil.issue({ vesting: [{ policyId: "", assetName: "", total: 10n * ADA }], startTime: t, endTime: t + 600_000, lockerKeyHash: deserializeAddress(addrB).pubKeyHash!, ttlMs: 300_000 })
    ).built;
  });
  if (!done("cancel-paused")) {
    const listed = (await a.listings()).find((l) => l.listing.deed === name)!;
    await land("cancel-paused", "Seller cancels the listing while paused", await a.cancel(listed));
  }

  // 5. unpause
  await change("unpause", "Pause off", (t) => ({ ...t, paused: false }));

  // fold the two refusals into the main record the site reads
  const all = JSON.parse(readFileSync(REFUSALS, "utf8")) as Record<string, unknown>[];
  for (const r of rec.refusals) {
    const i = all.findIndex((x) => x.id === r.id);
    if (i >= 0) all.splice(i, 1);
    all.push(r);
  }
  write(REFUSALS, all);
  save();
  console.log("Wrote deployments/preprod-settings.json and updated preprod-refusals.json");
}
