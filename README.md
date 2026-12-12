# Usance

<p align="center"><img src="docs/screens/home-desktop.png" alt="Usance landing page" width="900"></p>


**Sell the claim on a vesting lock.**

Usance turns a Contracts Library vesting lock into a deed. The holder of the deed claims what has vested. Sell the deed and the buyer takes over the claim, on chain, on the original schedule. The seller is paid today and the lock is never unlocked early.

| | |
|---|---|
| Live app (preprod, no extension needed) | https://usance-green.vercel.app |
| Start in two minutes | https://usance-green.vercel.app/#/start |
| Spec | [spec/usance.md](spec/usance.md) |
| Risk notes | [RISK.md](RISK.md) |
| Findings | [FINDINGS.md](FINDINGS.md) |
| Pitch | [pitch/usance-pitch.pdf](pitch/usance-pitch.pdf) |
| Judge guide | [JUDGE.md](JUDGE.md) |
| Team | Kinnoski ([0xkinno](https://github.com/0xkinno)), solo builder |

## Screens

| Board | Deed |
|---|---|
| ![Board](docs/screens/board.png) | ![Deed](docs/screens/deed.png) |

| Buy preview | Proof |
|---|---|
| ![Buy](docs/screens/buy.png) | ![Proof](docs/screens/proof.png) |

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

### Every attack, refused on preprod

Each row is a real transaction on preprod, sent with the failed-script flag. The ledger ran the scripts, recorded the refusal and took only the collateral.

| Attack | Rule | What it tries | Transaction |
|---|---|---|---|
| claim-without-deed | A1 | Claim another holder's lock without holding its deed | [d95c40b183](https://preprod.cexplorer.io/tx/d95c40b183ef9fa1ee074d098c77a2563d73aeee25f0a9fdd190217b8bfa632e) |
| claim-b-with-deed-a | A1 | Hold deed A and claim lock B | [f8c111d68d](https://preprod.cexplorer.io/tx/f8c111d68dd477710833eeebb51087365f23a9d473b62f5b1e614f1f37a5224c) |
| drain-two-locks-one-deed | A1 | Claim your own lock and another lock under one deed | [3a6eabbaff](https://preprod.cexplorer.io/tx/3a6eabbaff290d9ba0706498d8b651787bbfa3ab338db6770471e9811afdc458) |
| buy-fee-to-attacker | M5 | Buy a deed and send the fee to yourself | [8c7daf8d54](https://preprod.cexplorer.io/tx/8c7daf8d5450a845f04bd2a7c6a592c76e0fe3dcc4e8c27cfc53cfb4909cebfd) |
| buy-untagged-payment | M4 | Buy a deed with payments that carry no tag | [ce1b645ce9](https://preprod.cexplorer.io/tx/ce1b645ce97d8ef6f888f4486964368a6d9402ae3e77d0477236b90ea40a43ec) |
| buy-two-with-one-payment | M4 (tagged outputs) | Buy two deeds and pay once, tagged for the first | [38406ed454](https://preprod.cexplorer.io/tx/38406ed4548c935e7a19dc90408a2df69d92b44e9ce0d272fb8da599cd06dae2) |
| buy-with-deed-claim | M7 | Buy a deed and withdraw from the deed script in the same transaction | [279ba05311](https://preprod.cexplorer.io/tx/279ba05311c3605e163da5c78b2e71bdcfe0ad4b85c4083031791bc3c2ae25cd) |
| issue-short-lock | I7 | Issue a deed whose lock holds less than its schedule promises | [78fe5190c4](https://preprod.cexplorer.io/tx/78fe5190c4bce7c39a5a2dba5fe14a9b333f91095af5d24b056095d29c546b87) |
| issue-unbound-lock | I3 | Issue a deed but put the lock at an address with no deed name | [f800fce0e5](https://preprod.cexplorer.io/tx/f800fce0e543c4e8b81d0348a7468b9d3afae39b724fdf55f6bbf72081f2db5f) |
| issue-key-beneficiary | I4 | Issue a deed whose lock pays a key, not the deed | [11fbf92c7d](https://preprod.cexplorer.io/tx/11fbf92c7d6f05c525f7387f5a0c5583c4f6d6d4cc1c6a048d86b055b032b7c4) |
| issue-recovery-inside-grace | I5 | Issue a deed the locker can recover from before the grace has passed | [980c307b33](https://preprod.cexplorer.io/tx/980c307b338601b2301e121726243968ba936b0fb4be11138f9e50f105660ca9) |
| deregister-shared-credential | publish handler | Deregister the deed script so no lock can ever be claimed | [36faa30dad](https://preprod.cexplorer.io/tx/36faa30dad1b635c08abe5bb8bac7959490ac1e3f158814f58ad02ee1292d4de) |
| buy-underpay-seller | M4 | Buy a deed and pay the seller one lovelace short | [73b9228284](https://preprod.cexplorer.io/tx/73b92282848edda55f96dc9922419a44243b81dcf1a584aab65cb041b9c8f2e2) |

## Measured

| Check | Result |
|---|---|
| Aiken unit and property tests | 890 checks (unit and property tests), 0 failures (`just test`) |
| Devnet scenario | deploy, issue, list, buy, cancel, batch buy, claim, pause, unpause, retire, then every attack |
| Preprod attacks refused | 13 of 13 recorded on chain |
| Live browser run | burner wallet, funding, issue, buy, all through the UI (`frontend/e2e/run.cjs`) |
| Mutation check | 8 of 8 deliberate rule breaks are caught by the tests (`bash scripts/mutate.sh`) |
| Cross-language vector | the deed name of one fixed seed is asserted in Aiken and in TypeScript |

### Cost of each action on preprod

Fees in ADA, execution units against the per transaction limit, size in bytes. The worst single transaction uses 1.92% of the memory limit and 1.29% of the step limit.

| Action | Fee | Memory | Steps | Size |
|---|---|---|---|---|
| launch settings | 0.315 | 122,737 (0.7%) | 44,845,068 (0.45%) | 3,382 |
| register deed script | 0.360 | 19,849 (0.11%) | 5,053,712 (0.05%) | 4,609 |
| issue | 0.401 | 313,811 (1.79%) | 117,889,951 (1.18%) | 4,969 |
| issue | 0.405 | 313,811 (1.79%) | 117,889,951 (1.18%) | 5,064 |
| issue | 0.408 | 313,811 (1.79%) | 117,889,951 (1.18%) | 5,126 |
| issue | 0.410 | 313,811 (1.79%) | 117,889,951 (1.18%) | 5,188 |
| list | 0.183 | 0 (0%) | 0 (0%) | 618 |
| list | 0.181 | 0 (0%) | 0 (0%) | 587 |
| list | 0.180 | 0 (0%) | 0 (0%) | 556 |
| buy | 0.300 | 208,025 (1.19%) | 78,989,658 (0.79%) | 2,891 |
| claim | 0.486 | 336,575 (1.92%) | 129,430,013 (1.29%) | 6,856 |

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

## Deployed on preprod

| Item | Value |
|---|---|
| Deed script hash | `64489fbac4dbdb3346ab507d110f02e4b9184cae5b45fc947d9b5741` |
| Market address | [addr_test1wzuufkqcuhvqua...](https://preprod.cexplorer.io/address/addr_test1wzuufkqcuhvquazvphaycp2nj0dzj2j62hlcvfyrndn38fg54dnqy) |
| Settings policy | `e80730005b013bf1dd4049eef48e2eb310d1a53730850c53a99f3402` |
| Settings launch | [f015fdd8eb](https://preprod.cexplorer.io/tx/f015fdd8eb3cd025df65f50a7641c46ca2d54a2c9cd8ce9913a407008761c4dd) |
| Deed script registration | [8d2b3d3813](https://preprod.cexplorer.io/tx/8d2b3d381323ba5c4985589e51153c6d21abe323bcd09606c5c78bd60ae41a0e) |
| Live app | https://usance-green.vercel.app |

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
