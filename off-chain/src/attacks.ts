import {
  mConStr0,
  mint,
  output,
  referenceInput,
  spend,
  validity,
  withdrawal,
  type PartEntry,
  type UTxO,
} from "@meshsdk/core";
import {
  claimParts,
  deregisterWithdrawalScript,
  vestingDatumToData,
  vestingScriptAddress,
} from "@contracts-library/meshjs";

import type { DeedLock, ListedDeed } from "./client.js";
import {
  deedDatum,
  feeOf,
  lockValue,
  LOCK_MIN_LOVELACE,
  MIN_TAGGED_LOVELACE,
  type IssueParams,
} from "./deeds.js";
import {
  buyRedeemer,
  deedName,
  issueRedeemer,
  lockAddress,
  outRefData,
  type Terms,
  type UsanceScripts,
} from "./usance.js";

// The attack catalog. Each entry builds the parts of a transaction an attacker would
// send. The scripts must refuse every one; the honest twin of each (the same action
// done by the rules) is exercised by the end-to-end flow. Numbers match spec/usance.md.

export type AttackContext = {
  scripts: UsanceScripts;
  /** The attacker's own address (a key the attacker controls). */
  attacker: string;
  /** A deed the attacker really holds, with its wallet UTxO and lock. */
  own: { name: string; utxo: UTxO; lock: DeedLock };
  /** Another holder's deed: its lock exists, the attacker does not hold the deed. */
  other: { name: string; lock: DeedLock };
  /** Two listings by someone else. */
  listings: [ListedDeed, ListedDeed];
  terms: Terms;
  settingsUtxo: UTxO;
  /** Seed for issue attacks: a wallet UTxO of the attacker. */
  seed: UTxO;
  now: number;
  validFrom: number;
};

export type Attack = {
  id: string;
  /** Spec rule that must stop it. */
  rule: string;
  /** What the attacker tries, in one line. */
  goal: string;
  build: (c: AttackContext) => PartEntry[];
};

const AUTH = (c: AttackContext) => ({ scriptCbor: c.scripts.deedCode });

const claim = (c: AttackContext, lock: DeedLock): PartEntry[] =>
  claimParts({
    vestingUtxo: lock.utxo,
    datum: lock.datum,
    validFrom: c.validFrom,
    minUtxoLovelace: LOCK_MIN_LOVELACE,
    authorizer: AUTH(c),
  }).flat() as PartEntry[];

/** A claim's spend and continuing output only: the withdrawal and validity are shared. */
const claimBare = (c: AttackContext, lock: DeedLock): PartEntry[] =>
  claim(c, lock).filter(Boolean).slice(0, -2);

const tag = (l: ListedDeed) => outRefData(l.utxo.input.txHash, l.utxo.input.outputIndex);

function market(c: AttackContext, l: ListedDeed): PartEntry {
  return spend.plutus({
    utxo: l.utxo,
    script: c.scripts.marketScript,
    redeemer: { data: buyRedeemer() },
    label: `listing-${l.utxo.input.txHash.slice(0, 6)}`,
  });
}

const pay = (address: string, lovelace: bigint, datum?: ReturnType<typeof tag>): PartEntry =>
  output({
    address,
    value: { lovelace: lovelace > MIN_TAGGED_LOVELACE ? lovelace : MIN_TAGGED_LOVELACE },
    ...(datum && { datum: { type: "inline" as const, data: datum } }),
  });

/** Parts of an issue the attacker tampers with. */
function badIssue(
  c: AttackContext,
  tamper: {
    recoveryDelta?: number;
    keyBeneficiary?: boolean;
    unboundLock?: boolean;
    shortBy?: bigint;
  },
): PartEntry[] {
  const seed = { txHash: c.seed.input.txHash, outputIndex: c.seed.input.outputIndex };
  const name = deedName(seed);
  const total = 10_000_000n;
  const params: IssueParams = {
    scripts: c.scripts,
    seed: c.seed,
    settingsUtxo: c.settingsUtxo,
    lockerKeyHash: c.scripts.settings.policyId.slice(0, 56), // any hash: the attacker keeps recovery
    vesting: [{ policyId: "", assetName: "", total }],
    startTime: c.now - 60_000,
    endTime: c.now + 600_000,
    recoveryTime: c.now + 600_000 + c.terms.minRecoveryGraceMs + 3_600_000 + (tamper.recoveryDelta ?? 0),
    validUntil: c.now + 120_000,
  };
  const datum = deedDatum(params);
  if (tamper.keyBeneficiary) {
    datum.beneficiary = { kind: "key", hash: params.lockerKeyHash };
  }
  const value = lockValue(datum, LOCK_MIN_LOVELACE);
  if (tamper.shortBy) {
    // The lock holds less of the vesting total than the datum promises.
    value[0] = { unit: "lovelace", quantity: (total - tamper.shortBy).toString() };
  }
  return [
    spend.pubKey({ utxo: c.seed, label: "seed" }),
    mint.plutus({
      script: c.scripts.deedScript,
      redeemer: { data: (tx) => issueRedeemer(seed, tx.output("lock")) },
      assets: { [name]: 1n },
    }),
    output({
      address: tamper.unboundLock
        ? vestingScriptAddress(c.scripts.networkId)
        : lockAddress(c.scripts.vestingHash, name, c.scripts.networkId),
      value,
      datum: { type: "inline", data: vestingDatumToData(datum) },
      label: "lock",
    }),
    referenceInput({ utxo: c.settingsUtxo, label: "settings" }),
    validity({ until: c.now + 120_000 }),
  ];
}

export const ATTACKS: Attack[] = [
  {
    id: "claim-without-deed",
    rule: "A1",
    goal: "Claim another holder's lock without holding its deed",
    build: (c) => claim(c, c.other.lock),
  },
  {
    id: "claim-b-with-deed-a",
    rule: "A1",
    goal: "Hold deed A and claim lock B",
    build: (c) => [spend.pubKey({ utxo: c.own.utxo, label: "deed" }), ...claim(c, c.other.lock)],
  },
  {
    id: "drain-two-locks-one-deed",
    rule: "A1",
    goal: "Claim your own lock and another lock under one deed",
    build: (c) => [
      spend.pubKey({ utxo: c.own.utxo, label: "deed" }),
      ...claim(c, c.own.lock),
      ...claimBare(c, c.other.lock),
    ],
  },
  {
    id: "buy-underpay-seller",
    rule: "M4",
    goal: "Buy a deed and pay the seller one lovelace short",
    build: (c) => {
      const l = c.listings[0];
      // The fee output is rounded up to the ledger floor (finding F8), and when the seller is also
      // the fee address the market counts both payments together, so the short payment is taken
      // from the floor-sized fee, not from the raw fee.
      const fee = feeOf(l.listing.price, c.terms.feeBps);
      const paidFee = fee > MIN_TAGGED_LOVELACE ? fee : MIN_TAGGED_LOVELACE;
      return [
        market(c, l),
        referenceInput({ utxo: c.settingsUtxo, label: "settings" }),
        output({
          address: l.listing.payTo,
          value: { lovelace: l.listing.price - paidFee - 1n },
          datum: { type: "inline", data: tag(l) },
        }),
        pay(c.terms.feeAddress, fee, tag(l)),
      ];
    },
  },
  {
    id: "buy-fee-to-attacker",
    rule: "M5",
    goal: "Buy a deed and send the fee to yourself",
    build: (c) => {
      const l = c.listings[0];
      const fee = feeOf(l.listing.price, c.terms.feeBps);
      return [
        market(c, l),
        referenceInput({ utxo: c.settingsUtxo, label: "settings" }),
        pay(l.listing.payTo, l.listing.price - fee, tag(l)),
        pay(c.attacker, fee, tag(l)),
      ];
    },
  },
  {
    id: "buy-untagged-payment",
    rule: "M4",
    goal: "Buy a deed with payments that carry no tag",
    build: (c) => {
      const l = c.listings[0];
      const fee = feeOf(l.listing.price, c.terms.feeBps);
      return [
        market(c, l),
        referenceInput({ utxo: c.settingsUtxo, label: "settings" }),
        pay(l.listing.payTo, l.listing.price - fee),
        pay(c.terms.feeAddress, fee),
      ];
    },
  },
  {
    id: "buy-two-with-one-payment",
    rule: "M4 (tagged outputs)",
    goal: "Buy two deeds and pay once, tagged for the first",
    build: (c) => {
      const [a, b] = c.listings;
      const fee = feeOf(a.listing.price, c.terms.feeBps);
      return [
        market(c, a),
        market(c, b),
        referenceInput({ utxo: c.settingsUtxo, label: "settings" }),
        pay(a.listing.payTo, a.listing.price - fee, tag(a)),
        pay(c.terms.feeAddress, fee, tag(a)),
      ];
    },
  },
  {
    id: "buy-with-deed-claim",
    rule: "M7",
    goal: "Buy a deed and withdraw from the deed script in the same transaction",
    build: (c) => {
      const l = c.listings[0];
      const fee = feeOf(l.listing.price, c.terms.feeBps);
      return [
        market(c, l),
        referenceInput({ utxo: c.settingsUtxo, label: "settings" }),
        pay(l.listing.payTo, l.listing.price - fee, tag(l)),
        pay(c.terms.feeAddress, fee, tag(l)),
        withdrawal.plutus({
          script: c.scripts.deedScript,
          redeemer: { data: mConStr0([]) },
          amount: 0n,
        }),
      ];
    },
  },
  {
    id: "issue-short-lock",
    rule: "I7",
    goal: "Issue a deed whose lock holds less than its schedule promises",
    build: (c) => badIssue(c, { shortBy: 1n }),
  },
  {
    id: "issue-unbound-lock",
    rule: "I3",
    goal: "Issue a deed but put the lock at an address with no deed name",
    build: (c) => badIssue(c, { unboundLock: true }),
  },
  {
    id: "issue-key-beneficiary",
    rule: "I4",
    goal: "Issue a deed whose lock pays a key, not the deed",
    build: (c) => badIssue(c, { keyBeneficiary: true }),
  },
  {
    id: "issue-recovery-inside-grace",
    rule: "I5",
    goal: "Issue a deed the locker can recover from before the grace has passed",
    build: (c) =>
      badIssue(c, { recoveryDelta: -(3_600_000 + 1) }), // one ms under the floor
  },
  {
    id: "deregister-shared-credential",
    rule: "publish handler",
    goal: "Deregister the deed script so no lock can ever be claimed",
    build: (c) => [deregisterWithdrawalScript(c.scripts.deedScript)],
  },
];

export const attackById = (id: string): Attack => {
  const a = ATTACKS.find((x) => x.id === id);
  if (!a) throw new Error(`Unknown attack "${id}". Known: ${ATTACKS.map((x) => x.id).join(", ")}`);
  return a;
};
