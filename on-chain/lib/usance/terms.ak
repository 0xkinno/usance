//// Reading the Usance terms from the Settings reference input.

use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{Transaction}
use contracts_library/settings/utils.{get_settings_datum}
use usance/types.{UsanceSettings, UsanceTerms}

/// Largest fee the market ever accepts, whatever Settings say: 5 percent.
pub const max_fee_bps = 500

/// `settings_policy` and `settings_name` must be validator parameters.
pub fn read(
  tx: Transaction,
  settings_policy: PolicyId,
  settings_name: AssetName,
) -> UsanceTerms {
  let datum = get_settings_datum(tx, settings_policy, settings_name)
  expect settings: UsanceSettings = datum.current
  settings.terms
}
