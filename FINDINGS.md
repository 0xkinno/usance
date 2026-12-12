# Findings

Questions are written down here before any code runs against them, so a result cannot be
bent to fit. Each one gets its answer, including the negative ones, in the "Result" line.

| Id | Question asked before building | Result |
|---|---|---|
| F1 | Does one shared script credential, checked only for "some deed is present", authorize many locks at once? | Yes. The naive handler in `on-chain/lib/usance/naive.ak` lets one deed release two locks (test `naive_handler_lets_one_deed_drain_two_locks`). The per-lock binding in the real handler refuses it, and the devnet attack suite shows the same refusal against the compiled scripts. |
| F2 | Does the library lock builder accept a stake credential on the lock address, and does the library keep it on every partial claim? | pending |
| F3 | Is the default minimum ADA of `claimParts` enough for a continuation that holds tokens? | pending |
| F4 | How long does a Settings change take on preprod from proposal to apply? | pending |
| F5 | How do Demeter and Koios compare on read latency for the app? | pending |
| F6 | Is the library's rule "recovery after end" enough to protect a buyer of a deed? | No. A lock can be issued with a recovery time that has already passed. Usance requires recovery at least `min_recovery_grace_ms` after both the end and the transaction's upper bound. The devnet attack `issue-recovery-inside-grace` is refused. |
| F7 | Does the typed Settings validator accept a multi-field terms record? | No. It needs a single-field constructor, so Usance wraps its terms in one `UsanceSettings` record. Launch and read-back work on the devnet. |
| F8 | Can a sale pay a fee smaller than the ledger minimum as its own output? | No. A payment that carries a tag datum has a minimum of about 1.18 ADA, so a smaller fee cannot be a separate output. The client rounds each tagged payment up to 1.25 ADA and the market only requires "at least" the fee, so the buyer covers the difference. Verified on the devnet. |
