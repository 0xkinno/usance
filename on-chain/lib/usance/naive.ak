//// The naive version of the withdraw handler, kept as a test fixture only.
//// It checks that *some* deed is among the inputs and never ties a deed to a
//// lock. One withdrawal of zero then authorizes every lock in the transaction.
//// See finding F1. Not used by any validator.

use aiken/collection/list
use cardano/assets
use cardano/transaction.{Transaction}

pub fn naive_deed_auth(own: ByteArray, self: Transaction) -> Bool {
  list.any(
    self.inputs,
    fn(i) {
      list.any(
        assets.flatten(i.output.value),
        fn(entry) {
          let (policy, _, quantity) = entry
          policy == own && quantity == 1
        },
      )
    },
  )
}
