//// Usance data types. See `spec/usance.md` section 5.

use cardano/address.{Address, Credential}
use cardano/transaction.{OutputReference}

/// Actions of the `deed` mint handler.
pub type DeedAction {
  /// Mint one deed and create its bound lock at output `lock_ix`.
  Issue { seed: OutputReference, lock_ix: Int }
  /// Burn one deed.
  Retire
}

/// Actions of the `market` spend handler.
pub type MarketAction {
  Buy
  Cancel
}

/// A listed deed. The deed sits at the market address with this inline datum.
/// `price` is in lovelace.
pub type Listing {
  seller: Credential,
  pay_to: Address,
  deed: ByteArray,
  price: Int,
}

/// The Usance terms held in the library Settings instance.
pub type UsanceTerms {
  /// Fee in basis points of the price. The market refuses anything above 500.
  fee_bps: Int,
  fee_address: Address,
  paused: Bool,
  /// Smallest gap between the later of the vesting end and the issue
  /// transaction's upper bound, and the recovery time.
  min_recovery_grace_ms: Int,
  /// Most assets one lock may list.
  max_assets: Int,
}

/// What the Settings datum holds in `current`. One field, because the typed
/// Settings validator accepts only a single-field constructor.
pub type UsanceSettings {
  terms: UsanceTerms,
}
