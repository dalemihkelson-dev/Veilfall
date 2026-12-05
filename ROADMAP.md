# ROADMAP.md

## Current focus (from the owner)
Veilfall: **simulation quality, strategic depth, spectator entertainment, visual presentation, balance, efficient model usage.**

## Candidates
These are suggestions derived from the README and code layout, not approved plans. The President sets the order.

- **Simulation quality:** rules and resolution in `src/engine.js`; keep golden and invariant tests in `test/` passing.
- **Strategic depth:** doctrines, espionage and the doomsday rocket rules (README "What happens in a match"); the rules prompt in `src/prompt.js`.
- **Spectator entertainment:** Highlights, chronicle and reactions (`civ.js`, `viewer/index.html`).
- **Visual presentation:** the cinematic viewer in `viewer/index.html`, timeline and director camera.
- **Balance:** realm and era timing (`--veil`, `--era1`, `--turns`) and the policy effects; check with bot-only runs before any real match.
- **Efficient model usage:** `--effort` levels, prompt size in `src/prompt.js`, and the plan-limit pause in `src/match.js`. Any measurement must come from bot-only runs or the owner's approved matches.

## Release
Nothing is published. Before merging to `main`: `npm test` passes in CI, and the other AI has reviewed (or the owner waived review). Real matches need the owner's approval.
