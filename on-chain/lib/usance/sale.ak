//// Sale rules of the `market`: Buy (M1 to M7) and Cancel (C1, M7).

use aiken/collection/list
use aiken/collection/pairs
use cardano/address.{Address, Script}
use cardano/assets.{PolicyId}
use cardano/transaction.{
  InlineDatum, Output, OutputReference, Transaction, find_input,
}
use contracts_library/authorization
use usance/terms.{max_fee_bps}
use usance/terms as reader
use usance/types.{Listing, UsanceTerms}

/// Fee in lovelace, floored.
pub fn fee_of(price: Int, fee_bps: Int) -> Int {
  price * fee_bps / 10_000
}

/// Lovelace paid to `address` in outputs that carry `tag` as inline datum.
/// The address is compared first: it decides most outputs on its own.
pub fn paid_with_tag(
  outputs: List<Output>,
  address: Address,
  tag: OutputReference,
) -> Int {
  list.foldl(
    outputs,
    0,
    fn(o, acc) {
      if o.address == address && o.datum == InlineDatum(tag) {
        acc + assets.lovelace_of(o.value)
      } else {
        acc
      }
    },
  )
}

/// M7: no withdrawal from the deed script, so a listing never carries a claim.
pub fn no_deed_withdrawal(deed_hash: ByteArray, self: Transaction) -> Bool {
  !pairs.has_key(self.withdrawals, Script(deed_hash))
}

/// Buy. M1 to M7.
pub fn validate_buy(
  listing: Listing,
  own_ref: OutputReference,
  deed_hash: PolicyId,
  settings_policy: PolicyId,
  settings_name: ByteArray,
  self: Transaction,
) -> Bool {
  let terms = reader.read(self, settings_policy, settings_name)
  validate_buy_with(listing, own_ref, deed_hash, terms, self)
}

/// Buy against terms that are already read. Kept apart so tests can feed terms.
pub fn validate_buy_with(
  listing: Listing,
  own_ref: OutputReference,
  deed_hash: PolicyId,
  terms: UsanceTerms,
  self: Transaction,
) -> Bool {
  expect Some(own_input) = find_input(self.inputs, own_ref)
  // M1
  expect assets.quantity_of(own_input.output.value, deed_hash, listing.deed) == 1
  // M2
  expect !terms.paused
  // M3
  expect terms.fee_bps >= 0 && terms.fee_bps <= max_fee_bps
  let fee = fee_of(listing.price, terms.fee_bps)
  // M6
  expect listing.price > 0
  // M7
  expect no_deed_withdrawal(deed_hash, self)
  // M4, M5
  let to_seller = listing.price - fee
  if fee == 0 {
    paid_with_tag(self.outputs, listing.pay_to, own_ref) >= to_seller
  } else if terms.fee_address == listing.pay_to {
    paid_with_tag(self.outputs, listing.pay_to, own_ref) >= listing.price
  } else {
    paid_with_tag(self.outputs, listing.pay_to, own_ref) >= to_seller && paid_with_tag(
      self.outputs,
      terms.fee_address,
      own_ref,
    ) >= fee
  }
}

/// Cancel. C1 and M7. Reads no settings, so it works while paused.
pub fn validate_cancel(
  listing: Listing,
  deed_hash: PolicyId,
  self: Transaction,
) -> Bool {
  authorization.is_authorized(
    listing.seller,
    self.extra_signatories,
    self.withdrawals,
  ) && no_deed_withdrawal(deed_hash, self)
}
