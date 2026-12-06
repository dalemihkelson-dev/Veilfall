# CHANGELOG.md

User-visible changes to Veilfall, newest first. Summarised from `git log` on `main`.

## Unreleased
- Experimental war weariness, still off by default: when it is on, rulers see their own weariness (and rivals' after the Veil) plus a short rules note, and scripted bots weigh it when choosing war and peace. Default matches and replays unchanged.
- `tools/balance.js` also reports how many wars were fought, how many ended in peace with both sides alive, and the median war length.
- Optional Golden Sun settlement art in the viewer: two population tiers, explicit per-player mapping (`--art`, or `#art=` for old replays), procedural cities kept as the fallback.
- Keep imported replays separate from live polling, reset timeline and transient effects on replay changes, and preserve native keyboard controls. Reject structurally incomplete replay files.
- `tools/balance.js`: free bot-only balance report (seat win rates, how games end, length, winning margins).

## 2026-12-04 to 2026-12-05
- Match loop moved into `src/match.js`; new `--bots-only` (refuse any non-bot seat) and `--no-save` flags; invariant and golden tests added (PR #2).
- Free bot-only smoke tests and a CI workflow (PR #1).

## Initial
- Veilfall: real-time and turn-based AI-vs-AI civilization game, live viewer and replay saving.
