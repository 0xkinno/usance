# Risk

What Usance bounds, what it leaves to the parties, and what changes on mainnet.

## Bounded by the validators

| Risk | Bound | Where |
|---|---|---|
| Fee taken from a sale | At most 5 percent whatever Settings say. The default is 1 percent. | `market` M3 |
| Rounding | The fee is floored, so the seller is paid up: `price - fee` is never short by rounding. | `market` M3, M4 |
| Issuer takes the tokens back after selling the deed | Recovery time must be at least the grace floor after the later of the vesting end and the issue transaction's upper bound. | `deed` I5 |
| Lock too large to claim | At most `max_assets` assets per lock (4 on preprod). | `deed` I6 |
| Lock that cannot be claimed | Checked at creation: value covers every total, schedule ordered, bundle ascending. | `deed` I3 to I7 |
| Deed stuck by a pause | Cancel and claim never read the pause flag. | `market`, library |

## Left to the parties

- **What the issuer can do.** Recover what is left only after `recovery_time`, never before. It
  cannot change the schedule, redirect a claim or take vested tokens early.
- **What a buyer must check.** The time left to `recovery_time`. After it, the issuer may recover
  everything left, vested or not. The app shows this on the deed and in the buy preview.
- **Value of the token.** Usance prices a claim on a schedule. It does not judge the token.
- **Sale price.** A listing is a price set by the seller. There is no oracle.

## Parameters

| Parameter | Preprod | Mainnet plan |
|---|---|---|
| `fee_bps` | 100 (1 percent) | 100, validator cap 500 |
| `min_recovery_grace_ms` | 10 minutes, so live demos work | 30 days |
| `max_assets` | 4 | 4, raise only with measured costs |
| Settings `apply_delay` | short, to show a real change | days, published in advance |

## Not audited

The library is beta (v0.2.0) and Usance is unaudited. Mainnet needs an independent audit first.
