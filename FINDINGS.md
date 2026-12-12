# Findings

Questions are written down here before any code runs against them, so a result cannot be
bent to fit. Each one gets its answer, including the negative ones, in the "Result" line.

| Id | Question asked before building | Result |
|---|---|---|
| F1 | Does one shared script credential, checked only for "some deed is present", authorize many locks at once? | pending |
| F2 | Does the library lock builder accept a stake credential on the lock address, and does the library keep it on every partial claim? | pending |
| F3 | Is the default minimum ADA of `claimParts` enough for a continuation that holds tokens? | pending |
| F4 | How long does a Settings change take on preprod from proposal to apply? | pending |
| F5 | How do Demeter and Koios compare on read latency for the app? | pending |
| F6 | Is the library's rule "recovery after end" enough to protect a buyer of a deed? | pending (suspected: no, an issuer can pick a recovery time that has already passed) |
| F7 | Does the typed Settings validator accept a multi-field terms record? | pending (suspected: no, it needs one field) |
