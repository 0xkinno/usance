//// Issue: mint a deed together with a checked lock. Rules I1 to I9.

use aiken/collection/dict
use aiken/collection/list
use aiken/interval.{Finite}
use cardano/address.{Script}
use cardano/assets.{PolicyId}
use cardano/transaction.{InlineDatum, Output, OutputReference, Transaction}
use contracts_library/vesting/linear.{bundle_well_formed}
use contracts_library/vesting/types.{VestedAsset, VestingDatum}
use usance/binding
use usance/types as usance_types

/// Every total is positive.
pub fn totals_positive(vesting: List<VestedAsset>) -> Bool {
  list.all(vesting, fn(a) { a.total > 0 })
}

/// I7: the lock holds every listed total, holds no unlisted non-ADA asset and
/// carries no reference script.
pub fn lock_value_ok(lock: Output, vesting: List<VestedAsset>) -> Bool {
  lock.reference_script == None && list.all(
    vesting,
    fn(a) { assets.quantity_of(lock.value, a.policy, a.name) >= a.total },
  ) && list.all(
    assets.flatten(lock.value),
    fn(entry) {
      let (policy, name, _) = entry
      policy == assets.ada_policy_id || list.any(
        vesting,
        fn(a) { a.policy == policy && a.name == name },
      )
    },
  )
}

/// I5: ordered schedule, and the recovery time is at least `grace` after the
/// later of the vesting end and the latest moment this transaction can land.
pub fn schedule_ok(d: VestingDatum, latest_now: Int, grace: Int) -> Bool {
  let floor = if d.end_time > latest_now {
    d.end_time
  } else {
    latest_now
  }
  d.start_time < d.end_time && d.end_time < d.recovery_time && d.recovery_time >= floor + grace
}

/// Mint rule `Issue`.
pub fn validate_issue(
  seed: OutputReference,
  lock_ix: Int,
  own_policy: PolicyId,
  vesting_hash: ByteArray,
  terms: usance_types.UsanceTerms,
  self: Transaction,
) -> Bool {
  let Transaction { inputs, outputs, mint, validity_range, .. } = self
  let name = binding.deed_name(seed)
  let lock_address = binding.lock_address(vesting_hash, name)

  // I1
  expect list.any(inputs, fn(i) { i.output_reference == seed })
  // I2
  expect [Pair(minted, quantity)] =
    mint |> assets.tokens(own_policy) |> dict.to_pairs
  expect minted == name
  expect quantity == 1
  // I3
  expect Some(lock) = list.at(outputs, lock_ix)
  expect lock.address == lock_address
  // I4
  expect InlineDatum(raw) = lock.datum
  expect datum: VestingDatum = raw
  expect datum.beneficiary == Script(own_policy)
  // I5
  expect Finite(latest_now) = validity_range.upper_bound.bound_type
  expect schedule_ok(datum, latest_now, terms.min_recovery_grace_ms)
  // I6
  expect datum.vesting != []
  expect bundle_well_formed(datum.vesting)
  expect totals_positive(datum.vesting)
  expect list.length(datum.vesting) <= terms.max_assets
  // I7
  expect lock_value_ok(lock, datum.vesting)
  // I8
  expect !terms.paused
  // I9
  list.count(outputs, fn(o) { o.address == lock_address }) == 1
}

/// Mint rule `Retire`: exactly one deed burned.
pub fn validate_retire(own_policy: PolicyId, self: Transaction) -> Bool {
  expect [Pair(_, quantity)] =
    self.mint |> assets.tokens(own_policy) |> dict.to_pairs
  quantity == -1
}
