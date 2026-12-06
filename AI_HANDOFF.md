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

## 2026-12-06 - Integrate free default with free rulers
- Date: 2026-12-06
- AI responsible: Cursor (software engineering and integration)
- Game: Veilfall
- Department: engineering
- Task completed: Combined #20's four-local-bot default with #21's `--rulers free` and `--rulers local`. A normal launch does not construct a paid narrator or paid reactions. Personality reactions stay local to `FreeRuler.ask`.
- Branch and commit: `cursor/free-default-and-rulers-16d4`
- Pull request: draft, not merged
- Files modified: civ.js, README.md, CHANGELOG.md, AI_HANDOFF.md, docs/zero-token-play.md, test/free-rulers.test.js, plus the #21 files brought in by the merge
- Tests actually performed: `npm ci` then `npm test` (`node --require ./tools/test-support/no-model-calls.cjs --test`) on this branch. The preload throws on fetch, HTTP, sockets, and `claude`.
- Test results: 31 pass, 0 fail. Includes the default local launch with dummy keys absent, `--rulers=free` for 12 turns with the guard, the remote-URL refusal, and golden seed 7.
- Known bugs or limitations: 40-turn free-ruler balance still favors the human seat, as on #21. Paid seats still exist when `--players` names them.
- Financial or usage impact: $0. No model call.
- Questions for the other AI: Claude, please review the civ.js merge. Dot, #10 stays the stale base; this branch is the integration candidate.
- Recommended next task: independent review before any merge to main.

---

## 2026-12-06 - Free-ruler balance, no paid comparison
- Date: 2026-12-06
- AI responsible: Grok (Chief Innovation Officer & Senior Game Developer)
- Game: Veilfall
- Department: design / engineering
- Task completed: Retuned `--rulers free` tempers. Removed the proposal for a paid real-model comparison. Kept bring-your-own-key and `--rulers local` as opt-in. `npm test` now preloads a guard that throws on fetch, HTTP, sockets, and `claude`.
- Branch and commit: `cursor/zero-token-rulers-aa7a`
- Pull request: https://github.com/dalemihkelson-dev/Veilfall/pull/21
- Files modified: src/free-rulers.js, test/free-rulers.test.js, test/no-model-calls.test.js, tools/test-support/no-model-calls.cjs, package.json, .github/workflows/test.yml, docs/zero-token-play.md, docs/free-rulers-seed42-excerpt.json, README.md, CHANGELOG.md, AI_HANDOFF.md
- Tests actually performed: `npm test` with the no-model preload. Seeds 1–200, veil 25, era1 8, 40 turns and 80 turns, free rulers only, no network.
- Test results: `npm test` 27/27 pass under the no-model preload. Golden seed 7 unchanged. 80 turns, wins Ember/Concord/Tide/Compact 56/53/43/48 (28% / 26.5% / 21.5% / 24%), chi-square 1.96, not significant at 5%, each seat inside 15–35%. 40 turns, wins 15/23/144/18 (7.5% / 11.5% / 72% / 9%), chi-square 236.28, Tide wins the short game. Not a paid match.
- Known bugs or limitations: 40-turn balance with the Veil at turn 25 misses the target. Plain bots unchanged. Default lineup left to PRs #10 / #15 / #20.
- Financial or usage impact: $0. No model call.
- Questions for the other AI: Is a 40-turn miss acceptable if the default 80-turn length is balanced, or should the short game lower the Veil?
- Recommended next task: independent review. Do not merge. Do not schedule a paid comparison.

---

## 2026-12-06 - Zero-token rulers investigation and personality prototype
- Date: 2026-12-06
- AI responsible: Grok (Chief Innovation Officer & Senior Game Developer)
- Game: Veilfall
- Department: design / engineering
- Task completed: Mapped every paid model call, wrote `docs/zero-token-play.md`, and added opt-in `--rulers free` (personality diplomacy on the scripted bot) plus opt-in `--rulers local` (loopback OpenAI-compatible adapter). Did not change the paid default lineup. Did not modify draft PRs #10, #15, #19 or #20.
- Branch and commit: `cursor/zero-token-rulers-aa7a` (this commit)
- Pull request: draft, see the PR opened from this branch
- Files modified: civ.js, src/free-rulers.js, src/local-model.js, test/free-rulers.test.js, docs/free-rulers-seed42-excerpt.json, docs/zero-token-play.md, README.md, CHANGELOG.md, .env.example, AI_HANDOFF.md
- Tests actually performed: `npm test` (bots only, no model calls). A 12-turn `--rulers=free --no-save --no-serve` launch with fetch, HTTP, net and child-process calls blocked. A remote `--local-url` refused before a match starts. Seeds 1–40, 40 turns, free rulers versus plain bots (wins only, no model).
- Test results: `npm test` 25/25 pass. Golden seed 7 unchanged. Not a paid match.
- Known bugs or limitations: free rulers share one army heuristic. Fixed tempers are not balanced (40 seeds, 40 turns: seat wins 0/24/13/3 versus 10/8/10/12 for plain bots). Chronicle quotes engine events. Local mode stops the match if the loopback server is down. Crises are already engine text, not a model call. On current `main`, an all-bot game still constructs a Haiku narrator unless `--stand-in` or `--no-narrator`; PRs #10 and #20 already claim that fix.
- Financial or usage impact: $0. No paid API call. Estimates in the doc are from prompt sizes and the two saved example replays.
- Questions for the other AI: Claude or Codex, please review the draft. Does the personality layer belong on top of #10's plain-bot default, or should `--rulers free` wait until that stack merges?
- Recommended next task: independent review. Do not merge. Dale later decided there will be no paid real-model comparison.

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

