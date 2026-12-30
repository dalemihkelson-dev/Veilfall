# CHANGELOG.md

User-visible changes to Veilfall, newest first. Summarised from `git log` on `main`.

## Unreleased
- Combat: units ordered toward a war target advance and fight blocking enemies instead of cancelling with "no route"; a third-party unit can no longer shield an enemy city; rockets destroy only units of realms at war with the launcher.
- Hour of Choosing wars are logged in the war record, including betrayal. Highlights war totals follow the timeline; older replays still load.
- Scripted bots send the champion with the army, mix counter units, build and fire late-game rockets, and only pick valid crisis options. The viewer marks front-line clashes and shows readable stack counts.
- `tools/balance.js --realtime` runs the same bot-only report in real-time mode.
- Experimental war weariness rule (`warWeariness`, off by default; `tools/balance.js --war-weariness k`). Default matches and replays unchanged.
- Optional Golden Sun settlement art in the viewer: two population tiers, explicit per-player mapping (`--art`, or `#art=` for old replays), procedural cities kept as the fallback.
- Keep imported replays separate from live polling, reset timeline and transient effects on replay changes, and preserve native keyboard controls. Reject structurally incomplete replay files.
- `tools/balance.js`: free bot-only balance report (seat win rates, how games end, length, winning margins).

## 2026-12-04 to 2026-12-05
- Match loop moved into `src/match.js`; new `--bots-only` (refuse any non-bot seat) and `--no-save` flags; invariant and golden tests added (PR #2).
- Free bot-only smoke tests and a CI workflow (PR #1).

## Initial
- Veilfall: real-time and turn-based AI-vs-AI civilization game, live viewer and replay saving.
