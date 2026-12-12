//// The deed multivalidator: mint, withdraw and publish in one script, so the
//// deed policy id equals the beneficiary script hash of every Usance lock.

use aiken/collection/pairs
use aiken/interval
use cardano/address.{Credential, Script}
use cardano/assets.{AssetName, PolicyId, from_asset}
use cardano/certificate.{
  AlwaysAbstain, Certificate, DelegateCredential, DelegateRepresentative,
  DelegateVote, RegisterCredential, UnregisterCredential,
}
use cardano/transaction.{Transaction}
use contracts_library/withdraw_zero.{accept_registration}
use usance/claim
use usance/issue
use usance/mock
use usance/terms
use usance/types.{DeedAction, Issue, Retire}

validator deed(
  vesting_hash: ByteArray,
  settings_policy: PolicyId,
  settings_name: AssetName,
) {
  mint(action: DeedAction, own_policy: PolicyId, self: Transaction) {
    when action is {
      Issue { seed, lock_ix } -> {
        let t = terms.read(self, settings_policy, settings_name)
        issue.validate_issue(seed, lock_ix, own_policy, vesting_hash, t, self)
      }
      Retire -> issue.validate_retire(own_policy, self)
    }
  }

  withdraw(_redeemer: Data, account: Credential, self: Transaction) {
    expect Script(own) = account
    // A2: this credential never holds rewards.
    expect Some(0) = pairs.get_first(self.withdrawals, account)
    // A1: every Usance lock spent here has its own deed in the inputs.
    claim.all_locks_have_their_deed(own, vesting_hash, self)
  }

  publish(_redeemer: Data, certificate: Certificate, _self: Transaction) {
    accept_registration(certificate)
  }

  else(_) {
    fail
  }
}

// ---------------------------------------------------------------- handler tests
// These call the real handlers, so the Settings read, the zero-withdrawal rule and
// the registration-only publish rule are tested on the compiled path.


fn handler_issue(tx: Transaction) -> Bool {
  deed.mint(
    mock.vesting_hash,
    mock.settings_policy,
    mock.settings_name,
    Issue { seed: mock.seed(), lock_ix: 0 },
    mock.deed_hash,
    tx,
  )
}

test handler_issue_ok() {
  handler_issue(mock.issue_tx())
}

test handler_issue_refuses_without_settings_reference() fail {
  handler_issue(Transaction { ..mock.issue_tx(), reference_inputs: [] })
}

test handler_issue_refuses_settings_under_another_policy() fail {
  let fake = mock.settings_input(mock.terms())
  let wrong =
    transaction.Input {
      ..fake,
      output: transaction.Output {
        ..fake.output,
        value: from_asset(#"ff000000000000000000000000000000000000000000000000000001", mock.settings_name, 1),
      },
    }
  handler_issue(Transaction { ..mock.issue_tx(), reference_inputs: [wrong] })
}

test handler_retire_ok() {
  let tx = Transaction { ..mock.issue_tx(), mint: from_asset(mock.deed_hash, mock.name(), -1) }
  deed.mint(mock.vesting_hash, mock.settings_policy, mock.settings_name, Retire, mock.deed_hash, tx)
}

fn handler_withdraw(tx: Transaction) -> Bool {
  deed.withdraw(
    mock.vesting_hash,
    mock.settings_policy,
    mock.settings_name,
    Void,
    Script(mock.deed_hash),
    tx,
  )
}

test handler_withdraw_zero_ok() {
  handler_withdraw(mock.claim_tx(2_000_000, []))
}

// Attack 13: withdraw real rewards through the deed credential.
test handler_refuses_non_zero_withdrawal() fail {
  let tx = mock.claim_tx(2_000_000, [])
  handler_withdraw(Transaction { ..tx, withdrawals: [Pair(Script(mock.deed_hash), 1)] })
}

test handler_refuses_claim_without_the_deed() fail {
  let tx = mock.claim_tx(2_000_000, [])
  expect [lock, _deed] = tx.inputs
  expect True = handler_withdraw(Transaction { ..tx, inputs: [lock] })
  True
}

fn cert_ok(c: Certificate) -> Bool {
  deed.publish(
    mock.vesting_hash,
    mock.settings_policy,
    mock.settings_name,
    Void,
    c,
    Transaction { ..transaction.placeholder, validity_range: interval.after(0) },
  )
}

test handler_publish_accepts_registration() {
  cert_ok(RegisterCredential { credential: Script(mock.deed_hash), deposit: Never })
}

// Attack 13b: deregister the shared credential and make every claim fail.
test handler_publish_refuses_deregistration() fail {
  expect True = cert_ok(UnregisterCredential { credential: Script(mock.deed_hash), refund: Never })
  True
}

test handler_publish_refuses_delegation() fail {
  expect True = cert_ok(DelegateCredential { credential: Script(mock.deed_hash), delegate: DelegateVote(cardano_drep()) })
  True
}

fn cardano_drep() -> DelegateRepresentative {
  AlwaysAbstain
}
