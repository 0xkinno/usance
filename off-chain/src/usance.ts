import {
  applyParamsToScript,
  deserializeAddress,
  deserializeDatum,
  mConStr0,
  mConStr1,
  resolveScriptHash,
  serializeData,
  serializePlutusScript,
  serializeRewardAddress,
  type Data,
  type PlutusScript,
  type UTxO,
} from "@meshsdk/core";
import { Address, blake2b, scriptHashToBech32 } from "@meshsdk/core-cst";
import {
  addressToData,
  vestingScript,
  type SettingsParams,
} from "@contracts-library/meshjs";

import { LANGUAGE_VERSION, type UsanceCode } from "./blueprint.js";

// The Usance protocol as plain functions: derive every script hash and address
// from a Settings reference, name a deed, and encode the datums. Nothing here
// touches the network, so a browser can call it to preview an address.

/** The Settings NFT the deed and market read as a reference input. */
export type SettingsRef = {
  policyId: string;
  tokenName: string;
  address: string;
};

/** Every parameterised script and derived identifier of one Usance deployment. */
export type UsanceScripts = {
  deedCode: string;
  deedHash: string;
  deedScript: PlutusScript;
  marketCode: string;
  marketHash: string;
  marketScript: PlutusScript;
  marketAddress: string;
  vestingHash: string;
  vestingScript: PlutusScript;
  /** Reward address of the deed script: the withdraw-zero that authorizes claims. */
  deedRewardAddress: string;
  settings: SettingsRef;
  networkId: number;
};

export function usanceScripts(
  code: UsanceCode,
  settings: SettingsRef,
  networkId: number,
): UsanceScripts {
  const vesting = vestingScript();
  const vestingHash = resolveScriptHash(vesting.code, vesting.version);
  const deedCode = applyParamsToScript(code.deed, [
    vestingHash,
    settings.policyId,
    settings.tokenName,
  ]);
  const deedHash = resolveScriptHash(deedCode, LANGUAGE_VERSION);
  const marketCode = applyParamsToScript(code.market, [
    deedHash,
    settings.policyId,
    settings.tokenName,
  ]);
  const marketHash = resolveScriptHash(marketCode, LANGUAGE_VERSION);
  const deedScript: PlutusScript = { code: deedCode, version: LANGUAGE_VERSION };
  const marketScript: PlutusScript = { code: marketCode, version: LANGUAGE_VERSION };
  return {
    deedCode,
    deedHash,
    deedScript,
    marketCode,
    marketHash,
    marketScript,
    marketAddress: serializePlutusScript(marketScript, undefined, networkId).address,
    vestingHash,
    vestingScript: vesting,
    deedRewardAddress: serializeRewardAddress(deedHash, true, networkId as 0 | 1),
    settings,
    networkId,
  };
}

// ---------------------------------------------------------------- binding

/** `OutputReference` as Plutus data. */
export function outRefData(txHash: string, index: number): Data {
  return mConStr0([txHash, index]);
}

/** A deed's name: `blake2b_224(cbor(seed))`. Mirrors `usance/binding.deed_name`. */
export function deedName(seed: { txHash: string; outputIndex: number }): string {
  const cbor = serializeData(outRefData(seed.txHash, seed.outputIndex));
  return blake2b.hash(cbor, 28);
}

/** The lock address of a deed: library vesting script, stake slot = deed name. */
export function lockAddress(
  vestingHash: string,
  name: string,
  networkId: number,
): string {
  return scriptHashToBech32(vestingHash, name, networkId, true);
}

/** The asset unit of a deed. */
export function deedUnit(deedHash: string, name: string): string {
  return deedHash + name;
}

// ---------------------------------------------------------------- terms

/** The Usance terms held in Settings. Mirrors `usance/types.UsanceTerms`. */
export type Terms = {
  feeBps: number;
  /** Bech32 address that receives the fee. */
  feeAddress: string;
  paused: boolean;
  minRecoveryGraceMs: number;
  maxAssets: number;
};

const bool = (b: boolean): Data => (b ? mConStr1([]) : mConStr0([]));

/** `UsanceSettings { terms }` as Plutus data (the typed Settings validator needs one field). */
export function termsData(t: Terms): Data {
  return mConStr0([
    mConStr0([
      t.feeBps,
      addressToData(t.feeAddress),
      bool(t.paused),
      t.minRecoveryGraceMs,
      t.maxAssets,
    ]),
  ]);
}

export type Json = {
  constructor?: number | bigint;
  fields?: Json[];
  int?: number | bigint;
  bytes?: string;
};

const ctor = (j: Json | undefined): number | null => {
  const c = j?.constructor;
  return typeof c === "number" || typeof c === "bigint" ? Number(c) : null;
};

function decodeBool(j: Json | undefined): boolean {
  const c = ctor(j);
  if (c !== 0 && c !== 1) throw new Error("not a Bool");
  return c === 1;
}

function decodeInt(j: Json | undefined): number {
  if (j?.int === undefined) throw new Error("not an Int");
  return Number(j.int);
}

function decodeAddress(j: Json | undefined, networkId: number): string {
  const pay = j?.fields?.[0];
  const stake = j?.fields?.[1];
  const payHash = pay?.fields?.[0]?.bytes;
  if (payHash === undefined) throw new Error("not an Address");
  const payScript = ctor(pay) === 1;
  let stakeHash: string | undefined;
  let stakeScript = false;
  if (ctor(stake) === 0) {
    const inline = stake?.fields?.[0];
    const cred = inline?.fields?.[0];
    stakeHash = cred?.fields?.[0]?.bytes;
    stakeScript = ctor(cred) === 1;
  }
  return mkAddress(payHash, payScript, stakeHash, stakeScript, networkId);
}

function mkAddress(
  pay: string,
  payScript: boolean,
  stake: string | undefined,
  stakeScript: boolean,
  networkId: number,
): string {
  // Header nibble: bit 0 = payment is script, bit 1 = stake is script.
  const type = (stake === undefined ? 6 : 0) + (payScript ? 1 : 0) + (stake !== undefined && stakeScript ? 2 : 0);
  const header = ((type << 4) | networkId).toString(16).padStart(2, "0");
  const hex = header + pay + (stake ?? "");
  return Address.fromBytes(hex as never).toBech32();
}

/** Decode one `UsanceSettings` value (the `current` or `next` field of the Settings datum). */
export function termsFromJson(current: Json | undefined, networkId: number): Terms {
  const t = current?.fields?.[0]?.fields;
  if (ctor(current) !== 0 || !t || t.length !== 5) {
    throw new Error("Settings value is not a UsanceSettings record");
  }
  return {
    feeBps: decodeInt(t[0]),
    feeAddress: decodeAddress(t[1], networkId),
    paused: decodeBool(t[2]),
    minRecoveryGraceMs: decodeInt(t[3]),
    maxAssets: decodeInt(t[4]),
  };
}

/** Decode a Settings datum's `current` value into the terms. */
export function decodeTerms(datumCbor: string, networkId: number): Terms {
  return termsFromJson(deserializeDatum<Json>(datumCbor).fields?.[0], networkId);
}

// ---------------------------------------------------------------- listing

/** A listed deed. Mirrors `usance/types.Listing`. `price` is lovelace. */
export type Listing = {
  /** Key hash of the seller; may cancel. */
  sellerKeyHash: string;
  /** Where the seller is paid. */
  payTo: string;
  deed: string;
  price: bigint;
};

export function listingData(l: Listing): Data {
  return mConStr0([mConStr0([l.sellerKeyHash]), addressToData(l.payTo), l.deed, l.price]);
}

export function decodeListing(datumCbor: string, networkId: number): Listing {
  const j = deserializeDatum<Json>(datumCbor);
  const f = j.fields ?? [];
  const seller = f[0]?.fields?.[0]?.bytes;
  const deed = f[2]?.bytes;
  if (seller === undefined || deed === undefined || f[3]?.int === undefined) {
    throw new Error("datum is not a Listing");
  }
  return {
    sellerKeyHash: seller,
    payTo: decodeAddress(f[1], networkId),
    deed,
    price: BigInt(f[3].int),
  };
}

/** Market redeemers. */
export const buyRedeemer = (): Data => mConStr0([]);
export const cancelRedeemer = (): Data => mConStr1([]);

/** Deed mint redeemers. `Issue { seed, lock_ix }` and `Retire`. */
export const issueRedeemer = (seed: { txHash: string; outputIndex: number }, lockIx: number): Data =>
  mConStr0([outRefData(seed.txHash, seed.outputIndex), lockIx]);
export const retireRedeemer = (): Data => mConStr1([]);

/** The deed name in a lock UTxO's stake slot, or undefined if it has none. */
export function lockNameOf(utxo: UTxO): string | undefined {
  try {
    const n = deserializeAddress(utxo.output.address).stakeScriptCredentialHash;
    return n ? n : undefined;
  } catch {
    return undefined;
  }
}

export type { SettingsParams };
