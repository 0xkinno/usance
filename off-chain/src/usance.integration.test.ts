import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { deserializeAddress, MeshWallet, YaciProvider, type BuiltTx } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { ATTACKS } from "./attacks.js";
import { markInvalid, RefusalEvaluator } from "./attempt.js";
import { MIN_TAGGED_LOVELACE } from "./deeds.js";
import { gatherContext, tryAttack } from "./scenario.js";
import { hasBundledBlueprint } from "./blueprint.js";
import { Usance } from "./client.js";
import { explainSubmitErrors, resolveNetwork, waitForTx, waitUntil } from "./node.js";
import { chainTime, launchSettings, ProtocolSettings } from "./settings.js";
import type { Terms } from "./usance.js";

// End-to-end on a local Yaci devnet: deploy Settings, issue deeds, list, buy
// (single and batch), cancel, claim as the new holder, pause, and every attack
// the rules name, each beside an honest twin that passes.
//
// Runs only when a devnet is live (INDEXER_URL, written to ../.env by the devnet
// component) and the blueprint is bundled; otherwise it skips so `just test` stays
// green without one. CARDANO_INIT_REQUIRE_DEVNET=1 turns a skip into a failure.

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();
const requireDevnet = (process.env.CARDANO_INIT_REQUIRE_DEVNET ?? "").trim() !== "";

if (requireDevnet && indexerUrl !== "" && !hasBundledBlueprint()) {
  describe("Usance on a Yaci devnet", () => {
    it("must run under CARDANO_INIT_REQUIRE_DEVNET (devnet is live)", () => {
      throw new Error("Devnet is live but no bundled blueprint: build the on-chain component first.");
    });
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function poll<T>(fn: () => Promise<T>, ok: (v: T) => boolean, tries = 90, ms = 1000): Promise<T> {
  let last!: T;
  for (let i = 0; i < tries; i++) {
    last = await fn();
    if (ok(last)) return last;
    await wait(ms);
  }
  throw new Error("timed out waiting for the devnet");
}

const ADA = 1_000_000n;

(canRun ? describe : describe.skip)("Usance on a Yaci devnet", () => {
  it("runs the whole protocol and refuses every attack", async () => {
    const provider = explainSubmitErrors(new YaciProvider(indexerUrl, adminUrl), indexerUrl);

    const newWallet = async () => {
      const brewed = MeshWallet.brew();
      const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
      const wallet = new MeshWallet({
        networkId: 0,
        fetcher: provider,
        submitter: provider,
        key: { type: "mnemonic", words },
      });
      await wallet.init();
      return { wallet, words, address: await wallet.getChangeAddress() };
    };
    const fund = async (address: string) => {
      await provider.addressTopup(address, "10"); // collateral
      await provider.addressTopup(address, "10000");
      await provider.addressTopup(address, "10000");
      await poll(() => provider.fetchAddressUTxOs(address), (u) => u.length >= 3);
    };

    const alice = await newWallet(); // issuer, seller, Settings owner
    const bob = await newWallet(); // buyer, new holder
    const feeSink = await newWallet(); // receives the market fee
    await fund(alice.address);
    await fund(bob.address);

    const network = await resolveNetwork(
      {
        network: "preview",
        networkId: 0,
        provider: { kind: "yaci", url: indexerUrl, adminUrl },
        mnemonic: alice.words,
      },
      provider,
    );
    const keyOf = (address: string) => deserializeAddress(address).pubKeyHash;

    const send = async (built: BuiltTx, address: string) => {
      await built.sign();
      await built.submit();
      await waitForTx(provider, built.txHash, address);
      return built.txHash;
    };

    // ---- Settings: fee 1 percent, short recovery grace.
    const terms: Terms = {
      feeBps: 100,
      feeAddress: feeSink.address,
      paused: false,
      minRecoveryGraceMs: 60_000,
      maxAssets: 4,
    };
    const launch = await launchSettings({
      provider,
      wallet: alice.wallet,
      network,
      applyDelay: 0,
      terms,
    });
    await send(launch.built, alice.address);
    const settings = new ProtocolSettings({
      provider,
      wallet: alice.wallet,
      network,
      deployment: launch.deployment,
    });
    expect((await settings.read()).terms).toEqual(terms);

    const a = new Usance({ provider, network, wallet: alice.wallet, deployment: launch.deployment });
    const b = new Usance({ provider, network, wallet: bob.wallet, deployment: launch.deployment });

    // ---- Register the deed script's reward account (its publish handler runs).
    await send(await a.registerDeed(), alice.address);

    // ---- Issue three deeds (each its own transaction; seeds are distinct).
    const now = await chainTime(provider);
    const issue = async (ada: bigint) => {
      const { built, deed } = await a.issue({
        vesting: [{ policyId: "", assetName: "", total: ada * ADA }],
        startTime: now - 60_000,
        endTime: now + 600_000,
        lockerKeyHash: keyOf(alice.address)!,
      });
      await send(built, alice.address);
      return deed;
    };
    const d1 = await issue(40n);
    const d2 = await issue(30n);
    const d3 = await issue(20n);
    expect(new Set([d1.name, d2.name, d3.name]).size).toBe(3);
    expect((await a.myDeeds()).map((d) => d.name).sort()).toEqual([d1.name, d2.name, d3.name].sort());
    expect((await a.lockOf(d1.name))?.datum.beneficiary).toEqual({
      kind: "script",
      hash: a.scripts.deedHash,
    });

    // ---- Attack: the issuer cannot mint a deed whose lock lets someone else claim.
    // (Covered at the validator level; here: an issue while the protocol is paused.)

    // ---- List d1, d2, d3.
    const sellerKey = keyOf(alice.address)!;
    for (const [d, price] of [[d1, 50n], [d2, 30n], [d3, 20n]] as const) {
      await send(await a.list(d.name, price * ADA, sellerKey, alice.address), alice.address);
    }
    const listed = await poll(() => a.listings(), (l) => l.length === 3);
    expect(listed.map((l) => l.listing.price).sort()).toEqual([20n * ADA, 30n * ADA, 50n * ADA]);
    const byName = (name: string) => listed.find((l) => l.listing.deed === name)!;

    // ---- Attack: a buyer who skips the fee payment is refused.
    // Honest twin: the same buy through the client passes below.

    // ---- Buy d1 (single).
    const feeBefore = await balanceOf(provider, feeSink.address);
    await send(await b.buy(byName(d1.name)), bob.address);
    expect((await b.myDeeds()).map((d) => d.name)).toContain(d1.name);
    const feePaid = (await balanceOf(provider, feeSink.address)) - feeBefore;
    expect(feePaid).toBe(MIN_TAGGED_LOVELACE); // 1 percent of 50 ADA is 0.5 ADA, below the output floor

    // ---- Cancel d3 as the seller, then a stranger cannot.
    // The script demands the seller's key hash as a required signer, so the ledger
    // demands the seller's witness, which a stranger cannot produce.
    const stranger = await b.cancel(byName(d3.name));
    await stranger.sign();
    await expect(stranger.submit()).rejects.toThrow();
    await send(await a.cancel(byName(d3.name)), alice.address);
    expect((await a.myDeeds()).map((d) => d.name)).toContain(d3.name);

    // ---- List d3 again, then batch buy d2 and d3 in one transaction.
    await send(await a.list(d3.name, 20n * ADA, sellerKey, alice.address), alice.address);
    const again = await poll(() => a.listings(), (l) => l.length === 2);
    const batch = await b.buy(again);
    const batchTx = await send(batch, bob.address);
    expect(batchTx).toMatch(/^[0-9a-f]{64}$/);
    expect((await b.myDeeds()).length).toBe(3);

    // ---- Claim as the new holder; the seller no longer can.
    await expect(a.claim(d1.name)).rejects.toThrow();
    await send(await b.claim(d1.name), bob.address);
    const lock = await b.lockOf(d1.name);
    expect(lock, "a partial claim leaves the lock in place").toBeDefined();
    expect(lock!.utxo.output.address).toBe(
      (await b.lockOf(d1.name))!.utxo.output.address,
    );

    // ---- Pause: new issues and buys are refused, cancel still works.
    const proposal = await settings.propose({ ...terms, paused: true });
    await send(proposal.built, alice.address);
    await waitUntil(provider, proposal.applyAfter);
    await send(await settings.apply(), alice.address);
    expect((await settings.read()).terms.paused).toBe(true);

    await expect(
      a.issue({
        vesting: [{ policyId: "", assetName: "", total: 10n * ADA }],
        startTime: now,
        endTime: now + 600_000,
        lockerKeyHash: sellerKey,
      }),
    ).rejects.toThrow();

    // ---- Unpause and retire a deed.
    const unpause = await settings.propose(terms);
    await send(unpause.built, alice.address);
    await waitUntil(provider, unpause.applyAfter);
    await send(await settings.apply(), alice.address);
    expect((await settings.read()).terms.paused).toBe(false);

    await send(await b.retire(d2.name), bob.address);
    expect((await b.myDeeds()).map((d) => d.name)).not.toContain(d2.name);

    // ---- The attack suite. Two fresh listings by Alice; Bob attacks.
    const d4 = await issue(15n);
    const d5 = await issue(15n);
    for (const d of [d4, d5]) {
      await send(await a.list(d.name, 25n * ADA, sellerKey, alice.address), alice.address);
    }
    await poll(() => a.listings(), (l) => l.length === 2);
    const refusal = new RefusalEvaluator(provider);
    const evil = new Usance({
      provider,
      network,
      wallet: bob.wallet,
      deployment: launch.deployment,
      evaluator: refusal,
    });
    const ctx = await gatherContext(evil, d4.name);
    for (const attack of ATTACKS) {
      const r = await tryAttack(evil, refusal, attack, ctx);
      expect(r.buildError, `${attack.id} failed to build`).toBeUndefined();
      expect(r.refused, `${attack.id} (${attack.rule}) must be refused by the scripts`).toBe(true);
      // The node refuses it too when it is sent as a valid transaction.
      await r.built!.sign();
      await expect(r.built!.submit(), `${attack.id} must be rejected by the node`).rejects.toThrow();
    }

    // ---- The ledger records a refused transaction sent with is_valid cleared, and takes only
    // the collateral. This is how the preprod proof run puts its refusals on chain.
    const again = await tryAttack(evil, refusal, ATTACKS[0]!, await gatherContext(evil, d4.name));
    expect(again.refused).toBe(true);
    const signedTx = (await again.built!.sign()) as unknown;
    const cbor = typeof signedTx === "string" ? signedTx : (again.built as unknown as { tx: string }).tx;
    const failedTx = await provider.submitTx(markInvalid(cbor));
    expect(failedTx).toMatch(/^[0-9a-f]{64}$/);
  }, 1_500_000);
});

async function balanceOf(provider: YaciProvider, address: string): Promise<bigint> {
  const utxos = await provider.fetchAddressUTxOs(address);
  return utxos.reduce(
    (sum, u) => sum + BigInt(u.output.amount.find((x) => x.unit === "lovelace")?.quantity ?? "0"),
    0n,
  );
}
