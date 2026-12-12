//// The market: holds a listed deed. Buy pays the seller and the fee in one
//// transaction. Cancel returns the deed to the seller.

use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference, Transaction}
use usance/sale
use usance/types.{Buy, Cancel, Listing, MarketAction}

validator market(
  deed_hash: PolicyId,
  settings_policy: PolicyId,
  settings_name: AssetName,
) {
  spend(
    datum: Option<Listing>,
    redeemer: MarketAction,
    own_ref: OutputReference,
    self: Transaction,
  ) {
    expect Some(listing) = datum
    when redeemer is {
      Buy ->
        sale.validate_buy(
          listing,
          own_ref,
          deed_hash,
          settings_policy,
          settings_name,
          self,
        )
      Cancel -> sale.validate_cancel(listing, deed_hash, self)
    }
  }

  else(_) {
    fail
  }
}
