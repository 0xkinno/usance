# Usance: Specification

> Status: draft for the hackathon build. This document says what the protocol does. The Aiken
> validators in `on-chain/` and the TypeScript builders in `off-chain/` are correct insofar as they
> match it. It follows the layout of the ContractsLibrary specs (`docs/vesting/spec.md`).

## 1. Summary

A Usance **deed** is a native token. Whoever holds it is the beneficiary of exactly one
ContractsLibrary vesting lock. The lock itself is the library's `linear_vesting` validator,
compiled and unchanged, so every token still releases on the original linear curve. Usance adds
three things around it:

1. **`deed`**, one multivalidator (mint, withdraw, publish) that issues a deed together with a
   checked lock, and that acts as the lock's beneficiary credential.
2. **`market`**, a spend validator that holds a listed deed and settles a sale in one transaction.
3. **Terms**, a ContractsLibrary Settings instance holding the fee, the fee address, a pause flag,
   the minimum recovery grace and the maximum number of assets per lock.

### Design choices

| Decision | Choice | Rationale |
|---|---|---|
| Vesting engine | Library `linear_vesting`, unchanged | The schedule is the project's promise to its community. We never reimplement it. |
| Who may claim | The beneficiary credential is the `deed` script, which demands the deed token | The library already treats the beneficiary as a pluggable `Credential`. |
| How a lock names its deed | The stake slot of the lock address holds the deed name | It is the one field the issuer chooses at lock time that the library then keeps fixed for the life of the lock (library spec 4.2, I3). The datum type cannot be extended. |
| Deed identity | `deed_name = blake2b_224(cbor(seed_out_ref))` | A seed output can be spent once, so the name is unique. |
| One shared credential | `Script(deed_hash)` is the beneficiary of every Usance lock | One registration, no parameter cycle: mint and withdraw are one script, so the deed policy id equals the beneficiary script hash. |
| Sale | A listing is the deed locked at `market` with a datum | No escrow agent. The buyer pays and receives the deed in one transaction. |
| Payment proof | Every payment output carries the listing's output reference as its inline datum | One output can never settle two listings (double satisfaction). |
| Fee | Basis points of the price, floored, capped at 500 by the validator | The fee can never exceed 5 percent whatever Settings say. |
| Recovery | The library's locker recovery, plus a floor measured from the issue transaction | A seller cannot sell a deed and take the tokens back. |

## 2. Actors

- **Issuer**: a project, DAO or employer. It is the `locker` of the lock. It creates the deed.
- **Holder**: whoever holds the deed token. The only party that can claim the lock.
- **Buyer**: pays for a listed deed and becomes the holder.
- **Settings authority**: the key or script that may propose and apply changes to the Usance
  terms. Every change waits the Settings `apply_delay` in public.

## 3. Scripts

| Script | Kind | Source | Job |
|---|---|---|---|
| `linear_vesting` | spend | ContractsLibrary, compiled, unchanged | Holds the tokens, releases them on the curve. |
| Settings (`settings_typed`) | mint, spend | ContractsLibrary, unchanged | Holds the Usance terms. Propose, wait, apply. |
| `deed` | mint, withdraw, publish | New | Issues and burns deeds. As withdraw handler, authorizes claims. |
| `market` | spend | New | Holds a listed deed. Buy or Cancel. |

Parameters, in dependency order (there is no cycle):

```
settings seed chosen          ->  settings policy and name known
deed(vesting_hash, settings_policy, settings_name)
market(deed_hash, settings_policy, settings_name)
Settings launched with the Usance terms
```

Nothing in Settings can change which script is the beneficiary or which policy the deeds use.

Notation: `deed_policy` is the mint handler of `deed`, `deed_auth` is its withdraw handler. They
are one script with one hash, written `deed_hash`.

## 4. The binding

The library's vesting validator requires every partial-claim continuation to sit at the same full
address (payment and stake credential) with a byte-identical datum. The datum is the library's
type, so a field cannot be added. The only field the issuer chooses that the library then keeps
fixed is the stake slot of the lock address.

```
lock address = [ payment: Script(linear_vesting) | stake: Script(<deed name>) ]
                                                      ^ fixed for life by the library
lock datum   = { beneficiary: Script(deed_hash), locker, vesting, start, end, recovery }
deed_auth    : every lock spent here -> its stake slot names a deed -> that deed is spent here too
```

`Script(<deed name>)` has no script behind it, so the credential can never be delegated or used to
vote or to withdraw rewards. Anyone could register it with the legacy certificate, which needs no
witness, but that gives nothing. So nobody can stake or vote with ADA held in a Usance lock (U8).

### Why a shared credential alone is not enough (finding F1)

The library's `authorization.is_authorized` is satisfied by the presence of a withdrawal for a
script credential. One withdrawal of zero therefore authorizes every lock that names the credential
in the same transaction. If `deed_auth` only checked "some deed is present", the holder of any one
deed could drain every Usance lock. The per-lock binding in rule A1 closes this. `on-chain/lib/usance/naive.ak`
keeps the naive version as a test fixture so the drain is demonstrated and the fix is tested.

## 5. Data

```
DeedAction  = Issue { seed: OutputReference, lock_ix: Int } | Retire

Listing     = { seller: Credential, pay_to: Address, deed: ByteArray, price: Int }   -- lovelace
MarketAction = Buy | Cancel

UsanceTerms = { fee_bps: Int, fee_address: Address, paused: Bool,
                min_recovery_grace_ms: Int, max_assets: Int }
UsanceSettings = { terms: UsanceTerms }     -- one field, as the typed Settings validator requires
```

`VestingDatum` and `VestedAsset` are the library types and are not redefined.

## 6. Transactions

### 6.1 Issue

Mints one deed and creates the bound lock. No existing lock can become a deed: the library datum is
immutable, so deeds are issued for new locks.

| | |
|---|---|
| Inputs | The seed output, plus wallet inputs for the bundle and fees. |
| Reference inputs | The Settings output. |
| Mint | `+1` of `(deed_hash, deed_name)`. |
| Outputs | The lock at `lock_address(name)` with the inline `VestingDatum`; the deed to the issuer or a named recipient. |
| Validity | A finite upper bound. |

Validator rules (`deed`, mint, `Issue`):

- **I1** `seed` is spent in this transaction.
- **I2** Exactly one token is minted under the policy: name `deed_name(seed)`, quantity 1.
- **I3** Output `lock_ix` is at `Address(Script(vesting_hash), Some(Inline(Script(deed_name))))`.
- **I4** Its datum is inline, decodes as `VestingDatum`, and `beneficiary == Script(deed_hash)`.
- **I5** `start < end < recovery`, and `recovery >= max(end, upper_bound) + min_recovery_grace_ms`.
  The grace is measured from the later of the vesting end and the moment this transaction can last
  be included, so the lock can never be recoverable right after the deed is sold.
- **I6** `vesting` is non-empty, strictly ascending by `(policy, name)`, every `total > 0`, and its
  length is at most `max_assets`.
- **I7** The lock value holds at least every `total` listed, no unlisted non-ADA asset, and no
  reference script.
- **I8** Settings are not paused.
- **I9** Exactly one output of the transaction sits at that lock address.

### 6.2 List

Pays the deed to the `market` address with an inline `Listing` datum. No script runs. A listing the
seller writes wrongly can only hurt the seller, and `market` refuses anything that is not a real
deed on Buy (M1).

### 6.3 Buy

| | |
|---|---|
| Inputs | The listing, plus buyer wallet inputs. |
| Reference inputs | The Settings output. |
| Outputs | The tagged payment to `pay_to`; the tagged fee to `fee_address` when the fee is above zero; the deed to the buyer. |
| Redeemer | `Buy` |

- **M1** The spent listing holds exactly one `(deed_hash, listing.deed)`.
- **M2** Settings are not paused.
- **M3** `fee = price * fee_bps / 10000` (floored) and `fee_bps <= 500`.
- **M4** Outputs to `listing.pay_to` that carry the tag hold at least `price - fee` lovelace in
  total, plus `fee` when `fee_address` equals `pay_to`. The tag is an inline datum equal to the
  spent listing's `OutputReference`.
- **M5** When `fee > 0` and `fee_address != pay_to`, tagged outputs to `fee_address` hold at least `fee`.
- **M6** `price > 0`.
- **M7** The transaction has no withdrawal from `Script(deed_hash)`.

### 6.4 Cancel

- **C1** `authorization.is_authorized(listing.seller, extra_signatories, withdrawals)`.
- **M7** applies here too.
- Cancel works while paused, so a pause can never trap a deed.

### 6.5 Claim

Spends the lock with the library `Claim` redeemer, withdraws zero from `deed_auth`, spends the deed
from the holder and sends it straight back. The vested portion goes where the holder wants it.

Validator rules (`deed`, withdraw):

- **A1** For every input at `Script(vesting_hash)` whose inline datum has `beneficiary == Script(deed_hash)`:
  its stake credential is `Some(Inline(Script(n)))`, and the transaction spends another input, not at the
  vesting script, that holds `(deed_hash, n)` with quantity 1.
- **A2** The withdrawal amount is zero.

The library validator then applies its own rules unchanged: authorization (satisfied by the
withdrawal), `vested(now)`, continuation at the same full address with the same datum, clean
continuation.

### 6.6 Retire

Burns `-1` of `(deed_hash, name)`. Anyone holding a deed may burn it. The app offers it only when
every bound lock is fully claimed and warns otherwise.

### 6.7 Settings change

`proposeParts` writes the new terms as pending. `applyParts` makes them current once the
`apply_delay` has passed. The library enforces the delay. Publish handler: `deed` accepts
registration of its own credential and nothing else (`withdraw_zero.accept_registration`).

## 7. Invariants

| Id | Invariant |
|---|---|
| U1 | Only the current deed holder can claim a Usance lock. |
| U2 | One deed authorizes exactly one binding. Holding deed A never releases lock B. |
| U3 | Every Usance lock was valid at creation (I3 to I7) and cannot be recovered by the locker before the grace floor has passed since the deed could first exist. |
| U4 | A sale pays the seller at least `price - fee` and the fee address at least `fee`, or nothing moves. |
| U5 | One payment output cannot settle two listings. |
| U6 | Only the seller (by key or script credential) can cancel a listing. Cancel works while paused. |
| U7 | The vesting curve is the library's. No claim ever exceeds `vested(now)`. |
| U8 | Nobody can delegate or vote with ADA held in a Usance lock. |
| U9 | The fee is never above 5 percent. Pause blocks issue and buy, never cancel or claim. |

## 8. Threat model: the five attacker goals

The goals come from the onboarding course lecture "Detecting vulnerabilities".

| Goal | How it could be attempted | What stops it | Tests |
|---|---|---|---|
| Steal tokens | Claim a lock without its deed; claim lock B with deed A; drain two locks with one deed; pay the seller short; send the fee to the attacker; cancel another seller's listing | A1, M4, M5, C1, library `linear_vesting` | attacks 1 to 3, 8 to 11, 14 |
| Block others from their tokens | Issue a lock that cannot be claimed (short value, bad schedule); list and claim in one transaction so a listing can be stolen | I3 to I7, M7 | attacks 4 to 6, 15 |
| Halt the protocol | Grow a lock with dust tokens until a claim exceeds the limits | I6, I7, library clean continuation, `max_assets` | cost table, property tests |
| Block people from using the protocol | Pause that traps deeds; deregister the shared credential | Cancel works paused, `accept_registration` only | attacks 12, 13 |
| Slow the protocol down | Many assets per lock, many listings per batch | `max_assets`, tagged outputs checked by address first | cost table |

Time is read from the validity range lower bound by the library (library spec 5.2) and from the
upper bound for the issue floor (I5). Neither reads the wrong end of the window for its purpose:
claims use the lower bound so they can only release what has truly vested; the issue floor uses the
upper bound so the grace is measured from the latest moment the deed can come into existence.

## 9. Assumptions and out of scope

- The library and Usance are unaudited. The library is beta (v0.2.0).
- Existing key-beneficiary library locks cannot become deeds. Deeds are issued for new locks. An
  issuer integrates by calling `issueParts` where it now calls `lockParts`.
- No partial sale of one deed. The library keeps a lock whole across claims.
- The locker keeps the library's power to recover after `recovery_time`. A buyer must check the
  time left to `recovery_time` before paying; the app shows it on every deed and in every buy preview.
- A lock bound to a deed may be topped up by anyone creating more locks at the same address with
  `beneficiary = Script(deed_hash)`. Those are gifts to the holder. The deed page lists every bound lock.
- Settings are only as safe as their authority. The terms are bounded by validator rules: the fee
  cannot exceed 5 percent and a pause never traps a deed.
- A transaction that cancels one lock and claims another through `deed_auth` must hold the deed for
  both, because A1 looks at every Usance lock in the transaction.
