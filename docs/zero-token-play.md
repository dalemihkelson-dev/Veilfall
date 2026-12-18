# Zero-token play

Investigation of every place a Veilfall match calls a paid model, and a design for normal play that does not require one. No paid API call was made for this note. Figures below are labeled **measured**, **observed** (already stored in a saved replay), or **estimate**.

Dale's decision on 6 Dec 2026: Veilfall must cost nothing in normal play, and there will be no paid real-model comparison. A player may still opt in with their own API key or a local model. Tests, CI, and balance runs must not call a paid or remote model. `npm test` preloads `tools/test-support/no-model-calls.cjs`, which throws if a test reaches fetch, HTTP, a socket, or the `claude` program.

## Relation to open work

Read on 2026-12-06, before this branch:

| PR | What it already does | What it does not do |
|---|---|---|
| [#10](https://github.com/dalemihkelson-dev/Veilfall/pull/10) draft | Changes the CLI default from `opus,sonnet,haiku,gemini` to four scripted bots. An all-bot match does not construct the Haiku narrator, and it turns reactions off. | Distinct voices. A local model. A cost map. |
| [#15](https://github.com/dalemihkelson-dev/Veilfall/pull/15) draft, stacked on #10 | Final standings in the terminal, and a distinct letter when two seats share a preset. | Ruler text. |
| [#20](https://github.com/dalemihkelson-dev/Veilfall/pull/20) draft, stacked on #10, updated 16:50 UTC | Rebases that free default onto current `main` and replaces the source-text check with a launch test that blocks network and process calls. The PR says plainly that bot dialogue stays the shared script. | Personality copy. A local adapter. |
| [#19](https://github.com/dalemihkelson-dev/Veilfall/pull/19) draft | Shows war weariness to rulers when that experiment is on. | This cost question. This branch does not edit `src/prompt.js` or `BotPlayer.decide`. |

This integration branch takes the plain-bot default from #20 and the personality layer from #21. `node civ.js` is four local bots. `--rulers free` is the $0 personality match. `--rulers local` is the opt-in loopback model. Paid seats stay available only with an explicit `--players` list.

## Recommendation

Normal play should cost $0 and still present four rivals with their own names, mottos and manners.

1. `node civ.js` on this branch is the plain-bot default from #20. That is what makes a normal launch free.
2. Use `--rulers free` when the spectator should hear four voices. Orders stay the scripted bot. Temper, people and doctrine are fixed per voice. Diplomacy, reactions and the chronicle are templates filled from the real game state.
3. Use `--rulers local` when a machine is already running Ollama or llama.cpp. Same prompts as a paid ruler, sent only to `127.0.0.1`, `localhost`, or `::1`. No new package. No fallback to Anthropic or Gemini.
4. Keep bring-your-own-key and the local model as an explicit opt-in for a player who wants them: `--players opus,sonnet,haiku,gemini`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `--via api` or `--via cli`, or `--rulers local`. That path stays. Nothing in the test suite or the balance runs uses it.

The temper balance, and what free rulers still cannot do, is in the last sections.

## Where gameplay calls a model

There are three call sites. All of them go through `player.decide` or `player.ask` in `src/players.js`, started from `src/match.js` (orders) or `civ.js` (reactions and chronicle). The engine does not call a model. A crisis is a block of fixed text in the turn report (`CRISES` in `src/engine.js`); the ruler answers inside the same orders JSON. The viewer does not call a model.

| Call site | Code | What it returns | Model today |
|---|---|---|---|
| Ruler orders | `match.js` calls `decide(systemPrompt, buildView)` | JSON orders: cities, units, research, diplomacy, messages, gifts, sabotage, doctrine, crisis choice, thoughts, notes | One call per seat. Anthropic (API or `claude -p`) or Gemini REST. A `bot` seat returns the script and records 0 tokens. |
| Reaction line | `civ.js` `react`, `ask(systemPrompt, reactionPrompt)` | `{ line }`, one or two sentences, stored as a public message | Same provider as that seat. The system text is the full rules prompt, not a short one. |
| Chronicle | `civ.js` `narrate`, Haiku `ask` | `{ text }`, 2–4 sentences for the age | Haiku, effort low, unless `--no-narrator` or `--stand-in`. On current `main` this still runs for an all-bot game that is not `--stand-in`. #10 / #20 turn it off for every all-bot game. |

`max_tokens` on an orders call is 16,000. That is a cap, not a typical bill. Reaction calls use `max_tokens` 4,000 and effort low. Gemini uses `maxOutputTokens` 16,000 on orders.

## How often

**Orders, turn-based.** One `decide` per living seat per turn. They answer together, then the turn resolves.

- Saved 40-turn match (`examples/first-match-40-turns.json`, veil 15, seed 2026): 40 orders from each of Opus, Sonnet and Haiku, and 40 from the bot. Haiku's usage counter says 41 calls. **Observed.** The extra call is a retry or a second attempt inside `decide`; that replay has no reaction messages.
- Default 80-turn match, four living seats the whole way: 320 orders. **From the code**, not from a played match.

**Orders, real time.** A seat is asked again when it is idle and its cooldown has passed (default 8 seconds; a tick is 3 seconds). A slow model acts less often. The world does not wait.

- Saved 1000-year match (`examples/real-time-1000-years.json`, 250 ticks, seed 1000): Opus 75 calls (15 failures), Sonnet 86 (17), Haiku 66 (16), bot 0 calls and 110 order frames. **Observed.** Calls exceed order frames because a failed or retried `decide`, and a reaction `ask`, increments `calls` without adding an order frame.

**Reactions.** After a big `capture`, `war`, `strike`, `doom`, `eliminated`, `hero`, `revolt`, or a treaty whose text contains ALLIANCE or PEACE. Each living civ named on the event may speak, and then not again for 2 turns (turn-based) or 10 ticks (real time). An 80-turn bot match (seed 42) produced 42 eligible events. **Measured** by counting events, not by calling a model. The saved real-time match stored 13 reaction messages. **Observed.**

**Chronicle.** Every 10 turns (turn-based) or 25 ticks (real time), also on the turn the Veil falls, and once more at the end. An 80-turn game with the Veil on turn 26 is about 9 Haiku calls. The saved real-time match recorded 10 narrator calls and 5 chronicle entries. **Observed.**

## Tokens and cost

### Prompt size, measured on bot matches

Character counts are exact. The token column is `ceil(characters / 4)`. That is an **estimate**. The ASCII map tokenizes worse than ordinary prose, and the orders schema is sent beside the prompt (2,662 characters, about 670 tokens by the same estimate), so a bill will not match this column.

Turn-based system prompt, both configs below: **7,104 characters, ~1,780 tokens**. It does not change during the match, so it is the cacheable part. Anthropic sends it with `cache_control: ephemeral`.

| Match | Turn | View, average characters | View, chars/4 | System + view, chars/4 |
|---|---:|---:|---:|---:|
| seed 2026, veil 15, 40 turns | 1 | 2,800 | ~700 | ~2,480 |
| same | 16 (Veil just down) | 4,779 | ~1,200 | ~2,970 |
| same | 40 | 8,901 | ~2,230 | ~4,000 |
| seed 42, veil 25, 80 turns | 1 | 2,819 | ~700 | ~2,480 |
| same | 26 | 5,464 | ~1,370 | ~3,140 |
| same | 80 | 13,804 (one seat 17,601) | ~3,450 | ~5,230 |

Reaction user text, end of the 80-turn match: **363 characters, ~90 tokens**. The call still sends the 7,104-character system prompt again. Narrator system text: **229 characters**. Narrator user text at the end of that match: **4,666 characters, ~1,170 tokens**.

### What the saved matches actually recorded

`ClaudeCodePlayer` adds fresh input, cache creation and cache read into `usage.input`, and also stores cache read on its own. So `input` is not "new tokens". `equivUsd` is the CLI's `total_cost_usd`, an API-list equivalent drawn from the plan, not a new invoice. Both example replays put a scripted bot in the fourth seat. Neither records a Gemini bill.

**40-turn match, three Claude seats and a bot. Observed.**

| Seat | Calls | `input` field | of which cache read | output | equivUsd |
|---|---:|---:|---:|---:|---:|
| Opus | 40 | 371,485 | 170,937 | 51,027 | $2.66 |
| Sonnet | 40 | 523,706 | 319,030 | 28,124 | $1.13 |
| Haiku | 41 | 539,490 | 296,093 | 154,710 | $0.13 |
| Bot | 0 | 0 | 0 | 0 | $0 |
| **Total** | | | | | **$3.92** |

Per call, `input` minus cache read is about 5,000 (Opus), 5,100 (Sonnet) and 5,900 (Haiku) tokens. Output per call is about 1,280, 700 and 3,770. The README's "roughly $5" and "7–10k input tokens" are the same class of match; this file is the one we can add up. Haiku's output is much larger than the JSON orders need. The replay does not say how much of that was thinking.

**1000-year real-time match, three Claude seats, a bot, and the Haiku narrator. Observed. Total $2.81**, which matches the README's "roughly $2.80".

| Seat | Calls | Failures | equivUsd |
|---|---:|---:|---:|
| Opus | 75 | 15 | $1.68 |
| Sonnet | 86 | 17 | $1.06 |
| Haiku | 66 | 16 | $0.07 |
| Bot | 0 | 0 | $0 |
| Narrator (Haiku) | 10 | 0 | $0.004 |

Narrator tokens in that file: 19,268 input and 2,504 output across 10 calls.

### Estimates, not measurements

- An 80-turn match with the same three Claude seats, if every call cost the 40-turn average and everyone lived: about **$7.80** plus a handful of narrator calls under $0.01 each. Later turns have larger views, so this can run low. **Estimate.**
- Replacing the bot with Gemini adds one more seat's orders, reactions included, at Gemini's price. **Not observed.** This note does not invent that price.
- A default `main` lineup (Opus, Sonnet, Haiku, Gemini) for 80 turns is the estimate above plus the unknown Gemini seat. **Estimate, incomplete.**
- `--rulers free` and a plain bot match: **$0**. No request is built.

## Options for each call

**Orders.** Four choices, from cheapest to closest to today's game:

1. Deterministic resolution only. The engine already does this. Someone still has to choose the orders.
2. The scripted bot, as it stands. One shared voice (`BOT_LINES` in `src/players.js`). This is what #10 / #20 would make the default.
3. The same bot, plus the personality layer in `src/free-rulers.js` (`--rulers free`). Four fixed tempers, peoples and doctrines; city and army orders still come from `BotPlayer.decide`. Lines are chosen from that voice's bank with a hash of the turn and the target, so the bot's own random stream is untouched.
4. A local model (`--rulers local`) or a paid model (unchanged `--players` / API key / Claude plan). The local adapter speaks `/v1/chat/completions` and refuses any host that is not loopback, so a typo cannot bill OpenAI.

**Diplomacy text.** The bot already emits a few shared lines. The personality layer rewrites those lines in the speaker's voice and keeps the recipient. It does not add a message the bot chose not to send. Reactions use the same voices and do not touch the network.

**Chronicle.** Three writers: the one-line event count already in `civ.js` (what an all-bot game prints today, and what #10 keeps), the procedural chronicle (`writeChronicle`, quotes the engine's own sentences and otherwise only counts them), or a model. `--rulers free` uses the procedural one. `--rulers local` asks the local server. The paid path still uses Haiku.

**Bring your own key.** Already the opt-in. `.env.example` documents `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, and the new local URL, which is ignored unless `--rulers local` is set. The local client does not send an `Authorization` header and does not read the provider keys.

## What was built here

- `node civ.js --rulers free` or `--rulers=free`. Four seats, still distinct: Ember (orcs, growth, conquest; heavy tax early, peace once ahead), Concord (elves, strength, diplomacy), Tide (humans, strength, subterfuge; harder when ahead), Compact (dwarves, growth, diplomacy). Procedural chronicle. Personality reactions. A broken promise is remembered. Usage stays at 0 tokens.
- `node civ.js --rulers local`, with `--local-url` / `VEILFALL_LOCAL_URL` (default `http://127.0.0.1:11434/v1`) and `--local-model` / `VEILFALL_LOCAL_MODEL`. If the server is down or returns an error, the match stops. It does not call a paid model instead.
- Passing `--players` with either flag only sets the seat count (2 to 4). It does not start Opus or Gemini.
- A seeded excerpt: `docs/free-rulers-seed42-excerpt.json` (seed 42, 36 turns, Veil on turn 26). It is a transcript, not a viewer replay, so it does not sit in `examples/`. Opening lines:

  - Ember: "The Veil burns away. Neighbours, the Ember Dominion does not share a border gently."
  - Concord: "The Concord greets you. Many voices sit at our council, and every one of them carries a blade."
  - Tide: "The tide is in. We have watched you from the deep, and the deep remembers."
  - Compact: "The Compact opens its ledger. Neighbours, order is cheaper than war. For now."

  Later the Compact offers the Concord "an alliance is a contract in the ledger", the Ember tells the Concord "you were warned", and the chronicle records the alliance the engine actually formed. The Tide's reaction, "You lied to the tide", is the broken-promise voice.

## What is lost, and how to measure it

Free rulers still share the scripted city and army plan. What changed is the temper on top of it: people, doctrines, how readily they fight, an early heavy tax for Ember, and one reading of diplomacy text.

A rival who sent a message promising peace or an alliance (`peace`, `alliance`, or `ally`) and later declared war is not offered peace or an alliance again. A threat with no promise does not count. Plain bots do not do this. There is still no reading of the map, the notes, or a bribe.

### Before, untuned, seeds 1–40, veil 25, era 1 at turn 8

Seat order is Ember, Concord, Tide, Compact. Chi-square above 7.81 means the split is unlikely if the four seats were equal (5% line, 3 degrees of freedom). **Measured, scripted rulers only.**

| Length | Wins | Percent | Chi-square |
|---|---|---|---:|
| 40 turns | 0 / 24 / 13 / 3 | 0 / 60 / 33 / 8 | 35.4 |
| 80 turns | 2 / 26 / 6 / 6 | 5 / 65 / 15 / 15 | 35.2 |

Ember won none of the short games. Concord won most of both lengths.

### After, seeds 1–200, same veil and era

| Length | Wins | Percent | Chi-square | In 15–35% each? | Significant at 5%? |
|---|---|---|---|---|---|
| 40 turns | 15 / 23 / 144 / 18 | 7.5 / 11.5 / 72 / 9 | 236.28 | no | yes |
| 80 turns | 56 / 53 / 43 / 48 | 28 / 26.5 / 21.5 / 24 | 1.96 | yes | no |

The 80-turn result is the one that meets the target. The 40-turn result does not. With the Veil up through turn 25, a 40-turn game has about 15 turns of open war. The human Tide seat (strength, subterfuge, and a harder temper when it is already ahead) wins 144 of those 200 short games on economy. Making that seat fight earlier cut the short-game share and then made it lose the 80-turn games. Both lengths did not land inside the band together. This is the set that balances the default 80-turn match. It is not a claim about 40-turn games.

The tempers, still distinct:

| Voice | People | Doctrines | Temper |
|---|---|---|---|
| Ember | orcs | growth, then conquest | Heavy taxes through turn 20. Once ahead after the Veil, offers peace instead of a new war. |
| Concord | elves | strength, then diplomacy | Aggression 0.52. The council that still signs treaties. |
| Tide | humans | strength, then subterfuge | Aggression 0.48, plus 0.22 when this seat has the high score. Spies, and presses when ahead. |
| Compact | dwarves | growth, then diplomacy | Aggression 0.40. The patient ledger. |

Plain bots and the paid default lineup are unchanged. Golden seed 7 is the plain-bot digest and was not regenerated.

A spectator check that does not spend anything: the seeded lines in `docs/free-rulers-seed42-excerpt.json`. Local models, if a player turns them on, read the real report. That is still opt-in, still loopback-only, and not part of `npm test`.

Scope of the loopback guarantee: the adapter refuses non-loopback URLs and refuses every HTTP redirect (`redirect: 'error'`; 3xx, redirected and opaque responses are fatal), so it never follows a loopback server to another host and never falls back to a paid API. It cannot control what the local server itself does. A loopback proxy that forwards to a remote provider, or a local server configured with cloud credentials, makes its own outbound calls outside this adapter's reach. Run a real local model (Ollama or llama.cpp) if you need the offline guarantee.

## Next steps

- Independent review of this draft. Do not merge it on the author's say-so.
- Let #10 / #15 / #20 land, or not, on their own review. This branch does not change the default lineup.
- The 40-turn miss is real. A follow-up could give the short game a lower Veil, or a Tide temper that spends an early lead without dying by turn 80. Not done here.
- War weariness stays in #19. Free rulers do not read it.
- No paid comparison. Do not schedule one.
