//// Composition: the library `linear_vesting` claim logic and our `deed` withdraw
//// logic judge the same transaction. This proves the two work together, rather
//// than assuming it. The library function is called unchanged.

use aiken/interval
use cardano/address.{Script}
use cardano/assets.{from_lovelace, merge}
use cardano/transaction.{Output, Transaction}
use contracts_library/vesting/linear
use usance/claim
use usance/mock.{
  claim_tx, datum, deed_hash, lock_output, name, vesting_hash, wage,
}

fn library_accepts(tx: Transaction) -> Bool {
  expect [lock, ..] = tx.inputs
  linear.validate_claim(datum(), lock.output, tx)
}

fn deed_accepts(tx: Transaction) -> Bool {
  claim.all_locks_have_their_deed(deed_hash, vesting_hash, tx)
}

fn both(tx: Transaction) -> Bool {
  library_accepts(tx) && deed_accepts(tx)
}

fn continuation(tokens: Int) -> Output {
  lock_output(name(), datum(), merge(from_lovelace(2_000_000), wage(tokens)))
}

test partial_claim_by_deed_holder_ok() {
  // halfway: 500 vested, 500 must stay
  both(claim_tx(1_500_000, [continuation(500)]))
}

test full_claim_after_end_ok() {
  both(claim_tx(2_000_000, []))
}

test claim_before_start_must_keep_everything_ok() {
  both(claim_tx(1_000_000, [continuation(1000)]))
}

test refuse_over_release_through_the_deed_path() fail {
  // 501 tokens would leave: the library refuses even though the deed is present
  expect True = both(claim_tx(1_500_000, [continuation(499)]))
  True
}

test refuse_claim_without_deed_even_if_library_accepts() fail {
  let tx = claim_tx(1_500_000, [continuation(500)])
  expect [lock, _deed, ..rest] = tx.inputs
  let bare = Transaction { ..tx, inputs: [lock, ..rest] }
  expect True = library_accepts(bare)
  expect True = deed_accepts(bare)
  True
}

test refuse_claim_without_the_withdrawal() fail {
  let tx = claim_tx(1_500_000, [continuation(500)])
  expect True = library_accepts(Transaction { ..tx, withdrawals: [] })
  True
}

test refuse_claim_that_moves_the_stake_slot() fail {
  // the library keeps the full address, so the binding cannot be rewritten
  let moved =
    Output {
      ..continuation(500),
      address: address.from_script(vesting_hash),
    }
  expect True = library_accepts(claim_tx(1_500_000, [moved]))
  True
}

test refuse_claim_with_unbounded_lower_bound() fail {
  let tx = claim_tx(1_500_000, [continuation(500)])
  expect True = library_accepts(Transaction { ..tx, validity_range: interval.before(1_500_000) })
  True
}

test withdrawal_credential_is_the_deed_hash() {
  let tx = claim_tx(1_500_000, [continuation(500)])
  tx.withdrawals == [Pair(Script(deed_hash), 0)]
}
