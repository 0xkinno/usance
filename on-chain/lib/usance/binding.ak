//// The binding between a deed and its lock. See `spec/usance.md` section 4.

use aiken/cbor
use aiken/crypto.{blake2b_224}
use cardano/address.{Address, Inline, Script}
use cardano/transaction.{OutputReference}

/// The deed's name. Unique because its seed output can be spent only once.
pub fn deed_name(seed: OutputReference) -> ByteArray {
  blake2b_224(cbor.serialise(seed))
}

/// The address every Usance lock sits at. The stake slot carries the deed name.
/// The library keeps the full address fixed on every partial claim.
pub fn lock_address(vesting_hash: ByteArray, name: ByteArray) -> Address {
  Address {
    payment_credential: Script(vesting_hash),
    stake_credential: Some(Inline(Script(name))),
  }
}
