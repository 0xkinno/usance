# Usance

**Sell the claim on a vesting lock.**

Usance turns a Contracts Library vesting lock into a deed. The holder of the deed claims what has vested. Sell the deed and the buyer takes over the claim, on chain, on the original schedule. The seller is paid today and the lock is never unlocked early.

| | |
|---|---|
| Live app (preprod, no extension needed) | https://usance-green.vercel.app |
| Start in two minutes | https://usance-green.vercel.app/#/start |
| Spec | [spec/usance.md](spec/usance.md) |
| Risk notes | [RISK.md](RISK.md) |
| Findings | [FINDINGS.md](FINDINGS.md) |
| Team | Kinnoski ([0xkinno](https://github.com/0xkinno)), solo builder |

## The problem

A vesting lock pays one named beneficiary. That is the right shape for a payroll or a grant, and the wrong one for the person who needs the money before the schedule ends. They cannot sell the claim, because the claim is a name in a datum, not a thing anyone can hold.

| What is true | Source |
|---|---|
| The library's linear vesting script pays one beneficiary credential and checks it by signature or by a script's zero withdrawal | [contracts-library vesting spec](https://github.com/input-output-hk/contracts-library) |
| A script credential can be the beneficiary, so the claim can follow a token | same |
| The library keeps the full lock address fixed across partial claims | same |

## What Usance does

1. **Issue.** One transaction mints a deed and creates its lock. The lock's beneficiary is the deed script and its address carries the deed's name in the stake slot.
2. **Sell.** List the deed at a price. A buyer pays the seller and the fee in one transaction, each payment tagged with the listing it settles, or nothing moves.
3. **Claim.** The holder includes the deed and the deed script approves with a zero withdrawal. The library releases the vested part on its own curve.

## Try it in two minutes

1. Open the app and choose **Get started**. A burner wallet is made in your browser.
2. Ask for test ADA from the app or the public preprod faucet.
3. **Issue** a deed that vests 20 ADA over 15 minutes, or open the **Board** and buy one.
4. Open a deed you hold and **Claim** what has vested. Open a deed you do not hold and look at what the chain refuses on the **Proof** page.

## How it works

```mermaid
flowchart LR
  I[Issuer wallet] -- Issue: mint deed and lock --> V[(Library linear_vesting<br/>stake slot = deed name)]
  I -- deed --> H[Holder wallet]
  H -- List --> M[market]
  B[Buyer wallet] -- Buy: pay seller and fee, tagged --> M
  M -- deed --> B
  B -- Claim: withdraw 0 from deed and spend deed --> V
  S[(Library Settings<br/>fee, pause, recovery grace)] -. reference input .-> M
  S -. reference input .-> P[deed mint]
```

The binding between a deed and its lock:

```
lock address = vesting_script_hash + stake slot [ Script(deed_name) ]
deed_name    = blake2b_224( cbor( seed_out_ref ) )      one seed, one name, ever
beneficiary  = Script(deed_policy_id)                   the deed script itself
```

### The rule nobody can bend

The library checks a script beneficiary only by the presence of that script's zero withdrawal. If every lock names the same deed script, one deed would satisfy that check for every lock in the transaction. Usance therefore ties each lock to its own deed. The deed script's withdraw handler looks at every Usance lock being spent and requires the matching deed among the inputs. We wrote this down as finding F1 before writing any validator and kept a deliberately naive fixture that the tests show can be drained, so the fix is shown to be the thing that closes the hole. See [spec section 4](spec/usance.md).

## Security

Nine invariants (U1 to U9, in the spec). The five attacker goals from the onboarding course, and what stops each:

| Goal | Attempt | Stopped by |
|---|---|---|
| Steal tokens | claim without the deed, claim lock B with deed A, drain two locks with one deed, underpay the seller, send the fee elsewhere, reuse one payment for two sales | A1, M4, M5, tagged outputs, library vesting |
| Block others from their tokens | issue a lock that cannot be claimed, issue a lock the issuer can recover at once, buy a deed in the same transaction as a claim | I3 to I7, M7 |
| Halt the protocol | grow a lock until a claim exceeds the limits | asset cap, clean continuation |
| Block people from using it | trap deeds with a pause, deregister the shared credential | cancel works while paused, publish accepts registration only |
| Slow the protocol down | many assets per lock, many listings per batch | asset cap, cost table |

The same attacks are in `off-chain/src/attacks.ts`. On the local devnet each is built against the real scripts, evaluated, shown refused, and rejected by the node. The preprod run sends them with the failed-script flag, so the ledger records the failure and takes only the collateral. The records are in `deployments/`.

## Measured

| Check | Result |
|---|---|
| Aiken unit and property tests | 104 tests, 890 checks, 0 failures (run `just test`) |
| Off-chain unit tests | offline: binding vector, codecs, script derivation, Settings datum |
| Devnet scenario | deploy, issue three deeds, list, single buy, cancel, batch buy of two, claim as the new holder, pause, unpause, retire, then every attack |
| Cross-language vector | deed name of one fixed seed is asserted in Aiken and in TypeScript |

## Contracts Library and cardano-init

| Tool | Used for | Where |
|---|---|---|
| cardano-init | project scaffold, `just` orchestration, CI shape | first commit |
| contracts-library-aiken 0.2.0 | vesting types and rules, authorization, Settings reader, zero-withdrawal helpers | `on-chain/aiken.toml`, `on-chain/lib/usance/` |
| @contracts-library/meshjs 0.2.0 | vesting claim parts, Settings launch, propose and apply | `off-chain/src/deeds.ts`, `off-chain/src/settings.ts` |
| Aiken v1.1.24 and aiken-lang/fuzz | validators, property tests | `on-chain/` |
| MeshJS 2 | transaction building, local script evaluation | `off-chain/` |
| Yaci DevKit | local devnet for the end-to-end test | `devnet/` |

## What we found building it

[FINDINGS.md](FINDINGS.md) records each finding with the question we asked before building and what we found.

- **F1** One shared script credential authorizes every lock. Fixed by the per-lock binding.
- **F6** The library's "recover after the end" rule alone does not protect a buyer: a lock can be issued and recovered at once. Fixed by requiring recovery at least a grace after both the end and the transaction's upper bound.
- **F7** The typed Settings validator accepts one constructor field, so Usance wraps its terms in one record.
- **F8** A payment that carries a tag datum cannot be smaller than the ledger's minimum output. The fee is rounded up to that floor at the buyer's cost.

## Run it

```bash
just build   # builds the blueprint, then the off-chain library
just test    # Aiken checks, then off-chain tests
```

The devnet scenario needs Yaci DevKit:

```bash
just -f devnet/Justfile dev          # in one terminal
cd off-chain && npx vitest run src/usance.integration.test.ts
```

Preprod, with two funded wallets in `off-chain/.env.local` (`MNEMONIC`, `MNEMONIC_B`):

```bash
cd off-chain && npx tsx src/cli.ts seed-preprod
```

The chain connection falls back to the public Koios endpoint when `INDEXER_URL` and `DEMETER_API_KEY` are blank. See [off-chain/.env.example](off-chain/.env.example).

## What mainnet needs

An independent audit of the validators and of the library. A longer recovery grace, set in Settings, for real value. Monitoring of the Settings authority. Fee and pause authority held by a multi-signature or DAO credential rather than one key. Production hosting for the transaction relay.

## Built during the hackathon and taken from the starter

| Built during the hackathon | Taken from the starter |
|---|---|
| `deed` and `market` validators and every rule in `on-chain/lib/usance/` | the project layout, `just` files and CI shape from cardano-init |
| the off-chain client, transaction parts, attack catalog, CLI | `off-chain/src/node.ts` helpers (environment, provider, wait loops), adapted |
| the web app in `frontend/` | the Settings launch and propose/apply pattern in `off-chain/src/settings.ts`, adapted |
| spec, risk notes, findings | the devnet component in `devnet/` |

## Business model

A fee of up to 5 percent on each sale, set in Settings and paid to the fee address in the same transaction as the sale.

## Licence

Apache-2.0
