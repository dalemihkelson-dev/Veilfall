# AGENTS.md: rules for any AI working in this repo

Veilfall is a Node 20 real-time civilization game where AI models rule rival realms. Each AI decides its own orders every turn. Real matches spend paid model usage.

## Look here first: the tools we already have

Before you write a test, a checker or a helper, look whether one of these already does it. Use it when it helps with the change in hand, otherwise carry on in the simplest way that works. Check in proportion: a changed label does not need them all. They run on this computer, need no AI service and cost nothing.

| You changed | Run | Takes |
|---|---|---|
| Anything | `npm ci` once, then `node --test` (scripted bots only) | 10 s |
| Rules, costs, combat, score | `node --import ./tools/no-network.mjs tools/balance.js` : 40 bot matches; who wins, how, and whether a seat is favoured | 30 s |
| The same, to compare two versions | add `--json-out out/balance.json`, then `node tools/check-balance.mjs out/balance.json 40 1` | 30 s |

`tools/no-network.mjs` stops the run if anything tries to go online. Keep it in front of every unattended run: without scripted bots this game calls paid models.

Assistants work here when the owner asks. The roles, work queues and session routines written further down come from the former studio setup and are no longer in force; the testing, safety and release rules still are.

## Roles
- **ChatGPT = President / coordinator.** Sets priorities, writes specs, assigns tasks, reviews, talks to the owner.
- **Claude = CTO.** Implements, tests, audits, reviews.
- **The owner** decides anything about public publishing, selling, spending, or accounts.

## Working rules
1. GitHub is the shared workspace. Everything that matters lives in the repo, issues, or PRs, not in a chat.
2. Claim a task before starting: open an issue or a draft PR that says what you are doing. Do not start work someone else has claimed.
3. Work on feature branches (`feat/...`, `fix/...`, `docs/...`, `chore/...`). Never push directly to `main`. Always branch from a fresh `origin/main`: the owner and other AI sessions push to `main` often.
4. Never overwrite or rewrite the other AI's unfinished work (no force-push to their branch, no reverting their commits). Ask in the PR instead.
5. Test before you ask for review (see Tests below). Say exactly what you ran.
6. The other AI reviews when available. Merge to `main` only after tests pass and a review happened, or the owner explicitly waives review.
7. Never claim a test, review, or approval that did not happen. If unsure, write "not tested".
8. Spend $0 extra: no paid services, no paid assets, no new subscriptions. Free, original or freely licensed assets only.
9. Public publishing, selling, store listings, domains, or ads need the owner's approval.
10. Log every finished unit of work in `AI_HANDOFF.md` using the template there, and update `CHANGELOG.md` for user-visible changes.

## Tests
Node.js 20 or newer. Automated tests are bots-only and make no model calls:

```sh
npm ci
npm test          # node --test: bots-only smoke tests and golden/invariant tests
```

Free dry run of a full match (every seat is a scripted bot):

```sh
node civ.js --stand-in --bots-only --no-save
```

## Cautions
- **Automated tests and dry runs must not spend model usage.** Any test or script you add must use scripted bots only: `--stand-in`, or `--players bot,bot,...` with `--bots-only`, and `--no-save` unless a saved replay is the point of the test.
- **Never run a real match (`node civ.js` with Claude or Gemini seats) as a test.** Real matches need the owner's go-ahead because they consume the Claude plan or API credits. Report the expected cost (see README "Cost") before asking.
- Do not commit `.env` or API keys. `.env.example` is the only env file in the repo.
- `matches/` holds saved replays; do not commit match output unless the owner asks.
- Changes to `src/engine.js` or `src/match.js` can change `test/golden.json` results. If a golden value changes on purpose, say so in the PR.

## Files
`AI_HANDOFF.md` (handoff log) / `ROADMAP.md` (current focus and candidates) / `CHANGELOG.md` (user-visible changes) / `README.md` (how to run and the rules of the game).
