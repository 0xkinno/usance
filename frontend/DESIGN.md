# Usance interface design

A deed is a signed instrument, so the interface reads like a well made financial product: deep Cardano blue, glass panels with a lit top edge, one cyan highlight, and amber reserved for risk. The hero is an isometric SVG of a deed token above a stack of vesting plates, linked to a lock and a buyer, and it sits behind the headline rather than beside it.

## Tokens

| Token | Value | Use |
|---|---|---|
| bg | #030D3A | page |
| panel | blue glass gradient | cards |
| ink | #F3F8FF | text |
| soft | #C3D6FF | body text on dark |
| muted | #8EA6E6 | secondary text |
| blue | #2F6BFF | actions |
| cyan | #7FE3FF | highlights, vested bar |
| warn | #FFBE6B | recovery risk, refusals |

## Type

Bricolage Grotesque for headings, Manrope for text, JetBrains Mono for hashes and amounts. Body 16px, line height 1.6.

## Layout

One column up to 1160px. A sticky blurred nav, a hero panel with a stats strip, then lustre cards whose highlight follows the pointer. Every deed shows its schedule bar and the two dates a buyer must read, with the recovery time in amber and its plain meaning.

## States

Every action shows what will happen before signing. A refusal is shown as a refusal, with the rule that stopped it. Motion is slow and stops under prefers-reduced-motion.

## Accessibility

Text contrast on the dark panels is above 7:1. Controls are native elements with a visible focus ring. The layout holds from 360px wide.
