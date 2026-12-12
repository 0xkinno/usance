# Usance interface design

A deed is a paper instrument, so the interface reads like one: warm paper, dark ink, one green accent, serif headings and a plain sans for the working text. Hashes and amounts are set in a mono face so a person can compare them.

## Tokens

| Token | Value | Use |
|---|---|---|
| paper | #F6F2E9 | page |
| card | #FDFBF6 | panels |
| ink | #15140F | text |
| muted | #6A6558 | secondary text |
| line | #DAD3C2 | borders |
| accent | #1D5C48 | actions, the vested bar |
| accent-soft | #DCEBE3 | accent backgrounds |
| warn | #9A3B26 | refusals, recovery risk |

## Type

Instrument Serif for headings, Satoshi for text, Geist Mono for hashes and numbers. Body 16px, line height 1.55. Headings are large and tight. No emoji, no icons that carry meaning alone.

## Layout

One column up to 1080px. The nav is a thin ruled bar. Every deed is a card with a schedule bar (vested, claimable, remaining) and the two dates a buyer must read: the end of vesting and the recovery time. The recovery time is always shown in the warn colour with its plain meaning: the locker can take back the remainder after this moment.

## States

Every action shows what will happen before the wallet signs: the lines of the transaction in plain words, then the fee. A refusal is shown as a refusal, with the rule that stopped it. Loading is a quiet ruled line, never a spinner on a blank page.

## Accessibility

Contrast of ink on paper is above 14:1, accent on paper above 7:1. Every control is a native element with a visible focus ring. The layout holds from 360px wide.
