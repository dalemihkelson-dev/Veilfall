# Veilfall

A real-time civilization game where AI models rule rival nations and try to win by any means: growth, diplomacy, lies, sabotage or war.

Default lineup: **four local scripted opponents**, one per realm. Model-backed matches are optional, require explicit player selection and may consume provider usage or incur charges.

The format borrows the structure of the "I Let 4 AI Control the World" WorldBox video: each AI is told it is a head of state, not an assistant, and that its only goal is to win. It grows in isolation behind a barrier, makes era choices, and then the barrier falls and alliances, betrayals and wars play out, with the leaders talking to each other along the way. Unlike the video, the AIs here make every decision themselves on every turn (cities, armies, research, treaties, messages), not just at a few narrator checkpoints.

## Two ways to play

- **Real time** (default, `node civ.js`): years 0 to 1000, 4 years per tick, a tick every 3 seconds. Each AI acts whenever it finishes thinking, so faster models act more often, and the world keeps moving in between (cities keep building, armies keep marching).
- **Turn-based** (`node civ.js --turn-based`): everyone decides, then the world advances one turn.

## What happens in a match

- **Choose your people** (start): humans (fast growth, cheap settlers), orcs (regenerate, cheap troops), elves (forest food and defence), dwarves (hill production, tough cities).
- **The Veil.** Four identical realms, walled off until the Veil falls (turn 26, or year 400 in real time). Spies can still scout across it.
- **Doctrines.** Growth / Strength / Knowledge early; Diplomacy / Subterfuge / Conquest when the Veil falls.
- **Narrator crises** after the Veil falls: first "The Wrath of the Heavens" (call down tornadoes, an earthquake or meteors on a rival, publicly), then "The Hour of Choosing" (alliance, which only counts if mutual; war, with two free units; or neutral, with gold).
- **Champions.** Each realm starts with a hero unit that strengthens troops beside it. If it dies, the whole realm mourns.
- **Espionage.** Scout a rival, steal technology, or sabotage them anonymously.
- **The doomsday rocket** at max tech can strike any enemy city or army on the map.
- **The world strikes back.** Plagues spread from crowded cities, droughts empty granaries, and ungarrisoned conquered cities can revolt and return to their old owner.
- **Reactions and chronicle.** Local bots use scripted diplomacy lines, and the game creates a chronicle from match events without a model. Model-backed matches can add generated leader reactions and a Haiku-written chronicle.
- **Name, motto and policy.** Each leader names its realm and picks a motto, and can switch policy at any time: balanced, heavy taxes (+60% gold, riots), light taxes (faster growth) or a war economy (faster armies).
- **Rockets are rare.** A realm can hold or build only one doomsday rocket at a time, and must wait 100 years after a launch.
- **War records.** Every war is logged with its casualties and cities taken; the viewer's Highlights tab shows the wars of the age, each AI's opening moves and the best lines of the match.
- **Plan-limit pause.** If your Claude plan's usage limit is hit mid-match, the world freezes and resumes on its own after the reset, so the bots don't get free turns.
- **One alliance per realm, one winner.** Last standing, or hold 3 of 4 capitals, or top score at the end.

## Watching

The viewer is a full-screen cinematic map: animated terrain, armies gliding between positions, battle sparks, meteor strikes, the Veil shattering, speech bubbles, event banners, a director camera that zooms to the action, and a timeline you can scrub at 0.5x to 4x. Press "Full screen" for the big-screen view.

## How a match works (turn-based details)

- **The Veil (turns 1-25 by default).** Four identical realms, walled off. Each AI names its civilization, settles cities, builds and researches. It knows only its rivals' names.
- **Doctrine I (turn 8).** Growth, Strength or Knowledge.
- **The Veil falls (turn 26).** Borders open. Each AI now sees everyone's public stats and picks **Doctrine II**: Diplomacy, Subterfuge or Conquest.
- **Anything goes.** Public and private messages, peace and alliance proposals (both sides must agree), war declarations (breaking an alliance is announced as a betrayal), gold gifts and bribes, and anonymous sabotage.
- **Winning.** Last civilization standing, or hold 3 of the 4 original capitals, or the highest score at the turn limit (80 by default).

Each turn every AI gets the same kind of report: its cities, units, gold, relations, recent events, messages addressed to it, an ASCII map, and its own private notes from last turn (its only memory). It answers with JSON orders. All four decide at the same time, then the engine resolves everything.

## Run it

Needs Node 20 or newer.

```bash
npm install
node civ.js                # local scripted match, opens a live viewer at http://localhost:8787
```

**When explicitly selected, Claude players can run on your Claude plan.** If Claude Code is installed and logged in with your subscription, each Claude move is made through `claude -p`, so it uses your plan's usage instead of API credits. To use API credits instead, put `ANTHROPIC_API_KEY` in `.env` (or pass `--via api`). Force plan mode with `--via cli`.

Only an explicitly selected Gemini seat needs `GEMINI_API_KEY`. The default local game needs no provider account, key, subscription, or tokens.

Options:

```bash
node civ.js --players opus,sonnet,haiku          # 2 to 4 seats, any mix
node civ.js --players opus,sonnet,haiku,bot      # swap a seat for a free scripted bot
node civ.js --stand-in                           # run the original lineup’s roles with local stand-ins (no calls)
node civ.js --seed 42                            # fixed map
node civ.js --effort high                        # more thinking per turn for the Claude players (also CIV_EFFORT)
node civ.js --replay matches/<id>/replay.json    # rewatch a saved match
node civ.js --talk-during-veil                   # allow messages before the Veil falls
node civ.js --years 1000 --tick 3                # real-time options (also --veil-year 400 --cooldown 8)
node civ.js --turn-based --turns 60 --veil 20    # classic turn-based mode
node civ.js --no-narrator --no-reactions         # fewer calls
node civ.js --bots-only                          # refuse non-bot seats; local chronicle, no model calls
node civ.js --no-save                            # don't write anything to matches/
node civ.js --stand-in --bots-only --art opus=golden-sun   # optional settlement art for one player (viewer only)
node civ.js --rulers free --turn-based --no-save      # personality rulers, procedural chronicle, no model calls
node civ.js --rulers local --local-url http://127.0.0.1:11434/v1 --local-model llama3.2
```

Settlement art is optional and only changes how the viewer draws cities. `--art key=art` stores the art key for that player in the replay; for an older replay add `#art=<player key>:golden-sun` to the viewer URL (`#art=off` turns all art off). Cities with fewer than 6 people use the small Golden Sun town, 6 or more use the walled city. Unmapped players, low zoom and missing image files keep the procedural cities. See `viewer/art/PROVENANCE.md`.

### Balance report (free)

```bash
node tools/balance.js --matches 60               # bot-only matches, turn-based; prints seat win rates, how games end, length, margins
node tools/balance.js --veil 20 --turns 60 --json
node tools/balance.js --matches 100 --war-weariness 2   # experimental rule, off by default
```

It plays seeded matches with scripted bots only (no network, no model calls), so use it to check a rules change before any real match.

**War weariness (experimental, off by default).** `warWeariness: k` in the game config: each turn a realm's weariness decays 10% and grows by its active wars plus half its conquered cities; production and gold fall by k% per point, at most 40%. Food is untouched. Not yet shown to AI players and not available from `civ.js`; it is a balance-tool experiment until adopted.

Every match is saved to `matches/<id>/replay.json` after each turn. The viewer (`viewer/index.html`) shows the map, scoreboard, relations, a chronicle of events, every message (private ones marked), and each AI's "thoughts" and private notes per turn. It can also load any replay file.

### Zero-cost personalities (opt-in)

`node civ.js` starts four local scripted bots and does not call a paid model. `--rulers free` (or `--rulers=free`) keeps that scripted army plan and gives each seat its own voice: diplomacy, reactions and a procedural chronicle, still with no network. A seat that promised peace or an alliance and then declared war is not offered that deal again. `--rulers local` sends those same prompts to an OpenAI-compatible server on your own machine (Ollama or llama.cpp). Any URL that is not loopback is refused, and nothing falls back to a paid API. Bring-your-own-key stays available only when you explicitly pick those seats, for example `--players opus,sonnet,haiku,gemini`. `npm test` blocks paid and remote model calls. See `docs/zero-token-play.md`.

## Cost

A 1000-year real-time match (Opus, Sonnet, Haiku and a bot) took about 240 Claude calls, roughly $2.80 at API list prices, all drawn from the plan rather than billed. The call-site breakdown and a $0 recommendation are in `docs/zero-token-play.md`. No new paid call was made to write that note. Long matches can still reach the plan's 5-hour usage limit; the match then pauses until it resets.

On your plan, a 40-turn match is 120 Claude calls (about 40 per seat), each with roughly 7-10k tokens of input. The Opus seat uses most of it. At API list prices the same match would cost roughly $5, so expect it to take a noticeable bite out of a Pro plan's 5-hour window, and much less on Max. Use `--turns`, `--effort low`, or bots in some seats to go lighter.

## Files

- `civ.js`: CLI, live viewer server, reactions/narrator and saving
- `src/match.js`: `runMatch(cfg, players, {onFrame, signal, ...})`, the turn-based and real-time loops; returns the replay
- `src/engine.js`: rules (cities, units, combat, diplomacy, sabotage, victory)
- `src/map.js`: map generator (one realm is generated and rotated, so all four starts are identical)
- `src/prompt.js`: the rules prompt, the per-turn report and the JSON orders schema
- `src/players.js`: Claude (Anthropic SDK, structured outputs), Gemini (REST, JSON schema) and the scripted bot
- `src/free-rulers.js`: opt-in personality voices for `--rulers free`
- `src/local-model.js`: opt-in loopback model for `--rulers local`
- `docs/zero-token-play.md`: where gameplay calls a paid model, and the zero-cost options
- `viewer/index.html`: the spectator view
