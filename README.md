# Usance

[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Cardano Preprod](https://img.shields.io/badge/Cardano-Preprod-2f6bff.svg)](https://usance-green.vercel.app)
[![Aiken v1.1.24](https://img.shields.io/badge/Aiken-v1.1.24-6d28d9.svg)](https://aiken-lang.org)
[![MeshJS](https://img.shields.io/badge/MeshJS-2.0-0033ad.svg)](https://meshjs.dev)
[![Contracts Library](https://img.shields.io/badge/IOG-Contracts%20Library-0033ad.svg)](https://github.com/input-output-hk/contracts-library)
[![Yaci DevKit](https://img.shields.io/badge/Yaci-DevKit-0e7490.svg)](https://devkit.yaci.xyz)
[![Attacks refused on chain](https://img.shields.io/badge/attacks%20refused-15%2F15-16a34a.svg)](EVIDENCE.md)
[![Aiken checks](https://img.shields.io/badge/aiken%20checks-890%20passing-16a34a.svg)](spec/usance.md)
[![Live app](https://img.shields.io/badge/live%20app-usance--green.vercel.app-0a1a5c.svg)](https://usance-green.vercel.app)

<p align="center"><img src="docs/screens/home-desktop.png" alt="Usance landing page" width="900"></p>

**Sell your vesting without unlocking it.**

Tomás builds for a Cardano project and is paid 120,000 tokens that vest over twelve months. His landlord wants a deposit on Friday. Today his only way out is a stranger on Telegram and an escrow he has to trust. With Usance his vesting lock becomes a deed. He lists it, a buyer pays ADA in one transaction, and the tokens keep vesting, now to the buyer. Nobody had to trust anybody, and the lock was never opened early.

Tomás is an illustrative example. The sources behind the problem are in [EVIDENCE.md](EVIDENCE.md).

| | |
|---|---|
| Demo video (2:50) | https://youtu.be/AOd1vgFhnrY |
| Live app, Cardano preprod, no extension needed | https://usance-green.vercel.app |
| Team | Kinnoski ([0xkinno](https://github.com/0xkinno)), solo builder |
| Specification | [spec/usance.md](spec/usance.md) |
| Pitch with the profit case | [pitch/usance-pitch.pdf](pitch/usance-pitch.pdf) |
| Ten minute path for judges | [JUDGE.md](JUDGE.md) |
| Risks and findings | [RISK.md](RISK.md), [FINDINGS.md](FINDINGS.md) |

## Demo video

Watch the 2:50 demo: https://youtu.be/AOd1vgFhnrY

## See it

All four screens below are the live app on preprod, captured at the same size.

| Board | Deed |
|---|---|
| ![Board](docs/screens/board.png) | ![Deed](docs/screens/deed.png) |

| Review before signing | Proof |
|---|---|
| ![Buy review](docs/screens/buy.png) | ![Proof](docs/screens/proof.png) |

## The idea in one breath

A vesting lock pays one named beneficiary. That is right for payroll and grants, and wrong for the person who needs the money before the schedule ends, because the claim is a name in a datum, not something anyone can hold or sell.

In the Contracts Library a lock belongs to a credential, and a credential can be a script. Usance writes a deed token's name into the one field of the lock address the library never lets anyone change, and makes the deed script the beneficiary. Whoever holds the deed owns the stream. The library's own vesting validator, compiled and unchanged, still releases every token on its original curve.

1. **The deed.** A token. Its holder is the beneficiary of exactly one vesting lock.
2. **The sale.** List the deed at a price. A buyer pays the seller and the fee in one transaction, each payment tagged with the listing it settles, or nothing moves. There is no escrow agent.
3. **The schedule never breaks.** The project's promise to its community holds, because nobody can claim early.

## What is true

| What is true | Source |
|---|---|
| Token unlocks are tracked and watched as market events, which is why holders of locked allocations know exactly what they are owed and when | [Tokenomist](https://tokenomist.ai) |
| Streams can already be wrapped as transferable NFTs on other chains, so the demand for a tradable claim is not new | [Sablier documentation](https://docs.sablier.com) |
| Token lockups as NFTs exist on other chains for the same reason | [Hedgey](https://hedgey.finance) |
| The organisers list secondary markets for vault positions as an open space, with the advice to remove a middleman that takes a cut or holds the keys | [What to build](https://developers.cardano.org/docs/developers/onboarding/what-to-build/overview/) |
| The library's vesting script pays one beneficiary credential and checks a script credential by a zero withdrawal | [contracts-library](https://github.com/input-output-hk/contracts-library) |

## Try it in two minutes

1. Open the app and choose **Connect wallet**, then **Test wallet in this browser**. A throwaway key is made in your browser. A CIP-30 wallet on Preprod works too, and a mainnet wallet is refused.
2. Open **Get started** and ask for test ADA. The faucet sends 100 ADA and 5,000 tWAGE.
3. Open a deed on the **Board**. Read the vesting curve, then **Buy this deed**. Before anything is signed you see what leaves your wallet, what arrives, the network fee and the rule that will judge it.
4. Open **Issue** and press **Quick deed (10 minutes)**, or open a deed you hold and **Claim** what has vested.
5. Open **Proof** and click any refused attack. The ledger ran the scripts, recorded the failure and took only the collateral.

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

```mermaid
sequenceDiagram
  participant Is as Issuer
  participant D as deed
  participant V as library vesting
  participant M as market
  participant Bu as Buyer
  Is->>D: mint deed, create lock (one transaction)
  D->>V: lock holds the tokens, beneficiary = deed script
  Is->>M: list deed at a price
  Bu->>M: pay seller and fee, outputs tagged with the listing
  M->>Bu: deed released in the same transaction
  Bu->>D: claim: zero withdrawal plus the deed as an input
  D->>V: vesting releases what has vested, lock continues
```

The binding between a deed and its lock:

```
lock address = vesting_script_hash + stake slot [ Script(deed_name) ]
deed_name    = blake2b_224( cbor( seed_out_ref ) )      one seed, one name, ever
beneficiary  = Script(deed_policy_id)                   the deed script itself
deed script hash = deed policy id = beneficiary credential
```

### The rule nobody can bend

The library checks a script beneficiary only by the presence of that script's zero withdrawal. If every lock names the same deed script, one deed would satisfy that check for every lock in a transaction. Usance ties each lock to its own deed: the deed script's withdraw handler looks at every Usance lock being spent and requires the matching deed among the inputs. We wrote this down as finding F1 before writing any validator and kept a deliberately naive fixture that the tests show can be drained, so the fix is shown to be the thing that closes the hole. See [spec section 4](spec/usance.md).

## Security

Nine invariants (U1 to U9, in the spec). The five attacker goals from the onboarding course, and what stops each:

| Goal | Attempt | Stopped by |
|---|---|---|
| Steal tokens | claim without the deed, claim lock B with deed A, drain two locks with one deed, underpay the seller, send the fee elsewhere, reuse one payment for two sales | A1, M4, M5, tagged outputs, library vesting |
| Block others from their tokens | issue a lock that cannot be claimed, issue a lock the issuer can recover at once, buy a deed in the same transaction as a claim | I3 to I7, M7 |
| Halt the protocol | grow a lock until a claim exceeds the limits | asset cap, clean continuation |
| Block people from using it | trap deeds with a pause, deregister the shared credential | cancel works while paused, publish accepts registration only |
| Slow the protocol down | many assets per lock, many listings per batch | asset cap, cost table |

### Every attack, refused on preprod

Each row is a real transaction on preprod, sent with the failed-script flag. The same attacks run in Aiken and on the devnet, and the catalog is `off-chain/src/attacks.ts`.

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
| buy-while-paused | M2 | Buy a listed deed while the protocol is paused | [9d39669b85](https://preprod.cexplorer.io/tx/9d39669b85ce09548a9482cf0ff0322d4431987fb0c28f2f0f7972cc695d61ec) |
| issue-while-paused | I8 | Issue a new deed while the protocol is paused | [dffe53be85](https://preprod.cexplorer.io/tx/dffe53be850fb571e9956d2656da90d7e2d549d37ce2afcd54e67d8524bc63f8) |

### Governance on preprod

Terms live in one Settings UTxO that only the protocol key can change, in two steps: propose, then apply. On preprod the fee went from 100 to 80 basis points ([8b63cce324](https://preprod.cexplorer.io/tx/8b63cce324195892c1ed5715ef3e674ef3f69f890b7f3d159389de2da87a4e64), [54dfbb927f](https://preprod.cexplorer.io/tx/54dfbb927fa77f144436615ced13b1f6cf56e1acb27a3322f29da6dffc4eb6e2)). The protocol was then paused ([722bdc3546](https://preprod.cexplorer.io/tx/722bdc35462ccff16717b87ba9832bfe9fef46fd7f542d50caac5bb538291014), [4c5c9cb595](https://preprod.cexplorer.io/tx/4c5c9cb59543cf992bed787dade884888575e081c15b671073491751bef7014d)). While paused, a buy and a new issue were refused (the last two rows above), and a seller could still cancel ([ec0857897c](https://preprod.cexplorer.io/tx/ec0857897c77ae249dbe58786ec3125ba800b10be27e812c63bd85854bf73b11)). It was unpaused ([bf78f0c231](https://preprod.cexplorer.io/tx/bf78f0c2312bebc169a8bb6407d98afceffe92d89050ecf13901b5efa9e94e93), [e022d2cae3](https://preprod.cexplorer.io/tx/e022d2cae37b16c2e6cf3a581751ffa65b1f7dfd60deafd6e2e138eaf362507e)). The preprod Settings instance has a zero apply delay so this fits in a demo; mainnet should set a real delay.

## Measured

| Check | Result |
|---|---|
| Aiken unit and property tests | 890 checks, 0 failures (`just test`) |
| Devnet scenario | deploy, issue, list, buy, cancel, batch buy, claim, pause, unpause, retire, then every attack (`off-chain/src/usance.integration.test.ts`) |
| Preprod attacks refused | 15 of 15 recorded on chain |
| Mutation check | 8 of 8 deliberate rule breaks caught (`bash scripts/mutate.sh`) |
| Browser runs | a mock CIP-30 wallet on preprod: faucet, buy, claim 234 tWAGE, relist, with every transaction hash in [deployments/preprod-browser-run.json](deployments/preprod-browser-run.json) (`frontend/e2e/preprod-run.cjs`) |
| Cross-language vector | the deed name of one fixed seed is asserted in Aiken and in TypeScript |

### Cost of each action on preprod

Fees in ADA, execution units against the per transaction limit, size in bytes. The worst single transaction uses 1.92% of the memory limit and 1.29% of the step limit. All 12 honest transactions together paid 3.627 ADA in fees.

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
| Composition test | the deed and the library's vesting validator run together in one transaction | `off-chain/src/usance.integration.test.ts` |
| Aiken v1.1.24 and aiken-lang/fuzz | validators, property tests | `on-chain/` |
| MeshJS 2 | transaction building, local script evaluation, CIP-30 wallets | `off-chain/`, `frontend/` |
| Demeter | chain reads and transaction relay for the app, through a server function that keeps the key off the browser | `frontend/relay/relay.ts`, `frontend/api/` |
| Yaci DevKit | local devnet for the end-to-end test | `devnet/` |

## What we found building it

[FINDINGS.md](FINDINGS.md) records each finding with the question we asked before building and what we found.

- **F1** One shared script credential authorizes every lock. Fixed by the per-lock binding.
- **F6** The library's "recover after the end" rule alone does not protect a buyer: a lock can be issued and recovered at once. Fixed by requiring recovery at least a grace after both the end and the transaction's upper bound.
- **F7** The typed Settings validator accepts one constructor field, so Usance wraps its terms in one record.
- **F8** A payment that carries a tag datum cannot be smaller than the ledger's minimum output. The fee is rounded up to that floor at the buyer's cost, and when seller and fee address are the same the market counts both payments together.

## Judging criteria

| Criterion (the organisers' words) | Where to look |
|---|---|
| Technical execution: architecture, code quality and engineering | [spec/usance.md](spec/usance.md), `on-chain/lib/usance/`, the measured and cost tables above |
| Innovation: how new the idea is, and how well it applies in the real world | the deed binding above, the live board with a token stream sold at a discount |
| Completion: is the project complete? | live app, `just build`, `just test`, the devnet scenario, the preprod run |
| Security: is the protocol secure? | invariants, 15 attacks refused on chain, mutation check, [RISK.md](RISK.md) |
| Tools: does the protocol use cardano-init and ContractsLibrary correctly? | tools table above, first commit |

## Hackathon requirements

| Requirement | Evidence |
|---|---|
| First commit generated by cardano-init | commit [dad7885](https://github.com/0xkinno/usance/commit/dad78856660907224c7bec53756601bdafe57af9), 12 Dec 2026, unchanged scaffold |
| ContractsLibrary used | `on-chain/aiken.toml`, `off-chain/src/deeds.ts`, `off-chain/src/settings.ts` |
| `just build` and `just test` pass, devnet end to end included | root `Justfile`, CI in `.github/workflows` |
| Validators on preprod, addresses and policy ids | the next section |
| Frontend with one command, `.env.example`, provider key accepted | `just frontend`, [frontend/.env.example](frontend/.env.example) |
| README with team, overview, addresses | this file |
| Pitch PDF with the profit case | [pitch/usance-pitch.pdf](pitch/usance-pitch.pdf) |

## Deployed on preprod

| Item | Value |
|---|---|
| Deed script hash = deed policy id = beneficiary credential | `64489fbac4dbdb3346ab507d110f02e4b9184cae5b45fc947d9b5741` |
| Market address | [addr_test1wzuufkqcuhvqua...](https://preprod.cexplorer.io/address/addr_test1wzuufkqcuhvquazvphaycp2nj0dzj2j62hlcvfyrndn38fg54dnqy) |
| Settings policy | `e80730005b013bf1dd4049eef48e2eb310d1a53730850c53a99f3402` |
| Demo token tWAGE, policy id | `3aaeae504980ca1309b4038d76eb9fe7f8b1b224be4641024ec2c5aa` ([d35fd070c6](https://preprod.cexplorer.io/tx/d35fd070c63cb5ba8615585cdfa040de8168b9ceeb5795a9f626ef55d0e40d63)) |
| Settings launch | [f015fdd8eb](https://preprod.cexplorer.io/tx/f015fdd8eb3cd025df65f50a7641c46ca2d54a2c9cd8ce9913a407008761c4dd) |
| Deed script registration | [8d2b3d3813](https://preprod.cexplorer.io/tx/8d2b3d381323ba5c4985589e51153c6d21abe323bcd09606c5c78bd60ae41a0e) |
| Settings changes | fee [54dfbb927f](https://preprod.cexplorer.io/tx/54dfbb927fa77f144436615ced13b1f6cf56e1acb27a3322f29da6dffc4eb6e2), pause [4c5c9cb595](https://preprod.cexplorer.io/tx/4c5c9cb59543cf992bed787dade884888575e081c15b671073491751bef7014d), unpause [e022d2cae3](https://preprod.cexplorer.io/tx/e022d2cae37b16c2e6cf3a581751ffa65b1f7dfd60deafd6e2e138eaf362507e) |
| Live app | https://usance-green.vercel.app |

The live board holds deeds on tWAGE and ADA schedules that run past the judging window, in [deployments/preprod-live.json](deployments/preprod-live.json). tWAGE is a test token minted by the project key; its reference price in the app is a stated demo value, not a market quote.

## Run it

```bash
just build      # builds the blueprint, then the off-chain library
just test       # Aiken checks, then off-chain tests
just frontend   # the web app on your machine, against preprod
```

The app reads the chain through a relay. Set one of these in `frontend/.env` (copy [frontend/.env.example](frontend/.env.example)), or set nothing and it reads public Koios:

- `DEMETER_BLOCKFROST_URL` and `DEMETER_API_KEY`, your Demeter Blockfrost port and its key (the relay sends the key as the `dmtr-api-key` header and never exposes it to the browser)
- `BLOCKFROST_PROJECT_ID`, a Blockfrost preprod key

The devnet scenario needs Yaci DevKit:

```bash
just -f devnet/Justfile dev          # in one terminal
cd off-chain && npx vitest run src/usance.integration.test.ts
```

Preprod runs, with funded wallets in `off-chain/.env.local` (`MNEMONIC`, `MNEMONIC_B`): `seed-preprod`, `seed-live` and `seed-settings` in `off-chain/src/cli.ts`.

## What mainnet needs

An independent audit of the validators and of the library. A longer recovery grace and a real Settings apply delay. Monitoring of the Settings authority, held by a multi-signature or DAO credential rather than one key. Production hosting for the transaction relay.

## Built during the hackathon and taken from the starter

| Built during the hackathon | Taken from the starter |
|---|---|
| `deed` and `market` validators and every rule in `on-chain/lib/usance/` | the project layout, `just` files and CI shape from cardano-init |
| the off-chain client, transaction parts, attack catalog, CLI | `off-chain/src/node.ts` helpers (environment, provider, wait loops), adapted |
| the web app in `frontend/`, the relay, the wallet menu, the vesting chart | the Settings launch and propose/apply pattern in `off-chain/src/settings.ts`, adapted |
| spec, risk notes, findings, evidence | the devnet component in `devnet/` |

## Business model

A fee of up to 5 percent on each sale, set in Settings and paid to the fee address in the same transaction as the sale. Issuers can offer holders an exit without a middleman, and every lock the library creates can become a deed. The pitch has the numbers.

## Licence

Apache-2.0
