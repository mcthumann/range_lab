# Architecture

RangeLab is a static, dependency-free ES-module app. It is split into six layers that talk only through named exports. The UI never computes strategy, and the engines never touch the DOM, so any layer can be replaced without rewriting the others.

```
             ┌───────────────────────────── Training Room UI ─────────────────────────────┐
             │  src/app.js · src/ui.js · src/table.js  (Preflop, Postflop, Full-Hand rooms)│
 user edits ─┤    renderTable · decisionBar · distributionPanel · coachingPanel · log     │
             └──────┬──────────────────────────────┬───────────────────────────┬──────────┘
                    │ state + patch                │ state                     │ state
                    ▼                              ▼                           ▼
   ┌──── Game / Spot Schema ────┐   ┌── Probability & Force Engine ──┐   ┌── Decision Graph View ──┐
   │ src/game.js, src/spots.js  │   │ src/strategy.js                 │   │ src/explorer.js          │
   │ validateSpot · createSpot  │──▶│ calculateStrategy(state, solver)│   │ renderGraph · renderRanges│
   │ updateSpot · legalActions  │   │   ├─ solver dataset provider ◀──┼── data/solver/*.json      │
   │ applyAction · advanceStreet│   │   └─ coaching provider (LLM)    │   │ renderScenarioEditor     │
   └──────────┬─────────────────┘   └───────────────┬─────────────────┘   └──────────────────────────┘
              │                                     │
              ▼                                     ▼
   ┌──── Range Matrix Engine (13×13) ── src/ranges.js ────┐
   │ RANKS · SUITS · DECK · RANGE_HANDS · rangeMatrix()   │
   └──────────────────────────────────────────────────────┘
```

## 1. Game / Spot Schema (`src/game.js`, `src/spots.js`)

A **spot** is a plain JSON object that fully describes one decision node: positions, stacks, pot, amount to call, hero cards, board, both ranges and the two bet sizes. The field reference is in [SPOT_TEMPLATE.md](SPOT_TEMPLATE.md).

| Export | Purpose |
| --- | --- |
| `SPOTS`, `getSpots(mode)`, `createSpot(id)`, `defaultSpot(mode)` | Read the spot library. Returned states are normalised copies with `texture`, `spr`, `history`, `complete`. |
| `validateSpot(spot)` | Throws a `TypeError` with a human-readable message for any invalid field. |
| `registerSpot(spot)` | Validates and adds a spot at runtime (e.g. loaded from JSON). Refuses duplicate ids. |
| `updateSpot(state, patch)` | Applies a user edit (cards, position, stack, SPR, pot, bet sizes, ranges, texture, street) and recomputes derived fields. This is what every slider and picker calls. |
| `legalActions(state)` | The action list for the current node: `fold/check/call/bet-small/bet-large/raise/all-in`, each with a size in BB. |
| `applyAction`, `applyOpponentAction`, `advanceStreet` | State transitions for the Full-Hand room. |
| `getBoardTexture(board)` | `dry`, `wet`, `paired` or `monotone`. |

States are immutable: every function returns a new object, which is what lets the UI diff "before" and "after" to draw the delta.

## 2. Range Matrix Engine (`src/ranges.js`)

The 13×13 grid: pairs on the diagonal, suited hands above it and offsuit hands below it. `rangeMatrix(profileOrWeights, position, overrides)` returns `[{ hand, weight }]` rows with weights in `[0, 1]`. A range is either a preset name (`balanced`, `tight`, `wide`, `polarized`), which is widened or narrowed by seat, or an explicit `{ "AKs": 1, "A5s": 0.5 }` weight map.

## 3. Probability & Bidirectional Force Engine (`src/strategy.js`)

`calculateStrategy(state, solverProvider?)` returns:

```js
{
  actions: [{ id, label, size, frequency /* % */, ev /* BB */, pro, con }],
  factors: [{ label, value, detail, lean }], // lean gives the estimated action, strength, and reference
  summary,                              // why the mix lands where it does
  pivot,                                // the single change that flips the leading action
  source,                               // 'Training estimate' or the solver dataset's name
  exact,                                // true when frequencies came from a solver dataset
  equity, potOdds, mdf,                 // in percent
}
```

How it works when no solver record matches:

1. **Equity.** It runs a deterministic Monte Carlo of hero's hand against the weighted opponent range, plus range-vs-range equity, nut share and blocker effects.
2. **Context.** It combines position, SPR, texture pressure, pot odds, MDF and an equity-realization discount into one context object.
3. **Strategy.** Preflop charts or the postflop DCFR solver produce the action frequencies and expected values for the legal actions.
4. **Explanations.** The engine writes a `pro` and a `con` for each action and searches single-variable changes for the `pivot`.
5. **Factor shifts.** The decision and its comparisons use the same strategy source and display grouping. Each meter shows the biggest frequency shift in favor of an action in the current spot relative to one tested change. The expanded row identifies the change and the frequency difference. A comparable imported or live-solved node is required for a shift on a matched solver result. Rows without one still show the poker context. Because changing a card, a price, or a stack changes several incentives together, the shifts describe separate comparisons and cannot be added up.

Two plug-in points (contracts in [SOLVER_DATA.md](SOLVER_DATA.md)):

- `createDatasetProvider(dataset)`: exact solver frequencies and EVs replace the estimate wherever a record matches the node.
- `createCoachingProvider(endpoint)`: an LLM endpoint can rewrite the `summary`, `pivot` and per-action `pro`/`con` text. It never changes the numbers.

## 4. Table Simulator (`src/simulation.js`)

The training rooms deal random hands at tables of 2 to 10 players. New sessions start at 6-max and saved settings retain the player's selected size. The simulator owns the hand and the strategy engine evaluates the hero's decisions.

| Export | Purpose |
| --- | --- |
| `newHand({ players, stackDepth, heroPosition, profiles, seed, stopAfter })` | Shuffles with a seeded RNG, seats everyone, posts blinds and builds the action queue. `profiles` maps a position to a profile id. `stopAfter: 'preflop'` ends the hand when preflop betting closes (Preflop Room). |
| `advance(hand)`, `advanceFrames(hand)` | Lets opponents act until the hero is to act or the hand ends. `advanceFrames` returns one `{ snap, entries }` frame per action so the UI can replay them at the chosen speed. |
| `act(hand, position, type, to)` | Applies fold/check/call/raise, closes betting rounds, deals the next street, and settles the pot at showdown or when everyone folds. Chips are conserved (tested over 1,000 random hands). |
| `villainDecision(hand, seat)` | The opponent model. Preflop it uses Chen-formula thresholds that depend on seats left to act; postflop it uses made-hand and draw strength against pot odds. Each profile shifts those thresholds. |
| `PROFILES`, `PROFILE_IDS` | `gto` (Balanced simulator default), `nit`, `tag`, `lag`, `station`, `maniac`. Each has opening/calling/3-bet offsets, limp flag, aggression, stickiness and bluff multipliers, plus a label and blurb for the seat menu. |
| `toSpot(hand, mode)` | Bridges the live hand into an engine spot (hero vs. the main opponent: last aggressor or the most chips in), so `calculateStrategy` can price the decision. |
| `applyHeroAction(hand, action)` | Maps an engine action id (`bet-small`, `raise`, `all-in`…) back onto the table. |
| `snapshot(hand)` | A plain copy of seats, board, pot and log for rendering. |

`src/table.js` turns a snapshot into the overhead table (`renderTable`) and the street-by-street log (`renderHandLog`). It is a pure renderer with no state.

**Room flow.** Preflop Room: deal, replay opponents up to the hero, grade one decision, then show the rest of preflop. Postflop Room: the hero's preflop decisions are auto-played with the leading action of the distribution (logged as *optimal*); hands where that line folds are redealt, and play hands over to the hero on the flop. Full-Hand Room: the hero plays and is graded at every decision to the end of the hand.

## 5. Training Room UI (`src/app.js`, `src/ui.js`)

The UI holds `{ state, result, previousResult, deltaReason }`. On every edit it calls `updateSpot`, then `calculateStrategy`, and renders `distributionPanel(result, previousResult, deltaReason)`. The meter segments start at the previous widths and animate to the new ones, and the shift panel lists the largest frequency deltas (for example `+24 pp Bet 75% / −24 pp Check`) with the reason for the change.

## 6. Coach (`src/coach-*.js`) and the Decision Graph View (`src/explorer.js`)

The **Coach tab** replaced the Decision Graph tab. It is a Socratic tutor built in plain code: `coach-profile.js` builds the player's leaks, strengths, trends and lesson history from records already on the device; `coach-lessons.js` picks the next lesson, finds the teaching hand in the player's own play, computes every fact with `calculateStrategy` and the trainer's solver router, and runs the conversation (`startLesson`, `advanceLesson`); `coach-curriculum.js` holds the words for each of the 24 curriculum spots, with no numbers; `coach-voice.js` is where model voices plug in, behind a check that drops any reply with a number the engine did not supply; `coach-ui.js` renders the chat with inline hand, mix, range, comparison and map cards. The lesson log is stored under `rangelab.coachLog`. The design and the plan for model voices are in [COACH.md](COACH.md).

The Decision Graph views below are no longer a tab. The Coach opens the full map ("Open the full decision map", or `?room=graph`), with a link back to the Coach.

`renderGraph(state, spots)` groups spots by mode, street and situation. `renderRanges` draws the hero and opponent 13×13 matrices. **Edit scenario** opens `renderScenarioEditor` beside the distribution, with the live hand available through **Resume hand**.

## Player Profile (`src/hand-history.js`, `src/profile-ui.js`, `src/profile-practice.js`)

Parses hand histories from the major sites locally in the browser, computes stats and leaks, and links each leak to a drill. It also reads the per-room drill accuracy that `grade()` in `app.js` records.

## 7. Complete Module & Stylesheet Navigation Reference

New agents working in this repository can use this map to locate any concern quickly:

| File | Layer / Responsibility |
| --- | --- |
| `src/app.js` | Main controller, single state object `S`, live simulator playback loop, pop-up lifecycle, and unified document event delegation. |
| `src/ranges.js` | `RANKS`, `SUITS`, `DECK`, 2–10 seat `POSITIONS`/`positionsFor`, and 13×13 `rangeMatrix` hand grids. |
| `src/spots.js` | Built-in library of 14 canonical preflop and postflop training spots (`SPOTS`, `DEFAULT_SPOTS`). |
| `src/game.js` | Immutable spot schema validation (`validateSpot`), legal actions (`legalActions`), and street transitions (`updateSpot`, `applyAction`, `advanceStreet`). |
| `src/strategy.js` | Hand evaluator, deterministic Monte Carlo equity, solver dispatch, bidirectional force explanations, continuous sizing curve, and action/size grading. |
| `src/preflop-gto.js` | Exact 169×169 preflop Nash solver tables (RFI, vs-open, vs-3bet, vs-4bet) across 2–10 seats and stack depths. |
| `src/cfr-solver.js` | Synchronous in-browser postflop Discounted CFR (`DCFR`, α=1.5, β=0, γ=2) subgame solver. |
| `src/real-solver.js` | Main-thread async client for the Rust/WASM `postflop-solver` Web Worker (`createRealSolver`, `workerRunner`). |
| `src/solver-worker.js` | Web Worker that loads `solver/rangelab_solver.wasm` and runs heads-up turn/river DCFR solves off the UI thread. |
| `src/sizing-stops.js` | Canonical pot-% bet stops (`sizingStops`) and Ganzfried–Sandholm randomized pseudo-harmonic action translation (`translateStopWeights`). |
| `src/simulation.js` | Multi-way NLHE table simulator, seeded shuffle, betting rounds, side-pot showdown, and 6 opponent profiles (`gto`, `nit`, `tag`, `lag`, `station`, `maniac`). |
| `src/table.js` | Stateless overhead table and street-by-street hand-log renderer with diff-driven card deal, chip bet, pot sweep, and showdown animations. |
| `src/ui.js` | Pure HTML renderers for sidebar, room header, action distribution bars, coaching explanation cards, and decision factor disclosures. |
| `src/explorer.js` | Pure HTML renderers for the Scenario Editor modal, 13×13 Range Matrix tab, and Decision Graph `Study` / `My play` views. |
| `src/graph.js` | Compact 30-node SVG Decision Graph (`Map` sub-view, opened from the Coach) and mini-map renderer. |
| `src/coach-profile.js` | Coach player profile: leaks with samples, strengths, per-spot trends, lesson history (`buildCoachProfile`). |
| `src/coach-curriculum.js` | Coach curriculum: the idea, common reasoning and Socratic replies for each curriculum spot (`CURRICULUM`). |
| `src/coach-lessons.js` | Coach lesson engine: `pickNextLesson`, `findTeachingHand`, `spotFacts`, `startLesson`, `advanceLesson`. |
| `src/coach-voice.js` | Coach voice contract for model voices, `SCRIPTED_VOICE`, `speak()` and the `isGrounded()` number check. |
| `src/coach-ui.js` | Coach tab renderer (`renderCoach`): chat, inline cards, Your game panel. |
| `src/knowledge-graph.js` | 30-node NLHE curriculum graph, directed edges, filters, and personal hand-history graph aggregation (`buildPersonalGraph`). |
| `src/practice.js` | Lookalike candidate generator (`repeatSpot`, `createPracticeMix`, `nextMixedSpot`) that perturbs cards, positions, stacks, or bet sizes. |
| `src/profile-practice.js` | Connects imported hand-history opportunities (`PROFILE_DRILLS`) to 50/50 practice blocks prioritized by lowest accuracy. |
| `src/pre-act-questions.js` | Pre-decision opponent range and pot-odds/equity check generator, scorer, and inline/modal renderer. |
| `src/range-recap.js` | End-of-hand street-by-street range narrowing funnel (`handRecap`). |
| `src/verdict.js` | On-felt animated verdict badge (`verdictBurst`) and post-decision coaching summary header (`verdictCard`). |
| `src/hand-history.js` | Local multi-site hand-history parser (PokerStars, GGPoker, ACR, Ignition, 888, PartyPoker, PokerNow) and leak analyzer (`analyzeProfile`). |
| `src/profile-ui.js` | Player Profile room renderer (upload dropzone, VPIP/PFR/3-Bet/C-Bet KPI rings, leak cards, session table, hand modal). |
| `src/sound.js` | Zero-asset synthesized WebAudio sound effects (`deal`, `check`, `chip`, `fold`, `win`, `good`, `ok`, `miss`). |
| `src/pwa.js` | Service worker registration (`./sw.js`) and standalone PWA installation prompt controller. |

### Stylesheet Cascade Order (`index.html`)

The stylesheets load in a fixed cascade order:
1. `styles.css` — Root design tokens (`:root`), base reset, desktop sidebar, Player Profile components.
2. `explorer.css` — Scenario Editor dialog, 13×13 range matrix grids, Decision Graph (`Study` / `My play`).
3. `table.css` — Overhead oval table (`container-type: inline-size`), container-query (`cqw`) cards/chips/seats, hand log, verdict burst, and `Map` view.
4. `training.css` — Action frequency bars, coaching copy, and decision factor disclosures.
5. `app-shell.css` — Mobile/PWA touch ergonomics (`touch-action: manipulation`), iOS safe-area insets (`env(safe-area-inset-*)`), and the portrait-phone 5-tab bottom navigation bar (`<= 760px`).
6. `polish.css` — Unified 4-step type scale (`--fs-page`, `--fs-panel`, `--fs-body`, `--fs-small`) and viewport-fitted table geometry across all screen classes.
7. `daily.css` — Daily Challenge header, scorecard and leaderboard.
8. `coach.css` — Coach tab: chat, inline cards (hand, mix, range, comparison, map slice) and the Your game panel.

### Event Delegation Contract (`src/app.js`)

`src/app.js` attaches one set of top-level listeners (`click`, `input`, `change`, `submit`, `keydown`) and routes actions through declarative `data-*` attributes:
- `[data-tab]`: Switches the active room (`training`, `profile`, `coach`, `ranges`, `study`).
- `[data-command]`: Triggers controller commands (`deal-hand`, `repeat-spot`, `toggle-raise`, `submit-raise`, `open-preact`, `open-analysis`, `open-settings`, `open-spot-editor`, etc.).
- `[data-action]`: Commits a discrete hero table action (`Fold`, `Check`, `Call`, `Bet …`, `Raise …`).
- `[data-size-stop]`: Snaps the custom bet/raise slider to a pot-% stop or `"all-in"`.
- `[data-seat-index]` / `[data-seat-profile]`: Opens or assigns a per-seat opponent archetype (`gto`, `nit`, `tag`, `lag`, `station`, `maniac`).
- `[data-preact-id]` / `[data-preact-choice]`: Records an answer to a pre-decision range or equity prompt.
- `[data-coach-choice]` / `[data-coach-topic]` / `[data-coach-command]` / `[data-coach-form]`: Replies in a Coach lesson, opens a lesson on a curriculum spot, starts a different lesson or opens the full map, and sends typed text.
- `[data-graph-*]`: Controls filtering, view switching (`Study`, `My play`, `Map`), node selection, and drill launching in the Decision Graph.
- `[data-profile-action]`: Handles hand-history import, sample loading, clearing, filtering, and profile drill launching.

## 8. Multi-Device Responsive Tiers & iPhone / iOS Native App Architecture

RangeLab is designed to run identically across desktop browsers, laptops, tablets, portrait and landscape phones, standalone iOS Home Screen PWAs, and native iOS wrappers (Capacitor / `WKWebView`):

1. **Four Responsive Viewport Tiers (`app-shell.css`, `polish.css`)**:
   - **Portrait Phones (`max-width: 760px`)**: Compact top brand bar, fixed 5-tab bottom bar padded by `env(safe-area-inset-bottom)`, container-scaled table (`--table-w: 100%`), and bottom-sheet `.raise-popup`.
   - **Sideways Landscape Phones (`(orientation: landscape) and (max-height: 560px)`)**: 60px vertical icon rail on the left, full-height table on the left half of the screen, and decision controls stacked on the right.
   - **Tablets (`761px–1099px`)**: 44px minimum touch targets, adaptive sidebar/bottom bar, and a 2-column post-hand `Hand Analysis` modal.
   - **Laptops & Desktops (`>= 921px × 561px` and `>= 1100px`)**: Fullscreen borderless table (`--table-w: min(100%, calc((100dvh - 118px) * 1.5))`) with floating corner HUD/status/log pills and a 3-column non-scrolling `Hand Analysis` modal.
2. **Container-Query Table Scaling (`table.css`)**:
   - `.poker-table` establishes `container-type: inline-size`. Cards, chips, seat pills, and dealer buttons scale proportionally in `cqw` units so changing `--table-w` cleanly resizes the entire table on any device without layout jitter.
3. **iPhone / iOS Safari & Native WebView (`WKWebView` / Capacitor) Invariants**:
   - **Zero Server Dependency**: All assets use relative paths (`./src/...`, `./solver/...`), static ES module imports, and local `localStorage` persistence wrapped in `try/catch`.
   - **Safe-Area & Dynamic Viewport**: `index.html` sets `viewport-fit=cover` and CSS uses `100dvh` plus `env(safe-area-inset-top/bottom/left/right)` to clear the iPhone Dynamic Island/notch and home indicator.
   - **iOS WebKit Audio & Focus Safety**: `src/sound.js` gates `AudioContext` creation on `navigator.userActivation.hasBeenActive` so iOS Safari never logs autoplay warnings, and pop-up modals use `focus({ preventScroll: true })` to prevent iOS viewport jumping.
   - **WASM Binary Loading**: `src/solver-worker.js` instantiates `solver/rangelab_solver.wasm` via `WebAssembly.instantiate(await response.arrayBuffer())`, avoiding streaming MIME-type failures in custom iOS `capacitor://` or `file://` scheme handlers.

## Training experience decisions

| Decision | Reason |
| --- | --- |
| The landing room deals a hand at a 6-max table. The Coach has its own tab and the decision map opens from it. | A first-time player can start at a recognizable cash-game table. The Coach teaches from their own play by conversation, so the map is something it shows, not a screen to navigate. |
| The Coach asks before it tells, has no timers or scores, and always offers "Just tell me". Every number it states comes from the strategy engine, with the source on each card. | It should feel like a tutor, not another quiz. Keeping the facts in code means a model voice can be added later without being trusted with poker numbers. |
| Room, graph, and profile headings stand on their own. The profile shows ratings, results, and available drills. | Buttons and current state communicate what to do. Removing repeated subtitles and rating explanations keeps the next action easy to find. |
| The table and action distribution sit side by side on desktop. On phones, the table and actions precede the chart and hand log. | The player can identify the active seat and act quickly, with the probability bar nearby at either screen size. |
| The table animates visible changes between replay frames and offers a sound toggle. | Cards, chips, and seat actions show how the hand reached a decision. The player can mute the audio and still follow every event. |
| Scenario controls sit next to the chart and use the existing spot schema. | Changing a card or wager gives immediate feedback and lets the player resume the original hand. Percentage-point deltas show where frequency moved even when different actions became legal. |
| A decision review retains the spot and the result that graded it. **Same spot** deals nearby hole cards from that situation. **50/50 mix** interleaves two matching decisions and two lookalikes in each shuffled set of four. | Repeating the setup builds recognition. Interleaving checked contrasts tests whether the player notices the detail that changes the action or size. The kind and changed detail appear only after the player acts. |
| The mixed drill checks its candidates against one strategy source. It uses comparable imported nodes when available and the built-in strategy when coverage is thin. Both practice choices continue from the original anchor. | A change in the recommendation should come from the cards, seat, or price under study. Holding the anchor and source fixed makes each comparison interpretable. |
| **Compare the change** uses the engine's `pivotChange` when a tested adjustment flips the leading action. | The player can inspect the actual comparison behind the explanation, and the chart shows the size and direction of the shift. |
| The chart identifies its source. Detailed poker reasoning lives with the decision being studied. | Players can see whether they are looking at an estimate or an imported solution, and read the reasoning in context. |
| The chart, play controls, and previous-decision recap use the same action colors. Each factor has a matching action label and meter, with its reasoning in an individual disclosure. | Players can scan which factors pull toward each action, then expand only the ones they want to understand. Individual disclosures keep the full breakdown accessible throughout review, including on phones. |
| The coach synthesizes the strongest supporting and competing shifts beside the action's trade-off. The Decision Graph opens the same review for an example hand. | A player can understand a mixed decision without treating a frequency lead as an EV lead. The graph's broad pattern benchmark has its own label because it describes a group of spots. |
| Graph Study organizes examples by street and the decision a player faces. Each spot shows the line, board, price, and one poker cue. Specific hand frequencies open under Study, and broad comparisons live under My play. | A player can recognize the situation from the information available at the table. Conditional cues teach what to consider when positions, ranges, stack depth, or the action change. |
| Choosing Raise opens an empty raise-to control with the legal limits. The review compares the committed size with the best tested raise and shows the size and EV gaps. | The player supplies a size before seeing the benchmark. Using the total committed on the street makes the entry and the hand log comparable, including after posting a blind or betting earlier. |
| Every live decision shows its review before applying the action. Continue hand plays the selected action and each response on the table before the next decision or result. A completed hand keeps the analysis available to reopen. | The player studies their decision at the original table state, then watches the responses without a review or verdict animation over the felt. The next decision stays blind and the hand log advances with the replay. |
| Live heads-up questions reconstruct a simulated opponent’s range by removing visible cards and weighting each combo by sampled action and wager-size likelihoods for the observed line. Distractors use alternate simulator profiles or synthetic range shapes. | The question tests a read of the opponent the player is facing. The source is the simulator, separate from the solver reference that grades the hero’s action. Question choices keep grading hidden until the player acts. |
| Range questions show the modeled range and two shuffled alternatives, one narrower and one wider. The three grids sit together over the table. | Players can compare all choices at a glance and keep the table in view. |
| After a question, the review names the observed action and the hand classes that separate the offered ranges. Equity answers explain whether the call ends the betting. | A player can connect the answer to the line. The price is a break-even showdown threshold for a closing call. With betting left, realizing the equity depends on later play. [Equity realization](https://blog.gtowizard.com/equity-realization/) |
| The decision write-up starts with the actual hand and spot. It gives the leading action’s rationale and at most one comparison with the action the player took. Familiar poker terms can open a definition. | Correct and missed decisions both teach a pattern. Mixed actions can still be defensible. The chart carries action frequencies and EV, and a separate disclosure keeps the decision factors available. |
| Equity questions use the effective price after removing an uncalled overage. They report showdown equity against the estimated range and identify when a call would close the hand. | Pot odds give a break-even showdown equity for a closing call. Future betting can change the value of calling on earlier streets. |
| New players see hand-history import on a bare landing URL. An explicit practice choice keeps the training room available, and the Profile continues to offer import. Sample hands stay in a demo view and carry no weight in personalized practice. | The first decision is whether to study the player's own hands. Room links still play immediately, and a successful upload has an observable consequence in the Profile. |
| The Player summary derives findings separately from imported cash hands and graded drills, with sample counts and saved setup details for each source. It leaves out demo data and identified tournament hands. An optional model writes the narrative from aggregates, and the app supplies the evidence and drill targets. | Practice performance and short samples warrant different conclusions from observed cash play. Keeping the links and measurements in code makes the summary reviewable and keeps hand records local. |
| The Profile recommends one four-decision 50/50 block from recorded button opens, big blind vs button defense, heads-up flop c-bets or heads-up river wagers. The parser observes the opportunity at the hero's action and the card shows imported examples. | A repeated occurrence in a player's history is a reason to study it. A historical hand's result or coarse frequency is insufficient evidence for a decision-level EV claim. Recent losses in the corresponding practice deck can prioritize one of the matching topics. |
| Retest prefers unused exact practice states in both halves of the mix. Solver and estimate rounds identify their source in review. | A new deal tests whether the player recognizes the decision on its own and keeps the reference consistent within the deck. |
| Choose one pre-action question. An equity prompt wins for a closing call or a postflop equity estimate within ten percentage points of the price. A range prompt can follow a voluntary call or raise with distinguishable alternatives. | Each interruption has a decision to teach. Routine checks and obvious non-closing prices can flow directly into play. |
| Prepare pre-action questions during replay, then offer a Range question or Equity question button at the hero's turn. Present the popup when the player opens it or tries to act while an answer is pending. | The table stays readable for as long as the player needs. Question shortcuts follow the visible panel. |
| Hold the table for 500 ms at Normal after an answer or a hero action submission, and after the last card of each deal animation lands. Action buttons are disabled during the decision pause. | The answer closes before the next action becomes available, each deal has time to settle, and fast clicks or keys cannot rush into the next decision. |
| In Full Hand, a missed action or sizing pauses with the original decision state. The player picks which action the simulator applies. The training attempt is graded once at submission. | Either line starts with the same cards, stacks, pot and opponent state. An incorrect fold can be corrected before it ends the hand, and a correction preserves the original attempt in practice history. |
| A fold graded Correct offers Next hand in the live decision review. The simulator finishes the hand and records it before dealing again. | The player can review the decision and keep practicing without waiting for the remaining players to act. |
| Replay captures the table before a street closes or a pot pays out, then captures each deal and the result separately. Normal holds an opponent wager or call for about 1.9 seconds. The seat highlights as the player acts and keeps its action amount visible through the street. URL speed overrides apply to the opening room. | Players have time to read chip movements and amounts before cards or payouts advance the table. All-in runouts reveal each street in order, and navigating from an instant preview restores the player's speed setting. |

## Hand-history imports

| Decision | Reason |
| --- | --- |
| Decode uploaded files in the browser, then feed site-specific syntax into shared action and pot accounting. | UTF-16 WPN files and legacy currency and card formats can use the same stats path as PokerStars and GGPoker. |
| Track street totals separately from chips invested in the whole hand. Normalize explicit returns and the returns implied by legacy PartyPoker and 888poker exports. | A PokerNow call can include a blind or earlier wager. PartyPoker's legacy payout can include the winner's own uncalled amount. Both conventions must be accounted for before calculating profit. |
| Identify PokerNow hands by their exported IDs. Infer the exporting player from shown cards when possible and ask for a display name when the log leaves the seat ambiguous. Check that the chips collected equal the chips committed. | Hand numbers repeat across tables. Assigning a seat by roster order or accepting unbalanced pots can corrupt a player's stats even when a file appears to load. |
| Persist valid hands even when another file fails. List skipped files and hands in Profile and refresh matching older records on re-import. | A batch upload can succeed in part. The browser stores parsed data, so the source files are needed to correct historical parsing errors. |

Browser verification covered all seven import formats, 12 hands from the sample pack, a legacy UTF-16 WPN file, and 120 hero hands from a larger entry-only PokerNow CSV. The batch check verifies rejection feedback, persistence, deduplication, and re-import of older records. PartyPoker coverage uses legacy native examples. A current MyGame export still needs verification.

Public QA sources include the [fpdb cash game fixtures](https://github.com/jejellyroll-fr/fpdb-3/tree/ba0e6693368e61ebe03d4b29bd925d4021c89851/regression-test-files/cash), a [player-posted PokerCraft export](https://www.reddit.com/r/GGPoker/comments/1jdbes9), the [PokerNow Live Tracker fixture](https://github.com/LMC4S/pokernow-live-tracker/blob/000758ef2e3e6f24f99fd0438839f39466014dfa/tests/fixtures/sample_log.csv), and a [PokerProject session example](https://github.com/emerson-w/PokerProject/blob/4fb8b00054e5d3ba4cb3e2f3fce3d9cec962b723/data/demo1.csv).

## Testing

`node --test tests/*.test.mjs` covers each layer: range layout and widths, spot validation, legal actions, full-hand playthroughs, distribution invariants (totals 100, legal ids only, deterministic), directional sanity (for example, 72o folds more than AA, and the BTN opens wider than UTG at 9-handed), table sizes 2–10, chip conservation and unique cards over 1,000 simulated hands, opponent profile ordering (a Nit folds more than a Maniac), bidirectional explanations, the solver override path and the coaching adapter.
