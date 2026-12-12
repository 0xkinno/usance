//// Property tests: every guarantee as a fuzzed statement, not only examples.

use aiken/collection/list
use aiken/fuzz
use aiken/interval
use aiken/primitive/bytearray
use cardano/address.{Script, VerificationKey}
use cardano/assets.{from_lovelace, merge}
use cardano/transaction.{Transaction, placeholder}
use contracts_library/vesting/linear
use contracts_library/vesting/types as vt
use usance/binding
use usance/claim
use usance/mock.{
  buyer_key, deed_hash, deed_value, fee_key, holder_key, issuer_key, key_address,
  lock_input, lock_output, ref, tagged_output, terms, vesting_hash, wage_name,
  wage_policy, wallet_input, wallet_output,
}
use usance/sale
use usance/types.{Listing, UsanceTerms}

// ------------------------------------------------------------ deed names

fn two_seeds() -> Fuzzer<(Int, Int, Int, Int)> {
  fuzz.int_between(0, 1_000_000)
    |> fuzz.and_then(
        fn(a) {
          fuzz.int_between(0, 1000)
            |> fuzz.and_then(
                fn(b) {
                  fuzz.int_between(0, 1_000_000)
                    |> fuzz.and_then(
                        fn(c) {
                          fuzz.int_between(0, 1000)
                            |> fuzz.map(fn(d) { (a, b, c, d) })
                        },
                      )
                },
              )
        },
      )
}

test prop_deed_names_are_28_bytes_and_distinct((a, b, c, d) via two_seeds()) {
  let na = binding.deed_name(ref(a, b))
  let nc = binding.deed_name(ref(c, d))
  bytearray.length(na) == 28 && bytearray.length(nc) == 28 && ( ref(a, b) == ref(c, d) || na != nc )
}

// ------------------------------------------------------------ sale split

fn sale_case() -> Fuzzer<(Int, Int)> {
  fuzz.int_between(1, 1_000_000_000_000)
    |> fuzz.and_then(
        fn(price) {
          fuzz.int_between(0, 500) |> fuzz.map(fn(bps) { (price, bps) })
        },
      )
}

fn sale_tx(price: Int, bps: Int, seller_out: Int, fee_out: Int) -> (Listing, Transaction, UsanceTerms) {
  let l = Listing { ..mock.listing(price), deed: mock.name() }
  let t = UsanceTerms { ..terms(), fee_bps: bps }
  let r = ref(4, 0)
  let fee_outputs = if sale.fee_of(price, bps) == 0 {
    []
  } else {
    [tagged_output(key_address(fee_key), fee_out, r)]
  }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [mock.listing_input(r, l), wallet_input(ref(6, 0), buyer_key, from_lovelace(1))],
      outputs: [tagged_output(key_address(holder_key), seller_out, r), ..fee_outputs],
    }
  (l, tx, t)
}

test prop_seller_plus_fee_never_exceeds_price_and_seller_is_paid_up((price, bps) via sale_case()) {
  let fee = sale.fee_of(price, bps)
  fee >= 0 && fee <= price / 20 && price - fee + fee == price && price - fee >= price - price * bps / 10_000
}

test prop_exact_split_is_accepted((price, bps) via sale_case()) {
  let fee = sale.fee_of(price, bps)
  let (l, tx, t) = sale_tx(price, bps, price - fee, fee)
  sale.validate_buy_with(l, ref(4, 0), deed_hash, t, tx)
}

test prop_short_by_one_lovelace_is_refused((price, bps) via sale_case()) fail {
  let fee = sale.fee_of(price, bps)
  let (l, tx, t) = sale_tx(price, bps, price - fee - 1, fee)
  expect True = sale.validate_buy_with(l, ref(4, 0), deed_hash, t, tx)
  True
}

fn fee_case() -> Fuzzer<(Int, Int)> {
  fuzz.int_between(1, 1_000_000_000)
    |> fuzz.and_then(
        fn(price) {
          fuzz.int_between(501, 20_000) |> fuzz.map(fn(bps) { (price, bps) })
        },
      )
}

test prop_fee_above_cap_is_always_refused((price, bps) via fee_case()) fail {
  let fee = sale.fee_of(price, bps)
  let (l, tx, t) = sale_tx(price, bps, price - fee, fee)
  expect True = sale.validate_buy_with(l, ref(4, 0), deed_hash, t, tx)
  True
}

// ------------------------------------------------------------ vesting through the deed path

fn schedule() -> Fuzzer<(Int, Int, Int, Int)> {
  fuzz.int_between(1, 1_000_000_000)
    |> fuzz.and_then(
        fn(total) {
          fuzz.int_between(1_000, 1_000_000)
            |> fuzz.and_then(
                fn(start) {
                  fuzz.int_between(start + 1, start + 1_000_000)
                    |> fuzz.and_then(
                        fn(end) {
                          // strictly before the end, so something must stay locked
                          fuzz.int_between(0, end - 1)
                            |> fuzz.map(fn(now) { (total, start, end, now) })
                        },
                      )
                },
              )
        },
      )
}

fn datum_for(total: Int, start: Int, end: Int) -> vt.VestingDatum {
  vt.VestingDatum {
    beneficiary: Script(deed_hash),
    locker: VerificationKey(issuer_key),
    vesting: [vt.VestedAsset { policy: wage_policy, name: wage_name, total }],
    start_time: start,
    end_time: end,
    recovery_time: end + 1_000_000,
  }
}

fn claim_with(total: Int, start: Int, end: Int, now: Int, kept: Int) -> Bool {
  let d = datum_for(total, start, end)
  let n = mock.name()
  let held = merge(from_lovelace(2_000_000), assets.from_asset(wage_policy, wage_name, total))
  let lock = lock_input(ref(2, 0), n, d, held)
  let deed = wallet_input(ref(3, 0), holder_key, merge(from_lovelace(3_000_000), deed_value(n)))
  let cont =
    lock_output(
      n,
      d,
      merge(from_lovelace(2_000_000), assets.from_asset(wage_policy, wage_name, kept)),
    )
  let tx =
    Transaction {
      ..placeholder,
      inputs: [lock, deed],
      outputs: [cont, wallet_output(holder_key, deed_value(n))],
      withdrawals: [Pair(Script(deed_hash), 0)],
      validity_range: interval.after(now),
    }
  linear.validate_claim(d, lock.output, tx) && claim.all_locks_have_their_deed(
    deed_hash,
    vesting_hash,
    tx,
  )
}

test prop_leaving_exactly_the_remainder_is_accepted((total, start, end, now) via schedule()) {
  let required = total - linear.vested_quantity(total, start, end, now)
  claim_with(total, start, end, now, required)
}

// U7: a claim that leaves one token less than the remainder is always refused.
test prop_releasing_more_than_vested_is_always_refused((total, start, end, now) via schedule()) fail {
  let required = total - linear.vested_quantity(total, start, end, now)
  expect True = claim_with(total, start, end, now, required - 1)
  True
}

// ------------------------------------------------------------ deed present iff

fn presence() -> Fuzzer<(Int, Int)> {
  fuzz.int_between(1, 3)
    |> fuzz.and_then(fn(locks) { fuzz.int_between(0, 7) |> fuzz.map(fn(mask) { (locks, mask) }) })
}

fn bit(mask: Int, i: Int) -> Bool {
  when i is {
    0 -> mask % 2 == 1
    1 -> mask / 2 % 2 == 1
    _ -> mask / 4 % 2 == 1
  }
}

// U1, U2: a claim of k locks passes exactly when each lock's own deed is spent.
test prop_claim_passes_iff_every_locks_own_deed_is_present((locks, mask) via presence()) {
  let names = [binding.deed_name(ref(5, 0)), binding.deed_name(ref(5, 1)), binding.deed_name(ref(5, 2))]
  let lock_inputs =
    list.indexed_map(
      list.take(names, locks),
      fn(i, n) { lock_input(ref(2, i), n, mock.datum(), mock.lock_value()) },
    )
  let deed_inputs =
    list.indexed_map(names, fn(i, n) { (i, n) })
      |> list.filter(fn(p) { bit(mask, p.1st) })
      |> list.map(
          fn(p) {
            wallet_input(ref(3, p.1st), holder_key, merge(from_lovelace(3_000_000), deed_value(p.2nd)))
          },
        )
  let tx =
    Transaction {
      ..placeholder,
      inputs: list.concat(lock_inputs, deed_inputs),
      withdrawals: [Pair(Script(deed_hash), 0)],
    }
  let expected = list.all(list.range(0, locks - 1), fn(i) { bit(mask, i) })
  claim.all_locks_have_their_deed(deed_hash, vesting_hash, tx) == expected
}
