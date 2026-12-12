import {
  networkConfig,
  toMeshUtxo,
  TxBuilder,
  type BuiltTx,
  type IEvaluator,
  type PartEntry,
  type NetworkInput,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";
import type { VestedAsset, VestingDatum } from "@contracts-library/meshjs";

import { bundledBlueprint, usanceCode, type Blueprint } from "./blueprint.js";
import {
  buyParts,
  cancelParts,
  claimDeedParts,
  decodeVestingDatum,
  feeOf,
  issueParts,
  listParts,
  registerDeedParts,
  retireParts,
  LOCK_MIN_LOVELACE,
  TOKEN_LOCK_MIN_LOVELACE,
} from "./deeds.js";
import {
  chainTime,
  findSettingsUtxo,
  settingsRefFor,
  type SettingsDeployment,
  type UsanceProvider,
  decodeSettings,
  type SettingsState,
} from "./settings.js";
import {
  decodeListing,
  deedName,
  deedUnit,
  lockAddress,
  usanceScripts,
  type Listing,
  type Terms,
  type UsanceScripts,
} from "./usance.js";

/** A listed deed with its UTxO. */
export type ListedDeed = { utxo: UTxO; listing: Listing };

/** A deed's lock with its decoded schedule. */
export type DeedLock = { utxo: UTxO; datum: VestingDatum; name: string };

export type UsanceInput = {
  provider: UsanceProvider;
  network: NetworkInput;
  /** The actor: pays, signs, and holds the deeds. */
  wallet: TxWallet;
  deployment: SettingsDeployment;
  blueprint?: Blueprint | null;
  /** Replace the builder's evaluator (the attack suite passes a refusal-recording one). */
  evaluator?: IEvaluator | null;
};

/**
 * Every Usance action as one object. Each action returns a built, UNSIGNED
 * transaction (`await built.sign(); await built.submit()`), so a CLI, a test and a
 * browser wallet drive the same code.
 */
export class Usance {
  readonly scripts: UsanceScripts;
  readonly provider: UsanceProvider;
  readonly wallet: TxWallet;
  readonly networkId: number;
  private readonly builder: TxBuilder;
  private readonly network: NetworkInput;

  constructor(input: UsanceInput) {
    this.provider = input.provider;
    this.wallet = input.wallet;
    this.network = input.network;
    this.networkId = networkConfig(input.network).networkId;
    this.builder = new TxBuilder({
      network: input.network,
      provider: input.provider,
      ...(input.evaluator !== undefined && { evaluator: input.evaluator }),
    });
    const settings = settingsRefFor(input.deployment, this.networkId);
    this.scripts = usanceScripts(
      usanceCode(input.blueprint === undefined ? bundledBlueprint : input.blueprint),
      settings,
      this.networkId,
    );
  }

  /** Build arbitrary parts with this actor as the payer. */
  async buildParts(parts: PartEntry[]): Promise<BuiltTx> {
    return this.builder.build(parts, { payer: this.wallet });
  }

  // ------------------------------------------------------------ reads

  async settingsUtxo(): Promise<UTxO> {
    const u = await findSettingsUtxo(this.provider, this.scripts.settings);
    if (!u) throw new Error(`Settings UTxO not found at ${this.scripts.settings.address}`);
    return u;
  }

  /** The Settings state: current terms and any pending proposal. */
  async settings(): Promise<SettingsState> {
    const u = await this.settingsUtxo();
    return decodeSettings(u.output.plutusData!, this.networkId).state;
  }

  async terms(): Promise<Terms> {
    return (await this.settings()).terms;
  }

  /** Every deed listed at the market. */
  async listings(): Promise<ListedDeed[]> {
    const utxos = await this.provider.fetchAddressUTxOs(this.scripts.marketAddress);
    const out: ListedDeed[] = [];
    for (const utxo of utxos) {
      if (!utxo.output.plutusData) continue;
      try {
        out.push({ utxo, listing: decodeListing(utxo.output.plutusData, this.networkId) });
      } catch {
        // Not a Usance listing: someone sent something else to the market address.
      }
    }
    return out;
  }

  /** A plain-ADA wallet UTxO (no tokens), or undefined. */
  async plainUtxo(): Promise<UTxO | undefined> {
    const { utxos } = await this.builder.readPayer(this.wallet);
    const plain = utxos.find((u) => Object.keys(u.value).length === 1);
    return plain ? toMeshUtxo(plain) : undefined;
  }

  /** Names of deeds held in the actor's wallet. */
  async myDeeds(): Promise<{ name: string; utxo: UTxO }[]> {
    const { utxos } = await this.builder.readPayer(this.wallet);
    return deedsIn(utxos.map(toMeshUtxo), this.scripts.deedHash);
  }

  /** The lock of a deed, with its decoded schedule, or undefined once fully claimed or recovered. */
  async lockOf(name: string): Promise<DeedLock | undefined> {
    const addr = lockAddress(this.scripts.vestingHash, name, this.networkId);
    const utxos = await this.provider.fetchAddressUTxOs(addr);
    const utxo = utxos.find((u) => u.output.plutusData !== undefined);
    if (!utxo) return undefined;
    return { utxo, datum: decodeVestingDatum(utxo.output.plutusData!), name };
  }

  // ------------------------------------------------------------ actions

  /** Register the deed script's stake credential, once per deployment. */
  async registerDeed(): Promise<BuiltTx> {
    return this.builder.build(registerDeedParts(this.scripts), { payer: this.wallet });
  }

  /**
   * Issue a deed with a lock of `vesting` over [startTime, endTime]. The recovery
   * time defaults to the end plus a margin above the grace in the terms.
   */
  async issue(p: {
    vesting: VestedAsset[];
    startTime: number;
    endTime: number;
    recoveryTime?: number;
    /** Transaction lifetime in ms; defaults to 2 minutes. A node can only translate a slot inside its known horizon, which a young devnet keeps near. */
    ttlMs?: number;
    lockerKeyHash: string;
    seed?: UTxO;
  }): Promise<{ built: BuiltTx; deed: { name: string; unit: string; lock: string } }> {
    const settingsUtxo = await this.settingsUtxo();
    const terms = decodeSettings(settingsUtxo.output.plutusData!, this.networkId).state.terms;
    const { utxos } = await this.builder.readPayer(this.wallet);
    // Prefer a plain-ADA UTxO as the seed so no token is dragged into the issue.
    const plain = utxos.find((u) => Object.keys(u.value).length === 1);
    const seedRaw = plain ?? utxos[0];
    if (!p.seed && !seedRaw) throw new Error("No UTxOs found in wallet");
    const seed = p.seed ?? toMeshUtxo(seedRaw!);
    const now = await chainTime(this.provider);
    const validUntil = now + (p.ttlMs ?? 120_000);
    const recoveryTime =
      p.recoveryTime ??
      Math.max(p.endTime, validUntil) + terms.minRecoveryGraceMs + 3_600_000;
    const adaTotal = p.vesting.find((a) => a.policyId === "")?.total ?? 0n;
    const plan = issueParts({
      scripts: this.scripts,
      seed,
      settingsUtxo,
      lockerKeyHash: p.lockerKeyHash,
      vesting: p.vesting,
      startTime: p.startTime,
      endTime: p.endTime,
      recoveryTime,
      validUntil,
      // A lock that holds tokens needs more ADA than the bare minimum for its continuation (F3).
      minLovelace: p.vesting.some((a) => a.policyId !== "")
        ? (adaTotal > TOKEN_LOCK_MIN_LOVELACE ? adaTotal : TOKEN_LOCK_MIN_LOVELACE)
        : adaTotal > LOCK_MIN_LOVELACE
          ? adaTotal
          : LOCK_MIN_LOVELACE,
    });
    const built = await this.builder.build(plan.parts, { payer: this.wallet });
    return { built, deed: { name: plan.name, unit: plan.unit, lock: plan.lock } };
  }

  async list(name: string, priceLovelace: bigint, sellerKeyHash: string, payTo: string): Promise<BuiltTx> {
    const mine = (await this.myDeeds()).find((d) => d.name === name);
    if (!mine) throw new Error(`Deed ${name} is not in the wallet`);
    return this.builder.build(
      listParts({
        scripts: this.scripts,
        deedUtxo: mine.utxo,
        listing: { sellerKeyHash, payTo, deed: name, price: priceLovelace },
      }),
      { payer: this.wallet },
    );
  }

  /** Buy one or more listed deeds in one transaction. */
  async buy(listed: ListedDeed | ListedDeed[]): Promise<BuiltTx> {
    const items = Array.isArray(listed) ? listed : [listed];
    const settingsUtxo = await this.settingsUtxo();
    const terms = decodeSettings(settingsUtxo.output.plutusData!, this.networkId).state.terms;
    const parts = items.flatMap((l) =>
      buyParts({
        scripts: this.scripts,
        listingUtxo: l.utxo,
        listing: l.listing,
        settingsUtxo,
        terms,
      }),
    );
    return this.builder.build(parts, { payer: this.wallet });
  }

  async cancel(listed: ListedDeed): Promise<BuiltTx> {
    return this.builder.build(
      cancelParts({ scripts: this.scripts, listingUtxo: listed.utxo, listing: listed.listing }),
      { payer: this.wallet },
    );
  }

  /** Claim what has vested on the lock of a deed the wallet holds. */
  async claim(name: string): Promise<BuiltTx> {
    const mine = (await this.myDeeds()).find((d) => d.name === name);
    if (!mine) throw new Error(`Deed ${name} is not in the wallet`);
    const lock = await this.lockOf(name);
    if (!lock) throw new Error(`Deed ${name} has no lock left`);
    const validFrom = await chainTime(this.provider);
    return this.builder.build(
      claimDeedParts({
        scripts: this.scripts,
        lockUtxo: lock.utxo,
        datum: lock.datum,
        deedUtxo: mine.utxo,
        validFrom,
      }),
      { payer: this.wallet },
    );
  }

  async retire(name: string): Promise<BuiltTx> {
    return this.builder.build(retireParts(this.scripts, name), { payer: this.wallet });
  }
}

/** Deeds found among UTxOs: unit = deedHash + name. */
export function deedsIn(utxos: UTxO[], deedHash: string): { name: string; utxo: UTxO }[] {
  const out: { name: string; utxo: UTxO }[] = [];
  for (const utxo of utxos) {
    for (const a of utxo.output.amount) {
      if (a.unit.startsWith(deedHash) && a.unit.length > deedHash.length) {
        out.push({ name: a.unit.slice(deedHash.length), utxo });
      }
    }
  }
  return out;
}

export { deedName, deedUnit, feeOf };
