import {
  guard,
  output,
  referenceInput,
  spend,
  mint,
  validity,
  type Asset,
  type PartEntry,
  type UTxO,
  deserializeDatum,
} from "@meshsdk/core";
import {
  assertValidBundle,
  claimParts,
  registerWithdrawalScript,
  sortVestingBundle,
  vestingDatumToData,
  type VestedAsset,
  type VestingDatum,
} from "@contracts-library/meshjs";

import {
  buyRedeemer,
  cancelRedeemer,
  deedName,
  deedUnit,
  issueRedeemer,
  listingData,
  lockAddress,
  outRefData,
  retireRedeemer,
  type Json,
  type Listing,
  type Terms,
  type UsanceScripts,
} from "./usance.js";

// Transaction parts for every Usance action. Each function returns Mesh v2 parts;
// build them with a TxBuilder and a payer. None of them reads the chain: the
// caller passes the UTxOs, so a browser, a test and the CLI share one code path.

/** Floor for the ADA in a lock, enough for the datum and a few assets. */
export const LOCK_MIN_LOVELACE = 2_000_000n;
/** The ADA floor of a lock that holds tokens. */
export const TOKEN_LOCK_MIN_LOVELACE = 3_000_000n;

const ADA_ENTRY = (total: bigint): VestedAsset => ({ policyId: "", assetName: "", total });

/**
 * Smallest ADA an output carrying a tag datum can hold (a 36-byte inline datum at a
 * key address). The market only requires "at least" the fee, so a payment below this
 * is rounded up to it: the buyer pays the difference, never the seller.
 */
export const MIN_TAGGED_LOVELACE = 1_250_000n;

/** Lovelace fee of a price, floored. Mirrors `usance/sale.fee_of`. */
export const feeOf = (price: bigint, feeBps: number): bigint =>
  (price * BigInt(feeBps)) / 10_000n;

const refOf = (u: UTxO) => ({ txHash: u.input.txHash, outputIndex: u.input.outputIndex });

// ---------------------------------------------------------------- issue

export type IssueParams = {
  scripts: UsanceScripts;
  /** The wallet UTxO consumed as the one-shot seed; it names the deed. */
  seed: UTxO;
  /** The Settings UTxO, read as a reference input. */
  settingsUtxo: UTxO;
  /** Key hash that may recover the remainder after `recoveryTime`. */
  lockerKeyHash: string;
  /** What vests. Include an ADA entry (policyId "") if lovelace should vest. */
  vesting: VestedAsset[];
  startTime: number;
  endTime: number;
  recoveryTime: number;
  /** POSIX ms: the issue transaction expires here (the rules use it as "now"). */
  validUntil: number;
  /** Lovelace floor of the lock output. Pass the lock's ADA total here (F3). */
  minLovelace?: bigint;
};

export type IssuePlan = {
  parts: PartEntry[];
  name: string;
  unit: string;
  lock: string;
  datum: VestingDatum;
};

/** The deed's vesting datum: the beneficiary is the deed script itself. */
export function deedDatum(p: IssueParams): VestingDatum {
  return {
    beneficiary: { kind: "script", hash: p.scripts.deedHash },
    locker: { kind: "key", hash: p.lockerKeyHash },
    vesting: sortVestingBundle(p.vesting),
    startTime: p.startTime,
    endTime: p.endTime,
    recoveryTime: p.recoveryTime,
  };
}

/** The lock's value: every vesting total, ADA floored to the minimum. */
export function lockValue(datum: VestingDatum, minLovelace: bigint): Asset[] {
  const out: Asset[] = [];
  let ada = minLovelace;
  for (const a of datum.vesting) {
    if (a.policyId === "") {
      if (a.total > ada) ada = a.total;
    } else {
      out.push({ unit: a.policyId + a.assetName, quantity: a.total.toString() });
    }
  }
  return [{ unit: "lovelace", quantity: ada.toString() }, ...out];
}

/**
 * Mint a deed together with its bound lock (rules I1 to I9). The lock sits at the
 * vesting script with the deed name in its stake slot; the deed token goes to the
 * payer's change.
 */
export function issueParts(p: IssueParams): IssuePlan {
  const seed = refOf(p.seed);
  const name = deedName(seed);
  const datum = deedDatum(p);
  assertValidBundle(datum.vesting);
  const lock = lockAddress(p.scripts.vestingHash, name, p.scripts.networkId);
  const parts: PartEntry[] = [
    spend.pubKey({ utxo: p.seed, label: "seed" }),
    mint.plutus({
      script: p.scripts.deedScript,
      redeemer: { data: (tx) => issueRedeemer(seed, tx.output("lock")) },
      assets: { [name]: 1n },
    }),
    output({
      address: lock,
      value: lockValue(datum, p.minLovelace ?? LOCK_MIN_LOVELACE),
      datum: { type: "inline", data: vestingDatumToData(datum) },
      label: "lock",
    }),
    referenceInput({ utxo: p.settingsUtxo, label: "settings" }),
    validity({ until: p.validUntil }),
  ];
  return { parts, name, unit: deedUnit(p.scripts.deedHash, name), lock, datum };
}

/** Burn a deed (Retire). The caller holds it in a wallet UTxO. */
export function retireParts(scripts: UsanceScripts, name: string): PartEntry[] {
  return [
    mint.plutus({
      script: scripts.deedScript,
      redeemer: { data: retireRedeemer() },
      assets: { [name]: -1n },
    }),
  ];
}

/** One-time registration of the deed script's stake credential (runs `publish`). */
export function registerDeedParts(scripts: UsanceScripts): PartEntry[] {
  return [registerWithdrawalScript(scripts.deedScript)];
}

// ---------------------------------------------------------------- market

export type ListParams = {
  scripts: UsanceScripts;
  /** The wallet UTxO that holds the deed; it is spent so the deed moves. */
  deedUtxo: UTxO;
  listing: Listing;
};

/** List a deed: send it to the market with the listing datum. */
export function listParts(p: ListParams): PartEntry[] {
  return [
    spend.pubKey({ utxo: p.deedUtxo, label: "deed" }),
    output({
      address: p.scripts.marketAddress,
      value: { [deedUnit(p.scripts.deedHash, p.listing.deed)]: 1n },
      datum: { type: "inline", data: listingData(p.listing) },
      label: "listing",
    }),
  ];
}

export type BuyParams = {
  scripts: UsanceScripts;
  listingUtxo: UTxO;
  listing: Listing;
  settingsUtxo: UTxO;
  terms: Terms;
};

/**
 * Buy a listed deed. Payments carry the listing's out ref as an inline datum
 * (M4, M5), so one payment cannot count for two listings in a batch.
 */
export function buyParts(p: BuyParams): PartEntry[] {
  const { listing, terms } = p;
  const tag = outRefData(p.listingUtxo.input.txHash, p.listingUtxo.input.outputIndex);
  const fee = feeOf(listing.price, terms.feeBps);
  const pay = (address: string, lovelace: bigint, label: string) =>
    output({
      address,
      value: { lovelace: lovelace > MIN_TAGGED_LOVELACE ? lovelace : MIN_TAGGED_LOVELACE },
      datum: { type: "inline", data: tag },
      label,
    });

  const payments: PartEntry[] = [];
  if (fee === 0n) {
    payments.push(pay(listing.payTo, listing.price, "seller"));
  } else if (terms.feeAddress === listing.payTo) {
    payments.push(pay(listing.payTo, listing.price, "seller"));
  } else {
    payments.push(pay(listing.payTo, listing.price - fee, "seller"));
    payments.push(pay(terms.feeAddress, fee, "fee"));
  }
  return [
    spend.plutus({
      utxo: p.listingUtxo,
      script: p.scripts.marketScript,
      redeemer: { data: buyRedeemer() },
      label: "listing",
    }),
    referenceInput({ utxo: p.settingsUtxo, label: "settings" }),
    ...payments,
  ];
}

export type CancelParams = {
  scripts: UsanceScripts;
  listingUtxo: UTxO;
  listing: Listing;
};

/** Take a listed deed back. Works while the protocol is paused. */
export function cancelParts(p: CancelParams): PartEntry[] {
  return [
    spend.plutus({
      utxo: p.listingUtxo,
      script: p.scripts.marketScript,
      redeemer: { data: cancelRedeemer() },
      label: "listing",
    }),
    guard.pubKey({ keyHash: p.listing.sellerKeyHash }),
  ];
}

// ---------------------------------------------------------------- claim

export type ClaimDeedParams = {
  scripts: UsanceScripts;
  /** The lock UTxO (at the vesting script, deed name in the stake slot). */
  lockUtxo: UTxO;
  datum: VestingDatum;
  /** The wallet UTxO that holds the deed (A1 needs it among the inputs). */
  deedUtxo: UTxO;
  /** POSIX ms the claim is valid from: the "now" the vested amount uses. */
  validFrom: number;
  minLovelace?: bigint;
};

/**
 * Claim the vested part of a lock as the deed's holder: the library's claim, with
 * the deed script as the approving withdraw-zero, plus the deed spent from the wallet.
 */
export function claimDeedParts(p: ClaimDeedParams): PartEntry[] {
  return [
    spend.pubKey({ utxo: p.deedUtxo, label: "deed" }),
    ...claimParts({
      vestingUtxo: p.lockUtxo,
      datum: p.datum,
      validFrom: p.validFrom,
      minUtxoLovelace: p.minLovelace ?? LOCK_MIN_LOVELACE,
      authorizer: { scriptCbor: p.scripts.deedCode, redeemer: undefined },
    }).flat(),
  ];
}

// ---------------------------------------------------------------- decode

/** Decode a lock UTxO's inline `VestingDatum`. */
export function decodeVestingDatum(datumCbor: string): VestingDatum {
  const j = deserializeDatum<Json & { list?: Json[] }>(datumCbor);
  const f = j.fields ?? [];
  const cred = (c: Json | undefined) => {
    const hash = c?.fields?.[0]?.bytes;
    if (hash === undefined) throw new Error("bad credential");
    return { kind: Number(c?.constructor) === 1 ? ("script" as const) : ("key" as const), hash };
  };
  const list = (f[2] as unknown as { list?: Json[] })?.list ?? [];
  const num = (x: Json | undefined) => {
    if (x?.int === undefined) throw new Error("bad int");
    return Number(x.int);
  };
  return {
    beneficiary: cred(f[0]),
    locker: cred(f[1]),
    vesting: list.map((e) => ({
      policyId: e.fields?.[0]?.bytes ?? "",
      assetName: e.fields?.[1]?.bytes ?? "",
      total: BigInt(e.fields?.[2]?.int ?? 0),
    })),
    startTime: num(f[3]),
    endTime: num(f[4]),
    recoveryTime: num(f[5]),
  };
}

export { ADA_ENTRY };
