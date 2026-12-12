use cardano/address.{Script}
use cardano/assets.{from_lovelace, merge}
use cardano/transaction.{Input, Transaction, placeholder}
use usance/mock.{
  attacker_key, buyer_key, deed_hash, deed_value, fee_key, holder_key,
  key_address, listing, listing_input, name, ref, tagged_output, terms,
  wallet_input, wallet_output,
}
use usance/sale
use usance/types.{Listing, UsanceTerms}

// 100 ADA, 1 percent fee: 99 ADA to the seller, 1 ADA to the fee address.
const price = 100_000_000

fn l_ref() -> transaction.OutputReference {
  ref(4, 0)
}

fn buyer_in() -> Input {
  wallet_input(ref(6, 0), buyer_key, from_lovelace(200_000_000))
}

fn buy_tx(outputs: List<transaction.Output>) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [listing_input(l_ref(), listing(price)), buyer_in()],
    outputs,
    reference_inputs: [mock.settings_input(terms())],
  }
}

fn honest_outputs() -> List<transaction.Output> {
  [
    tagged_output(key_address(holder_key), 99_000_000, l_ref()),
    tagged_output(key_address(fee_key), 1_000_000, l_ref()),
    wallet_output(buyer_key, merge(from_lovelace(5_000_000), deed_value(name()))),
  ]
}

fn buy(tx: Transaction) -> Bool {
  sale.validate_buy_with(listing(price), l_ref(), deed_hash, terms(), tx)
}

fn buy_with_terms(tx: Transaction, t: UsanceTerms) -> Bool {
  sale.validate_buy_with(listing(price), l_ref(), deed_hash, t, tx)
}

// ---------------------------------------------------------------- happy

test buy_ok() {
  buy(buy_tx(honest_outputs()))
}

test buy_with_zero_fee_needs_no_fee_output_ok() {
  let outs = [
    tagged_output(key_address(holder_key), price, l_ref()),
    wallet_output(buyer_key, deed_value(name())),
  ]
  buy_with_terms(buy_tx(outs), UsanceTerms { ..terms(), fee_bps: 0 })
}

test buy_when_fee_address_is_the_seller_needs_the_whole_price_ok() {
  let t = UsanceTerms { ..terms(), fee_address: key_address(holder_key) }
  let outs = [
    tagged_output(key_address(holder_key), price, l_ref()),
    wallet_output(buyer_key, deed_value(name())),
  ]
  buy_with_terms(buy_tx(outs), t)
}

test overpaying_the_seller_is_fine() {
  let outs = [
    tagged_output(key_address(holder_key), 150_000_000, l_ref()),
    tagged_output(key_address(fee_key), 1_000_000, l_ref()),
  ]
  buy(buy_tx(outs))
}

test batch_buy_two_listings_ok() {
  let r2 = ref(4, 1)
  let l2 = Listing { ..listing(price), deed: "deed-two" }
  let in2 =
    Input {
      output_reference: r2,
      output: transaction.Output {
        ..listing_input(r2, l2).output,
        value: merge(from_lovelace(2_000_000), deed_value("deed-two")),
      },
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [listing_input(l_ref(), listing(price)), in2, buyer_in()],
      outputs: [
        tagged_output(key_address(holder_key), 99_000_000, l_ref()),
        tagged_output(key_address(fee_key), 1_000_000, l_ref()),
        tagged_output(key_address(holder_key), 99_000_000, r2),
        tagged_output(key_address(fee_key), 1_000_000, r2),
      ],
    }
  sale.validate_buy_with(listing(price), l_ref(), deed_hash, terms(), tx) && sale.validate_buy_with(
    l2,
    r2,
    deed_hash,
    terms(),
    tx,
  )
}

// ---------------------------------------------------------------- refusals

// Attack 8: pay the seller one lovelace short.
test refuse_underpaying_seller_by_one_lovelace() fail {
  let outs = [
    tagged_output(key_address(holder_key), 98_999_999, l_ref()),
    tagged_output(key_address(fee_key), 1_000_000, l_ref()),
  ]
  expect True = buy(buy_tx(outs))
  True
}

test refuse_untagged_payment() fail {
  let outs = [
    wallet_output(holder_key, from_lovelace(99_000_000)),
    tagged_output(key_address(fee_key), 1_000_000, l_ref()),
  ]
  expect True = buy(buy_tx(outs))
  True
}

test refuse_payment_tagged_for_another_listing() fail {
  let outs = [
    tagged_output(key_address(holder_key), 99_000_000, ref(4, 1)),
    tagged_output(key_address(fee_key), 1_000_000, l_ref()),
  ]
  expect True = buy(buy_tx(outs))
  True
}

// Attack 9: one payment output cannot settle two listings. The second listing
// is checked against the same transaction and finds no payment tagged for it.
test refuse_second_listing_paid_by_first_listings_output() fail {
  let r2 = ref(4, 1)
  let l2 = Listing { ..listing(price), deed: "deed-two" }
  let in2 =
    Input {
      output_reference: r2,
      output: transaction.Output {
        ..listing_input(r2, l2).output,
        value: merge(from_lovelace(2_000_000), deed_value("deed-two")),
      },
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [listing_input(l_ref(), listing(price)), in2, buyer_in()],
      outputs: [
        tagged_output(key_address(holder_key), 99_000_000, l_ref()),
        tagged_output(key_address(fee_key), 1_000_000, l_ref()),
      ],
    }
  expect True = sale.validate_buy_with(listing(price), l_ref(), deed_hash, terms(), tx)
  sale.validate_buy_with(l2, r2, deed_hash, terms(), tx)
}

// Attack 10: send the fee to the attacker.
test refuse_fee_to_wrong_address() fail {
  let outs = [
    tagged_output(key_address(holder_key), 99_000_000, l_ref()),
    tagged_output(key_address(attacker_key), 1_000_000, l_ref()),
  ]
  expect True = buy(buy_tx(outs))
  True
}

test refuse_fee_short_by_one() fail {
  let outs = [
    tagged_output(key_address(holder_key), 99_000_000, l_ref()),
    tagged_output(key_address(fee_key), 999_999, l_ref()),
  ]
  expect True = buy(buy_tx(outs))
  True
}

test refuse_fee_above_cap_from_settings() fail {
  let t = UsanceTerms { ..terms(), fee_bps: 501 }
  let outs = [
    tagged_output(key_address(holder_key), 94_990_000, l_ref()),
    tagged_output(key_address(fee_key), 5_010_000, l_ref()),
  ]
  expect True = buy_with_terms(buy_tx(outs), t)
  True
}

test refuse_negative_fee_from_settings() fail {
  let t = UsanceTerms { ..terms(), fee_bps: -100 }
  expect True = buy_with_terms(buy_tx(honest_outputs()), t)
  True
}

test fee_exactly_at_cap_ok() {
  let t = UsanceTerms { ..terms(), fee_bps: 500 }
  let outs = [
    tagged_output(key_address(holder_key), 95_000_000, l_ref()),
    tagged_output(key_address(fee_key), 5_000_000, l_ref()),
  ]
  buy_with_terms(buy_tx(outs), t)
}

// Attack 12: buy while paused.
test refuse_buy_while_paused() fail {
  expect True = buy_with_terms(buy_tx(honest_outputs()), UsanceTerms { ..terms(), paused: True })
  True
}

test refuse_listing_that_holds_no_deed() fail {
  let bare =
    Input {
      output_reference: l_ref(),
      output: transaction.Output {
        ..listing_input(l_ref(), listing(price)).output,
        value: from_lovelace(2_000_000),
      },
    }
  let tx = Transaction { ..buy_tx(honest_outputs()), inputs: [bare, buyer_in()] }
  expect True = buy(tx)
  True
}

test refuse_listing_naming_a_different_deed() fail {
  let wrong = Listing { ..listing(price), deed: "not-in-the-utxo" }
  expect True = sale.validate_buy_with(wrong, l_ref(), deed_hash, terms(), buy_tx(honest_outputs()))
  True
}

test refuse_zero_price() fail {
  let free = Listing { ..listing(0), deed: name() }
  expect True = sale.validate_buy_with(free, l_ref(), deed_hash, terms(), buy_tx([]))
  True
}

// Attack 4: list and claim in one transaction.
test refuse_buy_that_also_withdraws_from_the_deed() fail {
  let tx = Transaction { ..buy_tx(honest_outputs()), withdrawals: [Pair(Script(deed_hash), 0)] }
  expect True = buy(tx)
  True
}

// ---------------------------------------------------------------- cancel

test seller_cancels_ok() {
  let tx = Transaction { ..buy_tx([]), extra_signatories: [holder_key] }
  sale.validate_cancel(listing(price), deed_hash, tx)
}

// Attack 11: cancel someone else's listing.
test refuse_cancel_by_non_seller() fail {
  let tx = Transaction { ..buy_tx([]), extra_signatories: [attacker_key] }
  expect True = sale.validate_cancel(listing(price), deed_hash, tx)
  True
}

test script_seller_cancels_through_withdraw_zero_ok() {
  let l = Listing { ..listing(price), seller: Script(attacker_key) }
  let tx = Transaction { ..buy_tx([]), withdrawals: [Pair(Script(attacker_key), 0)] }
  sale.validate_cancel(l, deed_hash, tx)
}

test refuse_cancel_that_also_withdraws_from_the_deed() fail {
  let tx =
    Transaction {
      ..buy_tx([]),
      extra_signatories: [holder_key],
      withdrawals: [Pair(Script(deed_hash), 0)],
    }
  expect True = sale.validate_cancel(listing(price), deed_hash, tx)
  True
}

// Cancel never reads Settings, so a pause cannot trap a deed.
test cancel_works_while_paused() {
  let tx = Transaction { ..buy_tx([]), reference_inputs: [mock.settings_input(UsanceTerms { ..terms(), paused: True })], extra_signatories: [holder_key] }
  sale.validate_cancel(listing(price), deed_hash, tx)
}

test fee_floors_and_seller_is_paid_up() {
  // 1 percent of 199 lovelace floors to 1; the seller receives 198
  sale.fee_of(199, 100) == 1 && 199 - sale.fee_of(199, 100) == 198
}
