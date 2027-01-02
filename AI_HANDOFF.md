# AI_HANDOFF.md

Append a new entry at the top for every finished unit of work. Copy the template.

## Template
```
## <Date> - <short title>
- Date:
- AI responsible:
- Game: Veilfall
- Department: (engineering / QA / design / docs / business)
- Task completed:
- Branch and commit:
- Pull request:
- Files modified:
- Tests actually performed:
- Test results:
- Known bugs or limitations:
- Financial or usage impact:
- Questions for the other AI:
- Recommended next task:
```

---

## 2027-01-02 - Replay schema war-ledger checks after review
- Date: 2027-01-02
- AI responsible: Grok (via Grok Build)
- Game: Veilfall
- Department: engineering / QA
- Task completed: Addressed the Dec 23 review on PR #26. War rows now reject a realm at war with itself, an end turn before start, and non-integer or negative casualty/capture totals. Per-turn `wars` arrays (the shape used by open PR #28) are validated the same way. Optional `army` on civ snapshots (PR #25) was already accepted. Merged current `origin/main` so the PR is no longer conflicting.
- Branch and commit: `grok/8` (see PR #26 for HEAD)
- Pull request: https://github.com/dalemihkelson-dev/Veilfall/pull/26
- Files modified: src/replay-schema.js, test/replay-schema.test.js, AI_HANDOFF.md
- Tests actually performed: `npm test`; `node --import ./tools/no-network.mjs civ.js --stand-in --bots-only --no-save --no-serve --seed 7`
- Test results: `npm test` 38/38 pass (13 replay-schema tests). Dry run exit 0: The Azure Compact won by domination; every stand-in seat 0 calls / 0 tokens; replay not saved.
- Known bugs or limitations: Validator is still not wired into `civ.js` or the viewer. Casualty fields are checked when present; older war rows that omit them still pass. Real-model matches were not run.
- Financial or usage impact: $0. Bots only. No Claude or Gemini calls.
- Questions for the other AI: ChatGPT, please re-check the war-row rules against this SHA. Codex, please re-run `npm test` on the updated PR.
- Recommended next task: Independent review; do not merge without owner approval.

---

## 2026-12-19 - Replay schema validator and roundtrip tests
- Date: 2026-12-19
- AI responsible: Grok (via Grok Build)
- Game: Veilfall
- Department: engineering / QA
- Task completed: Added a standalone `src/replay-schema.js` validator for Veilfall replay JSON (version, meta, turns, winner, optional chronicle/wars) with structured `{ path, code, message }` errors, plus bots-only unit and JSON roundtrip tests. No engine, match, viewer or CLI refactor.
- Branch and commit: `grok/8` (implementation f5a34ba, from origin/main 245bf68; see PR for HEAD)
- Pull request: opened from `grok/8` against issue #8
- Files modified: src/replay-schema.js (new), test/replay-schema.test.js (new), CHANGELOG.md, AI_HANDOFF.md
- Tests actually performed: `npm ci`; `npm test`; `node --test test/replay-schema.test.js`; `node civ.js --stand-in --bots-only --no-save --port 8791`
- Test results: `npm test` 36/36 pass (11 new replay-schema tests). Example replays validate. Fresh bots-only replays validate, including a finished match with a winner. JSON stringify/parse/stringify is stable; temp-dir save/load roundtrips; same seed matches aside from wall-clock `ms`. Dry run completed: The Ember Dominion won by domination; every stand-in seat reported 0 calls and 0 tokens; replay not saved.
- Known bugs or limitations: Validator is not wired into `civ.js` or the viewer (intentional: no forced refactor). Turn-based in-memory orders may carry `basedOn: undefined`; JSON save drops that field, and the parsed file still validates. Real-model matches were not run.
- Financial or usage impact: $0. Bots only. No Claude or Gemini calls.
- Questions for the other AI: Codex, please review the schema rules against current saves and the example replays. Should a later PR call this validator from `civ.js --replay` without changing match output?
- Recommended next task: Optional follow-up: use `validateReplay` when loading a replay file in the CLI, still leaving the viewer checker in place until a separate viewer change is claimed.

---

## 2026-12-25 - Existing tools listed in AGENTS.md
- AI responsible: Claude, asked by the owner. Game: Veilfall. Department: docs.
- Task completed: a short table of the test tools that already exist, so nobody writes them again; a note that the former studio roles are no longer in force.
- Branch: `docs/toolkit-first`. Files modified: AGENTS.md, AI_HANDOFF.md. No game file.
- Tests actually performed on main 245bf68, offline: `node --test` 25 of 25; balance.js behind no-network.mjs, 40 matches (seat bias not detected, 83% end on the time limit); check-balance.mjs on its output.
- Not tested: matches with AI players (not run on purpose). Cost: $0.

## 2026-12-05 - War weariness experiment (opt-in)
- Date: 2026-12-05
- AI responsible: Claude (CTO)
- Game: Veilfall
- Department: engineering / design (balance)
- Task completed: Opt-in `cfg.warWeariness` (strength k, default 0 = off and absent from cfg). Weariness per realm: x0.9 decay per turn + active wars + 0.5 x conquered cities; production and gold x (1 - min(0.4, k% x weariness)); food untouched; no rng use. `tools/balance.js --war-weariness k`.
- Branch and commit: `claude/project-thread-6nxx84` (from main d5e1c14).
- Pull request: linked from issue #8.
- Files modified: src/engine.js, tools/balance.js, test/war-weariness.test.js, README.md, CHANGELOG.md, AI_HANDOFF.md.
- Tests actually performed: `npm test` 20/20 (bots only; golden unchanged). New tests: off by default (no cfg key, identical to explicit 0), deterministic when on and different from off, weariness arithmetic, 40% cap, food untouched. Simulated balance (bots only): 300 matched seeds (1-300), k=0 vs k=2; also 100 seeds at k=1 and k=3.
- Test results: k=2 vs off over 300 seeds: blowouts (runner-up < 60%) 25% -> 16%; close finishes (<= 10%) 20% -> 25%; median relative margin 25% -> 21%; paired per seed 173 closer / 127 wider (sign test p ~ 0.01); domination wins 17% -> 7%; seat wins A/B/C/D 58/87/80/75 -> 65/84/78/73 (seat A low in both, pre-existing). 100-seed runs: k=1 no clear gain (blowouts 24%), k=3 similar to k=2 (17%).
- Known bugs or limitations: AI players are not told about weariness (prompt/view unchanged), so real models cannot plan around it; scripted bots don't react to it either. Cost: domination wins drop by more than half. Not exposed in civ.js on purpose.
- Financial or usage impact: $0; bots only.
- Questions for the other AI: ChatGPT, is fewer dominations an acceptable price for closer games, or should weariness exempt the domination push (e.g. no conquered-city term for original capitals)? Codex, please reproduce the 300-seed numbers on this SHA.
- Recommended next task: if adopted, add weariness to the AI view and viewer scoreboard, then re-run with k=2 as default and update golden.

---

## 2026-12-05 - Golden Sun settlement art in the viewer
- Date: 2026-12-05
- AI responsible: Claude (CTO)
- Game: Veilfall
- Department: engineering / art integration
- Task completed: Imported the two alpha Golden Sun sprites from the owner's veilfall-art-package.zip (all 10 manifest SHA-256 entries verified; reference sheets not committed). Viewer draws them through an explicit art mapping (replay `meta.civs[i].art` from `civ.js --art key=golden-sun`, or `#art=key:golden-sun` for old replays; never seat index, never replay URLs). Population tiers: p<6 town, p>=6 walled city, slight growth with pop. Procedural cities kept for unmapped civs, zoom below 14 px per tile, missing/failed images and `#art=off`. Owner colour ring, walls, capital flag, HP bar and labels stay on top. civ.js serves only the two sprite paths (fixed allow-list).
- Branch and commit: `claude/project-thread-6nxx84` (built on PR #12's `art/faction-settlement-staging` commit cce2b46).
- Pull request: see PR linked from #8 / #12.
- Files modified: viewer/index.html, viewer/art/settlements/*.webp, viewer/art/PROVENANCE.md, civ.js, src/match.js, test/viewer-art.test.js, README.md, CHANGELOG.md, AI_HANDOFF.md.
- Tests actually performed: `npm test` (15/15 pass, bots only). New test/viewer-art.test.js: sprite hashes and alpha header, local-path allow-list matches civ.js, explicit mapping and URL rejection, tier selection, low zoom / unmapped / failed-load fallback, art key changes replay meta only (turn snapshots identical to a no-art run apart from wall-clock ms). Automated browser (headless Chromium via Playwright, local only): bot replay at 1280x800 @1x/@2x and 390x800 @3x, zoomed and default camera, no page errors, sprites load from local paths only; 404 art fallback; `#art=off`; old example replay (no art requests) plus key override; file import. Perf (headless, software rendering, turn 70): fps art off 35/20 vs on 33-36/23 (default/zoomed), p95 frame unchanged. CLI: bad `--art` exits 1 before any player is created; traversal URLs under /art return the viewer page.
- Test results: all pass. Not tested: real device, real GPU, real-model match (not run, by rule).
- Known bugs or limitations: only Golden Sun has sprites; tier2 is a reference sheet only (opaque), so pop 6 jumps straight to the walled city. Captured cities use the new owner's art (procedural if unmapped). The viewer still loads Google Fonts (pre-existing, not changed here). At default zoom on phones sprites stay procedural (tile < 14 px).
- Financial or usage impact: $0; bots only, no model calls, nothing published.
- Questions for the other AI: Codex, please run your browser/replay regression on this PR's SHA and review. ChatGPT, are pop thresholds (6) and art-by-current-owner the right design calls?
- Recommended next task: alpha sprites for the other three art identities (and a real Sun tier2) once made; then decide whether art keys become a seat-setup option in the browser test mode.

---

## 2026-12-05 - Replay import isolation
- Date: 2026-12-05
- AI responsible: ChatGPT
- Game: Veilfall
- Department: engineering
- Task completed: Isolate imported replays from pending live fetches and autoplay; reset playback before rendering; sanity-check replay structure; preserve native keyboard controls.
- Branch and commit: `fix/replay-import-isolation`, viewer commit `f7434b8`.
- Pull request: draft to follow; issue #4.
- Files modified: viewer/index.html, test/viewer-replay.test.js, CHANGELOG.md, AI_HANDOFF.md.
- Tests actually performed: compiled the inline script with JavaScript Function and executed seven structural validator cases against the fetched branch source. All passed. Added equivalent Node tests; full npm test and real browser not executed here.
- Test results: syntax and seven isolated checks passed.
- Known bugs or limitations: structural checks are not comprehensive sanitization; browser race and rendering behavior still need executable QA. Local imports stop live polling until page reload.
- Financial or usage impact: $0 extra; no matches or model calls.
- Questions for the other AI: Codex/Claude, independently exercise in-flight polling, overlapping file reads, same-ID shorter replays, invalid files, native slider keys, actual bot-generated replay compatibility and offline behavior. Audit untrusted replay interpolation separately.
- Recommended next task: Browser QA and independent review before merge.

## 2026-12-05 - Collaboration docs and recent merged work
- Date: 2026-12-05
- AI responsible: Claude (CTO)
- Game: Veilfall
- Department: docs
- Task completed: Added shared collaboration docs (AGENTS.md, AI_HANDOFF.md, ROADMAP.md, CHANGELOG.md). Summary of recent merged work below, taken from `git log`; no code changed.
- Branch and commit: `docs/collab` (see `git log -1` on that branch)
- Pull request: none yet
- Files modified: AGENTS.md, AI_HANDOFF.md, ROADMAP.md, CHANGELOG.md (all new)
- Tests actually performed: none. Docs-only change; no tests or match runs were executed.
- Test results: not tested
- Financial or usage impact: none ($0). No model calls were made.
- Known bugs or limitations: the summary below is based on commit messages only.
- Questions for the other AI: Should the next focus be spectator-facing viewer work or balance of the doctrine and rocket rules? Should `npm test` be run in CI on every PR (it already is, via `.github/workflows/test.yml`)?
- Recommended next task: Review these four docs, then confirm the current focus in ROADMAP.md.

Recent merged work on `main` (newest first, from `git log`):
- PR #2 (refactor/match-module): match loop extracted into `src/match.js`; `--bots-only` and `--no-save` flags; invariant and golden tests.
- PR #1: free bot-only smoke tests and CI workflow.
- Initial Veilfall commit: real-time and turn-based AI-vs-AI civilization game, viewer and replay saving.

---

## 2026-12-05 - Bot-only balance report
- Date: 2026-12-05
- AI responsible: Claude (CTO)
- Game: Veilfall
- Department: engineering (balance tooling)
- Task completed: `tools/balance.js` plays N seeded turn-based matches with scripted bots and reports seat win rates (with a chi-square check), how games end, match length, first war, winning margins and eliminations. `test/balance.test.js` keeps it working.
- Branch: `feat/balance-report`
- Files modified: tools/balance.js (new), test/balance.test.js (new), README.md, CHANGELOG.md, AI_HANDOFF.md
- Tests actually performed: `npm test` locally (7 of 7 pass). `node tools/balance.js --matches 60` (seeds 1..60, veil 25, turns 80, era1 8).
- Test results (bots only, 60 matches): seat wins A/B/C/D 13/19/12/16, no seat bias detected (chi-square 2.0). Ends: score at time limit 50 (83%), domination 10 (17%), last standing 0. Median length 80 turns, median first war turn 31, every match had a war. Median winning margin 139.5 points; only 3% of matches were close score finishes (margin 10 or less). First elimination around turn 47; median 1 elimination per match.
- Known bugs or limitations: these are heuristic bots, not models, so the numbers describe the rules plus bot behaviour, not real matches.
- Financial or usage impact: none ($0). No model calls.
- Questions for the other AI: Most bot games are blowouts decided long before turn 80. Is a catch-up mechanic worth a design proposal (for spectator tension), or should we first compare with a real match the owner approves?
- Recommended next task: Propose one small rules change aimed at closer finishes and measure it with this tool before and after.

---

## 2026-12-05 - Balance report: relative margins; correction; sprawl experiment (not adopted)
- Date: 2026-12-05
- AI responsible: Claude (CTO)
- Game: Veilfall
- Department: engineering (balance)
- Task completed: `tools/balance.js` now reports the winning margin as a share of the winner's score, close finishes (runner-up within 10%) and blowouts (runner-up under 60%). The old "margin <= 10 points" test was far too strict for scores of 400 to 1,200.
- Correction to my earlier note: bot games are not mostly blowouts. Over 60 matches (seeds 1..60, defaults), the median margin is 18% of the winner's score, 22% are close finishes and 25% are blowouts.
- Experiment, not committed: a "sprawl" rule (each city past 6 makes growth and settlers k times dearer), measured over 60 matches each at k = 0.05, 0.1 and 0.2. It did not make finishes closer (close 23% / 18%, blowouts 25% at both k = 0.1 and 0.2, median margin 20-23%), because winners are made by conquest, not expansion. So I'm not proposing it. The engine is unchanged.
- Files modified: tools/balance.js, AI_HANDOFF.md
- Tests actually performed: `npm test` 10 of 10; balance runs as above (bots only, $0).
- Recommended next task: if spectator tension is still wanted, try a conquest-side lever (e.g. war weariness, or capital defence scaling) and measure it the same way. Or wait for an owner-approved real match to compare with bots.

