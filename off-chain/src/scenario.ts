import type { BuiltTx } from "@meshsdk/core";

import { ATTACKS, type Attack, type AttackContext } from "./attacks.js";
import { RefusalEvaluator, type Verdict } from "./attempt.js";
import type { Usance } from "./client.js";
import { chainTime } from "./settings.js";

/**
 * Read what the attacks need from the chain: a deed the attacker really holds, the
 * lock of a deed the attacker does not hold, two listings by someone else, and the
 * live terms. `otherDeed` names the victim's deed.
 */
export async function gatherContext(attacker: Usance, otherDeed: string): Promise<AttackContext> {
  const mine = await attacker.myDeeds();
  let own: AttackContext["own"] | undefined;
  for (const d of mine) {
    const lock = await attacker.lockOf(d.name);
    if (lock) {
      own = { name: d.name, utxo: d.utxo, lock };
      break;
    }
  }
  if (!own) throw new Error("The attacker wallet holds no deed with a lock");
  const otherLock = await attacker.lockOf(otherDeed);
  if (!otherLock) throw new Error(`Deed ${otherDeed} has no lock`);
  const listings = (await attacker.listings()).filter((l) => l.listing.deed !== own!.name);
  if (listings.length < 2) throw new Error("Need two listings by someone else");
  const settingsUtxo = await attacker.settingsUtxo();
  const seed = await attacker.plainUtxo();
  if (!seed) throw new Error("The attacker wallet has no plain-ADA UTxO for the issue attacks");
  const now = await chainTime(attacker.provider);
  const address = await attacker.wallet.getChangeAddress();
  return {
    scripts: attacker.scripts,
    attacker: address,
    own,
    other: { name: otherDeed, lock: otherLock },
    listings: [listings[0]!, listings[1]!],
    terms: await attacker.terms(),
    settingsUtxo,
    seed,
    now,
    validFrom: now,
  };
}

export type AttemptResult = {
  attack: Attack;
  /** The scripts refused the transaction when evaluated locally. */
  refused: boolean;
  /** The first lines of the script's own refusal. */
  reason: string;
  /** The transaction, unsigned, with fixed budgets when the scripts refused it. */
  built?: BuiltTx;
  /** The builder rejected it before scripts ran (a build-time error). */
  buildError?: string;
};

/**
 * Build one attack with the refusal-recording evaluator and report what the scripts
 * said. `attacker` must have been constructed with `evaluator` set to `evaluator`.
 */
export async function tryAttack(
  attacker: Usance,
  evaluator: RefusalEvaluator,
  attack: Attack,
  ctx: AttackContext,
): Promise<AttemptResult> {
  try {
    const built = await attacker.buildParts(attack.build(ctx));
    const verdict: Verdict = evaluator.last;
    return { attack, refused: verdict.refused, reason: verdict.reason, built };
  } catch (error) {
    // A build error before any script ran is not a script refusal: report it as such.
    return {
      attack,
      refused: false,
      reason: "",
      buildError: error instanceof Error ? error.message : String(error),
    };
  }
}

export { ATTACKS };
