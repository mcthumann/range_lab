# Extending RangeLab

Recipes for the common extensions. Each recipe touches data or one layer only, so you don't have to rewrite the UI.

## Add an opponent profile

1. Add an entry to `PROFILES` in `src/simulation.js` with a `label`, a 3-letter `short` tag, a `blurb`, a range `preset`, and the offsets `open`, `call`, `threeBet` (positive is tighter, in Chen points), `limp`, `aggression`, `stickiness` and `bluff`.
2. It appears in every seat menu and in the **Opponents** picker automatically.
3. Add a behaviour check to `tests/simulation.test.mjs` (the existing one checks fold rates order Nit > GTO > LAG > Maniac).

To swap the baseline for real solver play, replace the body of `villainDecision()`; everything else consumes its `{ type, to }` result.

## Change the table size

`positionsFor(n)` in `src/ranges.js` lists the seats for 2 to 10 players, and `DEFAULT_PLAYERS` sets the default (9). Range widths per seat come from `BEHIND_WIDTH` (by players left to act) and `BLIND_WIDTH`.

## Add a spot

1. Copy `data/spot-template.json` and fill it in (see [SPOT_TEMPLATE.md](SPOT_TEMPLATE.md)).
2. Either add the object to `SPOTS` in `src/spots.js`, or load it at runtime with `registerSpot(json)`.
3. Run `node --test tests/*.test.mjs`. The suite validates every built-in spot, checks that its distribution totals 100% over legal actions, and plays every Full-Hand spot to the end.

The training rooms deal random hands, so built-in spots appear in the Decision Graph under their `group` and can be opened there and edited.

## Add a drill track

The rooms currently focus on random hands rather than fixed spots. A set of spots that share a `group` (for example "Turn barrels vs. BB") still shows up as a cluster in the Decision Graph. Give each spot the same `group` and a distinct `shortLabel`.

## Add a solver dataset

Export node strategies from PioSolver or GTO+, convert them with `tools/solver-import.mjs`, and pass the result to `createDatasetProvider()`. See [SOLVER_DATA.md](SOLVER_DATA.md). Nodes without a record keep the training estimate, and the source label tells learners which they are seeing.

## Connect an LLM coach

Stand up an endpoint that follows the contract in [SOLVER_DATA.md](SOLVER_DATA.md#2-llm-coaching-endpoint) and create the provider with `createCoachingProvider(url)`. The coach rewrites the explanations but never the numbers.

## Tune the training estimate

All heuristic weights live in `actionScores()` and `decisionContext()` in `src/strategy.js` (strategy workstream). The tests in `tests/strategy.test.mjs` check directional behaviour, such as trash folding more than premiums, later seats opening wider and edits moving the distribution. Add a directional test before changing a weight, so a tweak can't silently invert a lesson.

## Add a range preset

Add the name to `RANGE_PROFILES` and a width offset to `PROFILE_WIDTH` in `src/ranges.js`. The validator accepts any name in `RANGE_PROFILES`.

## Add a new action or bet size

`legalActions()` in `src/game.js` is the single source of truth for action ids and sizes. To add one (for example a third bet size), update `legalActions`, give the id a colour in `actionTones`, add it to `actionIds` in `src/ui.js`, and make sure solver datasets list it. A record that doesn't cover every legal action is ignored on purpose.

## Add a UI panel

Panels in `src/ui.js` are pure functions from `(result, …)` to an HTML string. Write a new one that reads fields of the `calculateStrategy()` result and mount it from `src/app.js`. The engine already returns `factors`, `equity`, `potOdds` and `mdf` for panels to use.
