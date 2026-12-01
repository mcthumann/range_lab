# GTOpen preflop packs

`data/solver-packs/gtopen-preflop-6max-<stack>bb.json` each come from one preflop solve with
[GTOpen](https://github.com/MatthewPDingle/GTOpen) (Apache-2.0). `src/gtopen-preflop.js`
serves them to the solver router, loading the pack for the current stack depth on demand.

| Pack | Game file | Iterations | Summed best-response gap |
| --- | --- | --- | --- |
| 40 BB | `game-6max-40.json` | 100 | 0.0275 BB |
| 100 BB | `game-6max-100.json` | 100 | 0.0206 BB |
| 200 BB | `game-6max-200.json` | 100 | 0.0600 BB |

## What it covers

6-max, zero rake, card removal on. Sizes match RangeLab's buttons: opens to 2.5 BB
(the small blind to 3), 3-bets to 3x in position and 4x out of position, 4-bets and later
2.25x in position and 2.5x out of position, plus an all-in at every decision. No limps.

The pack holds every decision on a line where only two players put chips in voluntarily:
first in, facing an open, facing a 3-bet, facing a 4-bet, and so on. For each of the 169
hand classes it stores each action's frequency and EV in BB. A decision gets a GTOpen
reference only when the table size, stack, rake, pot, price, positions and every legal
action size match a solved node. Anything else falls back to the authored chart.

GTOpen solves the preflop tree with CFR. Pots that reach the flop are valued by its
`balanced` model: pairwise all-in equity scaled by fitted, position-aware realization
weights, with the pot conserved; multiway pots use its coupled-deck equity model. That is
why the review shows two bars, not three: the preflop strategy is solved, but what happens
after the flop is modeled.

GTOpen's `leafnet` mode (a learned correction trained on exact flop solves) was tried first
and rejected for now. On this 4-core CPU it refreshes the correction every 100 iterations at
about 2 minutes each, and the values swung between refreshes: AA's UTG open EV went from
7.0 BB at 100 iterations to 15.4 BB at 200, and the summed best-response gap rose after
every refresh. Revisit it with a GPU or a longer run.

The small blind's first-in decision is not covered because RangeLab lets the small blind
complete and the solve has no limps.

## Rebuilding

1. Clone GTOpen and apply `action-values.patch` (adds `PreflopSolver::action_values`, the
   per-action EV of every hand class at a node). Copy `rangelab_export.rs` to
   `crates/solver/examples/`.
2. Build with the Rust version GTOpen pins (1.98 as of revision `5983432`):
   `cargo build --release -p solver --example rangelab_export`.
3. Solve from the GTOpen checkout (it reads `cache/`). On a 4-core CPU an iteration takes
   about 6 s:
   `./target/release/examples/rangelab_export game-6max-100.json 400 0.005 raw.json`
   The exporter writes `raw.json` every 100 iterations and stops early when the summed
   best-response gap falls below the target (in BB).
4. Convert: `node tools/gtopen/to-pack.mjs raw.json data/solver-packs/gtopen-preflop-6max-100bb.json <GTOpen revision>`.

Other table sizes or stacks need their own game file and pack, and a matching entry in
`GTOPEN_PACKS` in `src/gtopen-preflop.js`.
