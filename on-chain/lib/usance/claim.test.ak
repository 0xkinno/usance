use aiken/interval
use cardano/address.{Script, VerificationKey}
use cardano/assets.{from_lovelace, merge}
use cardano/transaction.{Input, Transaction, placeholder}
use contracts_library/vesting/types as vt
use usance/binding
use usance/claim
use usance/mock.{
  attacker_key, datum, deed_hash, deed_value, holder_key, lock_input, lock_value,
  name, ref, vesting_hash, wallet_input,
}
use usance/naive

fn name_b() -> ByteArray {
  binding.deed_name(ref(5, 5))
}

fn lock_a() -> Input {
  lock_input(ref(2, 0), name(), datum(), lock_value())
}

fn lock_b() -> Input {
  lock_input(ref(2, 1), name_b(), datum(), lock_value())
}

fn deed_a() -> Input {
  wallet_input(ref(3, 0), holder_key, merge(from_lovelace(3_000_000), deed_value(name())))
}

fn deed_b() -> Input {
  wallet_input(ref(3, 1), holder_key, merge(from_lovelace(3_000_000), deed_value(name_b())))
}

fn tx_of(inputs: List<Input>) -> Transaction {
  Transaction {
    ..placeholder,
    inputs,
    withdrawals: [Pair(Script(deed_hash), 0)],
    validity_range: interval.after(1_500_000),
  }
}

fn ours(tx: Transaction) -> Bool {
  claim.all_locks_have_their_deed(deed_hash, vesting_hash, tx)
}

// ---------------------------------------------------------------- A1 happy

test claim_one_lock_with_its_deed_ok() {
  ours(tx_of([lock_a(), deed_a()]))
}

test claim_two_locks_with_two_deeds_ok() {
  ours(tx_of([lock_a(), lock_b(), deed_a(), deed_b()]))
}

test transaction_without_any_lock_ok() {
  ours(tx_of([deed_a()]))
}

test lock_for_other_beneficiary_is_ignored() {
  let d = vt.VestingDatum { ..datum(), beneficiary: VerificationKey(holder_key) }
  ours(tx_of([lock_input(ref(2, 2), name(), d, lock_value())]))
}

// ---------------------------------------------------------------- A1 refusals

// Attack 1: claim a lock with no deed.
test refuse_claim_with_no_deed() fail {
  expect True = ours(tx_of([lock_a()]))
  True
}

// Attack 2: claim lock B while holding deed A.
test refuse_claim_lock_b_with_deed_a() fail {
  expect True = ours(tx_of([lock_b(), deed_a()]))
  True
}

// Attack 3: drain two locks with one deed.
test refuse_two_locks_one_deed() fail {
  expect True = ours(tx_of([lock_a(), lock_b(), deed_a()]))
  True
}

test refuse_lock_with_no_binding() fail {
  let bare =
    Input {
      output_reference: ref(2, 3),
      output: transaction.Output {
        ..lock_a().output,
        address: address.from_script(vesting_hash),
      },
    }
  ours(tx_of([bare, deed_a()]))
}

test refuse_deed_held_by_the_lock_itself() fail {
  // the deed sitting inside a lock does not count as "held"
  let holding =
    Input {
      output_reference: ref(2, 4),
      output: transaction.Output {
        ..lock_a().output,
        value: merge(lock_value(), deed_value(name())),
      },
    }
  expect True = ours(tx_of([holding]))
  True
}

test refuse_deed_quantity_two_is_not_one() fail {
  let two =
    wallet_input(
      ref(3, 2),
      holder_key,
      merge(from_lovelace(3_000_000), assets.from_asset(deed_hash, name(), 2)),
    )
  expect True = ours(tx_of([lock_a(), two]))
  True
}

// ---------------------------------------------------------------- F1

// The naive handler is satisfied by any deed: one deed releases two locks.
test naive_handler_lets_one_deed_drain_two_locks() {
  naive.naive_deed_auth(deed_hash, tx_of([lock_a(), lock_b(), deed_a()]))
}

// The same transaction against ours: refused.
test bound_handler_refuses_the_same_drain() fail {
  expect True = ours(tx_of([lock_a(), lock_b(), deed_a()]))
  True
}

// ---------------------------------------------------------------- an unrelated attacker deed

test refuse_attacker_key_holding_nothing() fail {
  let junk = wallet_input(ref(3, 9), attacker_key, from_lovelace(5_000_000))
  expect True = ours(tx_of([lock_a(), junk]))
  True
}
