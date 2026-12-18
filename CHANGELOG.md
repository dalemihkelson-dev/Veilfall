# CHANGELOG.md

User-visible changes to Veilfall, newest first. Summarised from `git log` on `main`.

## Unreleased
- `node civ.js` starts four local scripted bots and makes no paid model call. `--rulers free` adds four personality voices on that same free path. An 80-turn free-ruler sample splits near evenly; a 40-turn sample with the Veil at turn 25 still favors the human seat. A broken peace or alliance promise is not offered again. `npm test` refuses any paid or remote model call. Paid seats remain available only with an explicit `--players` list.
- Opt-in `--rulers local`: OpenAI-compatible loopback adapter (Ollama or llama.cpp). Remote URLs are refused. No new dependency, and no fallback to a paid API.
- Experimental war weariness rule (`warWeariness`, off by default; `tools/balance.js --war-weariness k`). Default matches and replays unchanged.
- Optional Golden Sun settlement art in the viewer: two population tiers, explicit per-player mapping (`--art`, or `#art=` for old replays), procedural cities kept as the fallback.
- Keep imported replays separate from live polling, reset timeline and transient effects on replay changes, and preserve native keyboard controls. Reject structurally incomplete replay files.
- `tools/balance.js`: free bot-only balance report (seat win rates, how games end, length, winning margins).

## 2026-12-04 to 2026-12-05
- Match loop moved into `src/match.js`; new `--bots-only` (refuse any non-bot seat) and `--no-save` flags; invariant and golden tests added (PR #2).
- Free bot-only smoke tests and a CI workflow (PR #1).

## Initial
- Veilfall: real-time and turn-based AI-vs-AI civilization game, live viewer and replay saving.
