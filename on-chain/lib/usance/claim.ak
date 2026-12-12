//// Claim authorization: the `deed` withdraw handler. Rules A1 and A2.
////
//// Pattern: transaction-level validation (a withdraw-zero coordinator). One
//// withdrawal of zero satisfies the library's beneficiary check for every Usance
//// lock in the transaction, so this handler must approve every one of them.

use aiken/collection/list
use cardano/address.{Inline, Script}
use cardano/assets
use cardano/transaction.{InlineDatum, Input, Output, Transaction}
use contracts_library/vesting/types.{VestingDatum}

/// Is `output` a lock whose beneficiary is this deed script?
pub fn is_usance_lock(
  output: Output,
  own: ByteArray,
  vesting_hash: ByteArray,
) -> Bool {
  output.address.payment_credential == Script(vesting_hash) && when
    output.datum
  is {
    InlineDatum(raw) ->
      if raw is d: VestingDatum {
        d.beneficiary == Script(own)
      } else {
        False
      }
    _ -> False
  }
}

/// Some input that is not at the vesting script holds exactly one of the deed.
pub fn holder_spends_deed(
  inputs: List<Input>,
  own: ByteArray,
  name: ByteArray,
  vesting_hash: ByteArray,
) -> Bool {
  list.any(
    inputs,
    fn(i) {
      i.output.address.payment_credential != Script(vesting_hash) && assets.quantity_of(
        i.output.value,
        own,
        name,
      ) == 1
    },
  )
}

/// A1: every Usance lock spent here is matched by its own deed.
pub fn all_locks_have_their_deed(
  own: ByteArray,
  vesting_hash: ByteArray,
  self: Transaction,
) -> Bool {
  list.all(
    self.inputs,
    fn(i) {
      if is_usance_lock(i.output, own, vesting_hash) {
        expect Some(Inline(Script(name))) = i.output.address.stake_credential
        holder_spends_deed(self.inputs, own, name, vesting_hash)
      } else {
        True
      }
    },
  )
}
