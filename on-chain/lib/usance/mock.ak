//// Transaction builders for tests.

use aiken/interval
use cardano/address.{Address, Script, VerificationKey}
use cardano/assets.{Assets, add, from_asset, from_lovelace, merge}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction, placeholder,
}
use contracts_library/settings/types as settings_types
use contracts_library/vesting/types as vesting_types
use usance/binding
use usance/types.{Listing, UsanceSettings, UsanceTerms}

pub const vesting_hash =
  #"aa000000000000000000000000000000000000000000000000000001"

pub const deed_hash =
  #"dd000000000000000000000000000000000000000000000000000001"

pub const settings_policy =
  #"11000000000000000000000000000000000000000000000000000001"

pub const settings_name = "usance-terms"

pub const wage_policy =
  #"ee000000000000000000000000000000000000000000000000000001"

pub const wage_name = "tWAGE"

pub const issuer_key =
  #"01000000000000000000000000000000000000000000000000000001"

pub const holder_key =
  #"02000000000000000000000000000000000000000000000000000001"

pub const buyer_key =
  #"03000000000000000000000000000000000000000000000000000001"

pub const attacker_key =
  #"04000000000000000000000000000000000000000000000000000001"

pub const fee_key = #"05000000000000000000000000000000000000000000000000000001"

pub const tx_zero =
  #"0000000000000000000000000000000000000000000000000000000000000000"

pub const market_hash =
  #"bb000000000000000000000000000000000000000000000000000001"

pub fn key_address(k: ByteArray) -> Address {
  address.from_verification_key(k)
}

pub fn ref(tx: Int, index: Int) -> OutputReference {
  OutputReference {
    transaction_id: #"0000000000000000000000000000000000000000000000000000000000000000",
    output_index: index + tx * 100,
  }
}

pub fn terms() -> UsanceTerms {
  UsanceTerms {
    fee_bps: 100,
    fee_address: key_address(fee_key),
    paused: False,
    min_recovery_grace_ms: 600_000,
    max_assets: 4,
  }
}

pub fn settings_input(t: UsanceTerms) -> Input {
  let current: Data = UsanceSettings { terms: t }
  Input {
    output_reference: ref(9, 9),
    output: Output {
      address: address.from_script(settings_policy),
      value: from_lovelace(2_000_000)
        |> add(settings_policy, settings_name, 1),
      datum: InlineDatum(settings_types.SettingsDatum { current, next: None, next_apply: None }),
      reference_script: None,
    },
  }
}

pub fn wage(n: Int) -> Assets {
  from_asset(wage_policy, wage_name, n)
}

pub fn deed_value(name: ByteArray) -> Assets {
  from_asset(deed_hash, name, 1)
}

/// 1000 tWAGE vesting over [1_000_000, 2_000_000], recovery at 5_000_000.
pub fn datum() -> vesting_types.VestingDatum {
  vesting_types.VestingDatum {
    beneficiary: Script(deed_hash),
    locker: VerificationKey(issuer_key),
    vesting: [vesting_types.VestedAsset { policy: wage_policy, name: wage_name, total: 1000 }],
    start_time: 1_000_000,
    end_time: 2_000_000,
    recovery_time: 5_000_000,
  }
}

pub fn lock_value() -> Assets {
  merge(from_lovelace(2_000_000), wage(1000))
}

pub fn seed() -> OutputReference {
  ref(1, 0)
}

pub fn name() -> ByteArray {
  binding.deed_name(seed())
}

pub fn lock_output(n: ByteArray, d: vesting_types.VestingDatum, v: Assets) -> Output {
  Output {
    address: binding.lock_address(vesting_hash, n),
    value: v,
    datum: InlineDatum(d),
    reference_script: None,
  }
}

pub fn lock_input(r: OutputReference, n: ByteArray, d: vesting_types.VestingDatum, v: Assets) -> Input {
  Input { output_reference: r, output: lock_output(n, d, v) }
}

pub fn wallet_input(r: OutputReference, key: ByteArray, v: Assets) -> Input {
  Input {
    output_reference: r,
    output: Output {
      address: key_address(key),
      value: v,
      datum: transaction.NoDatum,
      reference_script: None,
    },
  }
}

pub fn wallet_output(key: ByteArray, v: Assets) -> Output {
  Output {
    address: key_address(key),
    value: v,
    datum: transaction.NoDatum,
    reference_script: None,
  }
}

/// The honest issue transaction: spends the seed, mints the deed, creates the
/// bound lock at output 0 and the deed to the issuer at output 1.
pub fn issue_tx() -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [wallet_input(seed(), issuer_key, merge(from_lovelace(10_000_000), wage(1000)))],
    reference_inputs: [settings_input(terms())],
    outputs: [
      lock_output(name(), datum(), lock_value()),
      wallet_output(issuer_key, merge(from_lovelace(2_000_000), deed_value(name()))),
    ],
    mint: deed_value(name()),
    validity_range: interval.between(1_000_000, 1_500_000),
  }
}

/// Claim at `now`, for a lock named `n` held by `holder_key`, with the deed
/// spent and returned. `continuation` is what goes back to the lock.
pub fn claim_tx(now: Int, continuation: List<Output>) -> Transaction {
  let lock = lock_input(ref(2, 0), name(), datum(), lock_value())
  let deed = wallet_input(ref(3, 0), holder_key, merge(from_lovelace(3_000_000), deed_value(name())))
  Transaction {
    ..placeholder,
    inputs: [lock, deed],
    outputs: list_concat(
      continuation,
      [wallet_output(holder_key, merge(from_lovelace(3_000_000), deed_value(name())))],
    ),
    withdrawals: [Pair(Script(deed_hash), 0)],
    validity_range: interval.after(now),
  }
}

fn list_concat(a: List<Output>, b: List<Output>) -> List<Output> {
  when a is {
    [] -> b
    [x, ..rest] -> [x, ..list_concat(rest, b)]
  }
}

pub fn listing(price: Int) -> Listing {
  Listing {
    seller: VerificationKey(holder_key),
    pay_to: key_address(holder_key),
    deed: name(),
    price,
  }
}

pub fn listing_input(r: OutputReference, l: Listing) -> Input {
  Input {
    output_reference: r,
    output: Output {
      address: address.from_script(market_hash),
      value: merge(from_lovelace(2_000_000), deed_value(l.deed)),
      datum: InlineDatum(l),
      reference_script: None,
    },
  }
}

pub fn tagged_output(to: Address, lovelace: Int, tag: OutputReference) -> Output {
  Output {
    address: to,
    value: from_lovelace(lovelace),
    datum: InlineDatum(tag),
    reference_script: None,
  }
}
