# Solver data and coaching endpoints

The built-in preflop charts and flop strategy are training estimates. Eligible heads-up turns and rivers can use the bundled live solver. Imported solver output can supply exact-node records, and a coaching endpoint can supply explanations. Reviews identify the strategy source.

## Profile river practice

The bundled `data/solver-drills/river-100bb.json` reference solves a river subgame heads-up at a six-seat table, 100 BB starting depth and zero rake. The base node has CO versus BB, a 22 BB river pot before the BB's 17 BB wager, and 87 BB behind for the CO. The deck varies visible cards or wager size. The ranges are RangeLab's position and profile presets. The solver tree starts on the river and treats these presets as given. These solves apply to that tree and its starting ranges.

`node tools/build-river-drill.mjs` generates the exact cards, match keys, legal sizes, frequencies, EV, solver build hash and convergence metadata. The bundled sizing menu for the river is 33%, 75% and 150% bets with a 3× default raise, plus the observed wager and exact legal hero actions inserted by the adapter. Each published record must stay within 0.25% of the starting pot in exploitability, and the generator requires four examples on each side of the practice mix. EV uses the units and normalization of the solver adapter. See [b-inary's explanation of exploitability](https://github.com/b-inary/postflop-solver/discussions/43).

The 100 BB button-open, big-blind defense and flop c-bet decks use the app's estimates unless an imported dataset covers both halves of their mix. A rake-matched cash pack needs a licensed or reproducible solver export that documents the table, rake rate and cap, sizes, both starting ranges and exact action line. See [GTO Wizard's cash-game custom-solve inputs](https://help.gtowizard.com/how-to-build-custom-solutions/).

## 1. Solver datasets (exact frequencies and EV)

### Dataset format

```json
{
  "name": "My PioSolver 100bb SRP pack",
  "spots": [
    {
      "match": { "...": "strategyMatch(state) for the node, see below" },
      "actions": [
        { "id": "check",     "size": 0,    "frequency": 18, "ev": 7.12 },
        { "id": "bet-small", "size": 2.15, "frequency": 74, "ev": 7.39 },
        { "id": "bet-large", "size": 4.88, "frequency": 8,  "ev": 7.31 },
        { "id": "all-in",    "size": 97.5, "frequency": 0,  "ev": 1.2 }
      ],
      "summary": "optional override for the coaching summary",
      "pivot": "optional override for the flip-the-action hint",
      "source": "optional label shown under the distribution"
    }
  ]
}
```

Rules, enforced by `createDatasetProvider()` and the engine:

- `frequency` is a percentage from 0 to 100. Each record's frequencies must total exactly 100. `ev` is in BB and must be finite.
- A record is used only when it lists **every** legal action at the node, with the same `id`s and the same `size`s that `legalActions(state)` produces. If anything differs, the engine falls back to the estimate instead of showing a half-matched mix.
- `match` is `strategyMatch(state)`: street, spot type, table size, players in the pot, positions, stacks, rake, pot, to-call, hero cards, board, texture, ranges, bet sizes and action history. Records are therefore **per exact hand and node**. Two records with the same `match` are refused. Older records without `rakeRate` and `rakeCapBB` describe a zero-rake node.
- Any `pro`/`con` you include on an action replaces the generated text for that action.

### Wiring a dataset in

```js
import { calculateStrategy, createDatasetProvider } from './src/strategy.js';
const dataset = await (await fetch('./data/solver/my-pack.json')).json();
const solver = createDatasetProvider(dataset);
const result = calculateStrategy(state, solver);   // result.exact === true where a record matches
```

A provider is just `(state) => record | null`. When integrating a new engine, register its adapter in the list passed to `createSolverRouter` in `src/app.js`. The router provides one synchronous lookup for grading, study, scenario edits, and sizing.

```js
const adapter = {
  lookup: (spot) => engine.provider(spot),  // The cached record for this decision, or null
  status: (spot) => engine.status(spot),    // { state: 'idle' | 'solving' | 'solved' | 'skipped' }
  solve: (spot, options) => engine.solve(spot, options), // Cache a match, respecting options.timeoutMs
};
```

For a precomputed pack, only `lookup` is needed. Adapters can declare the highest confidence they produce with `ceiling` (defaults to three). The router checks legal actions and sizes, prefers the highest available confidence, and uses registration order to break ties. A rejected request leaves other sources eligible. Mixed drills can keep one reference across the whole round when a stronger source only covers part of the deck.

User-imported files establish an exact-node match. The shipped verified pack and bundled live adapter add trusted provenance in code. For a new verified source, qualify the engine and its data before setting `solverOrigin: 'verified'`. Supply measured `solverMeta.exploitabilityPct` and mark modeled ranges, projected wagers, or estimated tree values in the metadata. See [confidence criteria and validation checks](OPEN_SOURCE_SOLVER.md).

### Converting solver exports

PioSolver and GTO+ export in several formats (UPI scripts, CSV, node-viewer copy). `tools/solver-import.mjs` takes a small, solver-neutral **node export** that you can fill from either tool's aggregate strategy for a node:

```json
{
  "spotId": "flop-dry-cbet",
  "solver": "PioSolver 3",
  "bigBlind": 10,
  "frequencyUnits": "fraction",
  "actions": [
    { "name": "CHECK",     "freq": 0.18, "ev": 71.2 },
    { "name": "BET 21.5",  "freq": 0.74, "ev": 73.9 },
    { "name": "BET 48.8",  "freq": 0.08, "ev": 73.1 },
    { "name": "ALLIN 975", "freq": 0.0,  "ev": 12.0 }
  ]
}
```

- `spotId` names a RangeLab spot. The converter builds the exact `match` for you.
- `bigBlind` is how many solver chips make 1 BB (Pio trees often use 10 or 20). Sizes and EVs are divided by it.
- `frequencyUnits` is `fraction` (0 to 1, the default) or `percent`.
- Action names: `CHECK`/`X`, `FOLD`/`F`, `CALL`/`C`, `BET <size>`/`B <size>`, `RAISE <size>`/`R <size>`, `ALLIN`/`JAM`. Bets snap to the nearest of `bet-small`, `bet-large` and `all-in`, and the converter warns if a size is more than 10% off. If that happens, change the spot's `betSizes` to match your tree.
- Legal actions missing from the solver tree get 0% and a warning.

```bash
node tools/solver-import.mjs exports/*.json > data/solver/my-pack.json
```

`data/solver-examples/` contains three **illustrative** node exports and the dataset they convert into. Their numbers are made up to show the shape, they are labelled that way in their `source`, and they must not be presented as real solves.

## 2. LLM coaching endpoint

`createCoachingProvider(endpoint, fetch?)` returns `async (state, strategy, { signal }) => coaching`.

**Request** (`POST`, JSON):

```json
{ "spot": { "...": "strategyMatch(state)" }, "strategy": { "...": "the full calculateStrategy() result" } }
```

**Response**, which must be JSON:

```json
{
  "summary": "Why the mix lands where it does…",
  "pivot": "The one change that flips the leading action…",
  "actions": [ { "id": "bet-small", "pro": "force toward…", "con": "force away…" } ]
}
```

`summary` and `pivot` are required strings. Invalid `actions` entries are dropped. A non-2xx status or a malformed body rejects the promise, so the UI can keep the generated explanation. The coach can only change the words. Frequencies and EVs always come from the engine or a solver dataset.

Use the coaching fields to explain the relevant price, ranges, blockers, and trade-offs for the current decision. Leave action frequencies and EV in the chart data.

Keep API keys on the server side of the endpoint. The browser only ever sees your endpoint URL.

## Player Profile summary

The Profile uses the same optional coaching URL. On explicit generation, it posts a JSON object with `task: "profile-summary"`, a short `instruction`, and `evidence`. Evidence contains separate imported and trainer sample counts, recorded table settings, and locally calculated findings with their denominators. It excludes hand histories, hole cards, screen names, filenames, and winnings. Handle this task separately from single-decision coaching and return `{ "summary": "Plain-language summary of the supplied evidence." }`.

Without an endpoint, browsers supporting the Prompt API can generate the text with their on-device model. The Profile shows its local evidence and drill links regardless of model availability. [Chrome Prompt API](https://developer.chrome.com/docs/ai/prompt-api)
