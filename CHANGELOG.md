# CHANGELOG.md

User-visible changes to Veilfall, newest first. Summarised from `git log` on `main`.

## Unreleased
- GPU terrain in the viewer (studio-gfx kit, WebGL2): lit relief with soft sun shadows, snowy peaks, animated water with shore foam and caustics, drifting cloud shadows, bloom and AgX tonemapping. Opt-in for now with `#gfx=on` (`#gfx=force` also allows software renderers, for testing); otherwise, with no WebGL2 or on software renderers the Canvas2D map draws.
- Experimental war weariness rule (`warWeariness`, off by default; `tools/balance.js --war-weariness k`). Default matches and replays unchanged.
- Optional Golden Sun settlement art in the viewer: two population tiers, explicit per-player mapping (`--art`, or `#art=` for old replays), procedural cities kept as the fallback.
- Keep imported replays separate from live polling, reset timeline and transient effects on replay changes, and preserve native keyboard controls. Reject structurally incomplete replay files.
- `tools/balance.js`: free bot-only balance report (seat win rates, how games end, length, winning margins).

## 2026-12-04 to 2026-12-05
- Match loop moved into `src/match.js`; new `--bots-only` (refuse any non-bot seat) and `--no-save` flags; invariant and golden tests added (PR #2).
- Free bot-only smoke tests and a CI workflow (PR #1).

## Initial
- Veilfall: real-time and turn-based AI-vs-AI civilization game, live viewer and replay saving.
