import type { Action, IEvaluator, UTxO } from "@meshsdk/core";
import { OfflineEvaluatorScalus, Serialization } from "@meshsdk/core-cst";

// Tools for the "attempt" suite: build a transaction the scripts must refuse, show
// the script's own refusal, and (on a live network) put it on chain with the
// is_valid flag cleared so the ledger records the failure and charges only the
// collateral. Nothing here weakens a validator; it only lets a refused transaction
// be built and shown.

/** Execution budget put on every redeemer of a refused transaction. */
export const REFUSED_BUDGET = { mem: 4_000_000, steps: 2_000_000_000 };

const TAGS: Record<number, Action["tag"]> = {
  0: "SPEND",
  1: "MINT",
  2: "CERT",
  3: "REWARD",
  4: "VOTE",
  5: "PROPOSE",
};

/** The redeemer slots of a transaction: the tag and index of each. */
export function redeemerSlots(txCbor: string): { tag: Action["tag"]; index: number }[] {
  const redeemers = Serialization.Transaction.fromCbor(txCbor as never).witnessSet().redeemers();
  return (redeemers?.values() ?? []).map((r) => ({
    tag: TAGS[Number(r.tag())] ?? "SPEND",
    index: Number(r.index()),
  }));
}

export type Verdict = { refused: boolean; reason: string };

/**
 * An evaluator that runs the real one, and when a script fails, records the
 * failure and returns a fixed budget so the build can finish. `last` holds the
 * verdict of the latest evaluation.
 */
export class RefusalEvaluator implements IEvaluator {
  readonly acceptsKnownUtxos = true;
  last: Verdict = { refused: false, reason: "" };
  private inner: OfflineEvaluatorScalus;

  constructor(provider: ConstructorParameters<typeof OfflineEvaluatorScalus>[0]) {
    this.inner = new OfflineEvaluatorScalus(provider);
  }

  configure(cfg: unknown): void {
    (this.inner as unknown as { configure?: (c: unknown) => void }).configure?.(cfg);
  }

  async evaluateTx(tx: string, utxos?: UTxO[], txs?: string[]): Promise<Omit<Action, "data">[]> {
    try {
      const out = await this.inner.evaluateTx(tx, utxos, txs);
      this.last = { refused: false, reason: "" };
      return out;
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      this.last = { refused: true, reason: text.slice(0, 2000) };
      return redeemerSlots(tx).map((s) => ({ ...s, budget: REFUSED_BUDGET }));
    }
  }
}

/**
 * Clear the is_valid flag of a signed transaction (the body, and so every signature
 * and the tx id, is unchanged). Only a transaction with no auxiliary data is handled:
 * it ends `f5 f6`, true then null.
 */
export function markInvalid(signedTxCbor: string): string {
  if (!signedTxCbor.endsWith("f5f6")) {
    throw new Error("cannot clear is_valid: the transaction carries auxiliary data");
  }
  const out = `${signedTxCbor.slice(0, -4)}f4f6`;
  if (Serialization.Transaction.fromCbor(out as never).isValid() !== false) {
    throw new Error("is_valid was not cleared");
  }
  return out;
}
