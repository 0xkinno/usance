use aiken/interval
use aiken/primitive/bytearray
use cardano/address.{Script, VerificationKey}
use cardano/assets.{from_asset, merge}
use cardano/transaction.{Output, Transaction}
use contracts_library/vesting/types as vt
use usance/binding
use usance/issue
use usance/mock.{
  attacker_key, datum, deed_hash, deed_value, issue_tx, issuer_key, lock_output,
  lock_value, name, ref, terms, vesting_hash, wage, wage_name, wage_policy,
}
use usance/types.{UsanceTerms}

fn run(tx: Transaction) -> Bool {
  issue.validate_issue(mock.seed(), 0, deed_hash, vesting_hash, terms(), tx)
}

fn run_with(tx: Transaction, t: UsanceTerms) -> Bool {
  issue.validate_issue(mock.seed(), 0, deed_hash, vesting_hash, t, tx)
}

fn with_lock(tx: Transaction, lock: Output) -> Transaction {
  expect [_, deed_out] = tx.outputs
  Transaction { ..tx, outputs: [lock, deed_out] }
}

// ---------------------------------------------------------------- happy path

test issue_ok() {
  run(issue_tx())
}

test issue_name_is_28_bytes() {
  bytearray_len(name()) == 28
}

fn bytearray_len(b: ByteArray) -> Int {
  bytearray.length(b)
}

// ---------------------------------------------------------------- I1, I2

test refuse_issue_without_spending_seed() fail {
  let tx = issue_tx()
  let other = mock.wallet_input(ref(7, 0), issuer_key, merge(assets.from_lovelace(10_000_000), wage(1000)))
  run(Transaction { ..tx, inputs: [other] })
}

test refuse_mint_two_of_same_name() fail {
  let tx = issue_tx()
  run(Transaction { ..tx, mint: from_asset(deed_hash, name(), 2) })
}

test refuse_mint_wrong_name() fail {
  let tx = issue_tx()
  run(Transaction { ..tx, mint: from_asset(deed_hash, "not-the-seed-name", 1) })
}

test refuse_mint_two_names() fail {
  let tx = issue_tx()
  run(
    Transaction {
      ..tx,
      mint: merge(deed_value(name()), from_asset(deed_hash, "extra", 1)),
    },
  )
}

// ---------------------------------------------------------------- I3, I4

test refuse_lock_ix_pointing_at_wallet_output() fail {
  issue.validate_issue(mock.seed(), 1, deed_hash, vesting_hash, terms(), issue_tx())
}

test refuse_lock_without_binding() fail {
  let tx = issue_tx()
  let bare =
    Output {
      ..lock_output(name(), datum(), lock_value()),
      address: address.from_script(vesting_hash),
    }
  run(with_lock(tx, bare))
}

test refuse_lock_bound_to_other_name() fail {
  let tx = issue_tx()
  run(with_lock(tx, lock_output("some-other-deed-name", datum(), lock_value())))
}

test refuse_key_beneficiary() fail {
  let tx = issue_tx()
  let d = vt.VestingDatum { ..datum(), beneficiary: VerificationKey(attacker_key) }
  run(with_lock(tx, lock_output(name(), d, lock_value())))
}

test refuse_beneficiary_other_script() fail {
  let tx = issue_tx()
  let d = vt.VestingDatum { ..datum(), beneficiary: Script(attacker_key) }
  run(with_lock(tx, lock_output(name(), d, lock_value())))
}

// ---------------------------------------------------------------- I5

test recovery_exactly_at_floor_ok() {
  // end 2_000_000, grace 600_000
  let d = vt.VestingDatum { ..datum(), recovery_time: 2_600_000 }
  run(with_lock(issue_tx(), lock_output(name(), d, lock_value())))
}

test refuse_recovery_one_ms_under_floor() fail {
  let d = vt.VestingDatum { ..datum(), recovery_time: 2_599_999 }
  run(with_lock(issue_tx(), lock_output(name(), d, lock_value())))
}

test refuse_recovery_before_end() fail {
  let d = vt.VestingDatum { ..datum(), recovery_time: 1_900_000 }
  run(with_lock(issue_tx(), lock_output(name(), d, lock_value())))
}

// The sell-then-recover attack: the schedule is already over, and its recovery
// time falls inside the grace window counted from now (upper bound 1_500_000).
test refuse_recovery_inside_grace_from_now() fail {
  let d =
    vt.VestingDatum {
      ..datum(),
      start_time: 100_000,
      end_time: 200_000,
      recovery_time: 1_600_000,
    }
  run(with_lock(issue_tx(), lock_output(name(), d, lock_value())))
}

test refuse_start_not_before_end() fail {
  let d = vt.VestingDatum { ..datum(), start_time: 2_000_000 }
  run(with_lock(issue_tx(), lock_output(name(), d, lock_value())))
}

test refuse_unbounded_validity_end() fail {
  let tx = issue_tx()
  run(Transaction { ..tx, validity_range: interval.after(1_000_000) })
}

// ---------------------------------------------------------------- I6

test refuse_empty_bundle() fail {
  let d = vt.VestingDatum { ..datum(), vesting: [] }
  run(with_lock(issue_tx(), lock_output(name(), d, lock_value())))
}

test refuse_zero_total() fail {
  let d =
    vt.VestingDatum {
      ..datum(),
      vesting: [vt.VestedAsset { policy: wage_policy, name: wage_name, total: 0 }],
    }
  run(with_lock(issue_tx(), lock_output(name(), d, lock_value())))
}

test refuse_unsorted_bundle() fail {
  let a = vt.VestedAsset { policy: wage_policy, name: "b", total: 1 }
  let b = vt.VestedAsset { policy: wage_policy, name: "a", total: 1 }
  let d = vt.VestingDatum { ..datum(), vesting: [a, b] }
  let v = merge(assets.from_lovelace(2_000_000), merge(from_asset(wage_policy, "a", 1), from_asset(wage_policy, "b", 1)))
  run(with_lock(issue_tx(), lock_output(name(), d, v)))
}

test refuse_more_assets_than_terms_allow() fail {
  run_with(issue_tx(), UsanceTerms { ..terms(), max_assets: 0 })
}

// ---------------------------------------------------------------- I7

test refuse_value_short_by_one() fail {
  let v = merge(assets.from_lovelace(2_000_000), wage(999))
  run(with_lock(issue_tx(), lock_output(name(), datum(), v)))
}

test refuse_unlisted_token_in_lock() fail {
  let v = merge(lock_value(), from_asset(wage_policy, "spam", 1))
  run(with_lock(issue_tx(), lock_output(name(), datum(), v)))
}

test refuse_deed_inside_lock() fail {
  let v = merge(lock_value(), deed_value(name()))
  run(with_lock(issue_tx(), lock_output(name(), datum(), v)))
}

test refuse_reference_script_on_lock() fail {
  let lock = Output { ..lock_output(name(), datum(), lock_value()), reference_script: Some(vesting_hash) }
  run(with_lock(issue_tx(), lock))
}

test surplus_of_listed_token_ok() {
  let v = merge(assets.from_lovelace(2_000_000), wage(1500))
  run(with_lock(issue_tx(), lock_output(name(), datum(), v)))
}

// ---------------------------------------------------------------- I8, I9

test refuse_issue_while_paused() fail {
  run_with(issue_tx(), UsanceTerms { ..terms(), paused: True })
}

test refuse_two_outputs_at_lock_address() fail {
  let tx = issue_tx()
  expect [lock, deed_out] = tx.outputs
  run(Transaction { ..tx, outputs: [lock, lock, deed_out] })
}

// ---------------------------------------------------------------- retire

test retire_one_ok() {
  let tx = Transaction { ..issue_tx(), mint: from_asset(deed_hash, name(), -1) }
  issue.validate_retire(deed_hash, tx)
}

test refuse_retire_two() fail {
  let tx = Transaction { ..issue_tx(), mint: from_asset(deed_hash, name(), -2) }
  issue.validate_retire(deed_hash, tx)
}

test refuse_retire_as_mint() fail {
  // a burn is not an issue
  let tx = Transaction { ..issue_tx(), mint: from_asset(deed_hash, name(), -1) }
  run(tx)
}

test lock_address_carries_name_in_stake_slot() {
  let a = binding.lock_address(vesting_hash, name())
  a.stake_credential == Some(address.Inline(Script(name())))
}
