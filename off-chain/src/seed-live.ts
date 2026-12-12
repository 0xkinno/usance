import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { deserializeAddress, TxBuilder, type BuiltTx } from "@meshsdk/core";

import { Usance } from "./client.js";
import { createWalletFromEnv, loadDeployment, loadEnv, resolveNetwork, waitForTx } from "./node.js";
import { chainTime } from "./settings.js";
import { mintWageParts, TOKEN_NAME, TOKEN_NAME_HEX, wagePolicy } from "./token.js";

// `seed-live`: the board a judge sees. It mints the demo token and issues deeds whose
// schedules run through the judging window, so a visitor opens a stream that is still
// flowing: a token grant sold at a discount. Resumable: each step is recorded as it lands.

const ADA = 1_000_000n;
const DAY = 86_400_000;
const FILE = "../deployments/preprod-live.json";

type Deed = { name: string; label: string; asset: string; total: string; startTime: number; endTime: number; recoveryTime: number; price: string | null; listTx?: string; issueTx: string };
type Live = { tokenPolicy?: string; tokenName: string; mintTx?: string; referencePriceAda: number; cancelled: string[]; deeds: Deed[] };

function load(): Live {
  try {
    return JSON.parse(readFileSync(FILE, "utf8")) as Live;
  } catch {
    return { tokenName: TOKEN_NAME, referencePriceAda: 0.0011, cancelled: [], deeds: [] };
  }
}
const save = (s: Live) => {
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, `${JSON.stringify(s, null, 2)}\n`);
};

export async function seedLive(): Promise<void> {
  const envA = loadEnv(undefined, "A");
  if (!envA.ok) throw new Error("MNEMONIC must be set in .env.local");
  const A = await createWalletFromEnv(envA.env);
  const network = await resolveNetwork(envA.env, A.provider);
  const addr = await A.wallet.getChangeAddress();
  const key = deserializeAddress(addr).pubKeyHash!;
  const record = loadDeployment("../deployments/preprod.json");
  if (!record) throw new Error("Deploy first: seed-preprod");
  const a = new Usance({ provider: A.provider, network, wallet: A.wallet, deployment: record });
  const live = load();

  const land = async (what: string, built: BuiltTx) => {
    await built.sign();
    await built.submit();
    await waitForTx(A.provider, built.txHash, addr, 300_000);
    console.log(`${what}: ${built.txHash}`);
    return built.txHash;
  };

  // 1. the demo token
  const policy = wagePolicy(key);
  live.tokenPolicy = policy;
  if (!live.mintTx) {
    const builder = new TxBuilder({ network, provider: A.provider });
    const built = await builder.build(await mintWageParts({ keyHash: key, address: addr, amount: 5_000_000n }), { payer: A.wallet });
    live.mintTx = await land("minted tWAGE", built);
    save(live);
  }

  // 2. take the finished listings off the board
  for (const l of await a.listings()) {
    if (live.cancelled.includes(l.listing.deed) || live.deeds.some((d) => d.name === l.listing.deed)) continue;
    await land(`cancelled listing ${l.listing.deed.slice(0, 8)}`, await a.cancel(l));
    live.cancelled.push(l.listing.deed);
    save(live);
  }

  // 3. the live deeds
  const now = await chainTime(A.provider);
  const end7 = Date.UTC(2026, 11, 20, 18, 0, 0);
  const end19 = Date.UTC(2026, 11, 31, 18, 0, 0);
  const plan: { label: string; tokens: bigint | null; adaTotal: bigint; end: number; price: bigint | null }[] = [
    { label: "86400 tWAGE to 20 Dec", tokens: 86_400n, adaTotal: 0n, end: end7, price: 60n * ADA },
    { label: "43200 tWAGE to 20 Dec", tokens: 43_200n, adaTotal: 0n, end: end7, price: 30n * ADA },
    { label: "250000 tWAGE to 31 Dec", tokens: 250_000n, adaTotal: 0n, end: end19, price: 150n * ADA },
    { label: "500000 tWAGE over 30 days", tokens: 500_000n, adaTotal: 0n, end: now + 30 * DAY, price: null },
    { label: "100 ADA to 20 Dec", tokens: null, adaTotal: 100n * ADA, end: end7, price: 85n * ADA },
  ];
  for (const [i, p] of plan.entries()) {
    if (live.deeds[i]) continue;
    const start = now;
    const vesting = p.tokens !== null
      ? [{ policyId: policy, assetName: TOKEN_NAME_HEX, total: p.tokens }]
      : [{ policyId: "", assetName: "", total: p.adaTotal }];
    const { built, deed } = await a.issue({
      vesting,
      startTime: start,
      endTime: p.end,
      recoveryTime: p.end + 7 * DAY,
      lockerKeyHash: key,
      ttlMs: 300_000,
    });
    const issueTx = await land(`issued ${p.label}`, built);
    const row: Deed = {
      name: deed.name,
      label: p.label,
      asset: p.tokens !== null ? `${policy}.${TOKEN_NAME_HEX}` : "lovelace",
      total: (p.tokens ?? p.adaTotal).toString(),
      startTime: start,
      endTime: p.end,
      recoveryTime: p.end + 7 * DAY,
      price: p.price?.toString() ?? null,
      issueTx,
    };
    live.deeds[i] = row;
    save(live);
    if (p.price !== null) {
      row.listTx = await land(`listed ${p.label} at ${Number(p.price) / 1e6} ADA`, await a.list(deed.name, p.price, key, addr));
      save(live);
    }
  }
  console.log(`Wrote ${FILE}`);
}
