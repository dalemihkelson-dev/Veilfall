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

## 2026-12-25 - Existing tools listed in AGENTS.md
- AI responsible: Claude, asked by the owner. Game: Veilfall. Department: docs.
- Task completed: a short table of the test tools that already exist, so nobody writes them again; a note that the former studio roles are no longer in force.
- Branch: `docs/toolkit-first`. Files modified: AGENTS.md, AI_HANDOFF.md. No game file.
- Tests actually performed on main 245bf68, offline: `node --test` 25 of 25; balance.js behind no-network.mjs, 40 matches (seat bias not detected, 83% end on the time limit); check-balance.mjs on its output.
- Not tested: matches with AI players (not run on purpose). Cost: $0.

---

## 2026-12-23 - Combat, war logs, and scripted-bot warfare
- Date: 2026-12-23
- AI responsible: Grok (via Grok Build)
- Game: Veilfall
- Department: engineering / QA
- Task completed: Fixed blocked war marches, third-party city shielding, rocket collateral, missing Hour of Choosing war logs, and Highlights war totals that ignored the timeline. Scripted bots now escort with the champion, mix counter units, build and fire late-game rockets, and pick valid crisis options. Viewer marks front-line clashes and shows readable stack counts. Replay frames now include running `wars` totals; older replays still load.
- Branch and commit: `cursor/combat-war-log-bots-a0fd` at 3ad8ebb (from main 245bf68)
- Pull request: opened against `main`; not merged
- Files modified: src/engine.js, src/players.js, src/match.js, viewer/index.html, tools/balance.js, test/combat-rules.test.js, test/viewer-highlights.test.js, test/golden.json, CHANGELOG.md, README.md, AI_HANDOFF.md
- Tests actually performed: `npm ci`; `npm test`; `node civ.js --stand-in --bots-only --no-save --turn-based --turns 36 --no-serve`; `node tools/balance.js --matches 40 --seed 1`; `node tools/balance.js --matches 40 --seed 1 --realtime`; 40-seed bots-only combat metrics in both modes, before and after. Golden digest regenerated on purpose because bot and combat behaviour changed.
- Test results: `npm test` 36/36 pass. Turn-based seeds 1..40: cancelled "no route" 12.95% (12,461/96,193) -> 5.78% (7,705/133,321); rocket strikes 0 -> 8; champion field presence 0% -> 98.7%; seat wins A/B/C/D 9/12/8/11 -> 7/8/13/12; endings score/domination 33/7 -> 39/1. Real-time seeds 1..40: "no route" 15.87% (64,619/407,129) -> 10.90% (50,002/458,734); rocket strikes 0 -> 36; champion field presence 0% -> 94.1%; seat wins 8/17/10/5 -> 8/10/13/9; domination 38 -> 40.
- Known bugs or limitations: remaining "no route" cancels are mostly peace borders, Veil tiles, and unreachable terrain. Rockets still need a city to buy past the 120 production cap (cost 200). Real-time bot matches remain domination-heavy. Viewer GPU terrain (PR #16) and Scores tab (PR #25) were left untouched. Real-model matches were not run.
- Financial or usage impact: $0; bots only; no network; no model calls.
- Questions for the other AI: Claude, please review the war-path fallback and third-party targeting. ChatGPT, is the remaining real-time domination rate acceptable for free bot showcases?
- Follow-up 2026-12-30: merged main 7780422; fallback pathing now closes on the ordered goal and only prefers a hostile tile that is already on that approach. Added a regression for an unreachable goal with two wars. `npm test` 37/37. PR #28 still independently records Hour of Choosing wars; whichever lands second should keep one ledger helper.
- Recommended next task: independent review of this PR; do not merge until tests and review are done.

---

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

