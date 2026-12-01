# Open-source solver verification

RangeLab's target is a grade based on a reproducible open-source solve for the decision the player actually faced. Solver-only means that action frequencies, action EV, sizing EV, opponent decisions, range questions, and GTO leak evidence use that source wherever they claim equilibrium play. An uncovered decision remains ungraded. Solver convergence applies to a specified game tree and input ranges.

## Current coverage

| Surface | Current source and coverage gap |
| --- | --- |
| Preflop grading and charts | Authored 169-class charts and sizing estimates. Needs solver-generated strategy, EV, and ranges for the relevant 6-max stack, rake, and action options. |
| Postflop grading | The bundled b-inary solver can attempt eligible heads-up turn and river nodes. Starts from RangeLab ranges and solves a restricted tree. Other spots can fall back to a sampled solver with estimated continuations. Some live trees also group positive-frequency extra wagers into the nearest displayed sizes. |
| Full Hand | Opponents use authored policies. A solver-only hand needs sampled actions and conditional ranges from a covered tree at each opponent and hero node. |
| Scenario Preview and Decision Graph | Share the strategy engine and its fallbacks. Model comparisons and related drills can fall back when matching references are unavailable. |
| Raise sizing | A matched wager can have a direct reference EV while a two- or three-action mix is rebuilt from a wider tree. Off-tree sizes use translation or estimates. Both must be distinguished from a direct, complete solution. |
| Profile | The 19-record river pack comes from the bundled solver at 100 BB with zero rake and RangeLab starting ranges. Imports and descriptive statistics are observed data. A GTO leak grade needs the matching game configuration and reference for the recorded decision. |

The shipped WASM adapter accepted requests for 4 of 15 built-in templates and 8 of 24 graph examples at 100 BB. All 12 requests returned a result with no wager projection in this sample. Reported exploitability was 0.17–0.19% of the street-start pot on rivers and 0.79–1.38% on turns. These counts describe fixed sample decisions, with the app's existing ranges and zero-rake solve configuration.

On two canonical turn spots, targeting 0.25% on the same tree reduced measured exploitability from 1.35% to 0.19% and from 0.95% to 0.22%. In the first spot, the small bet went from 23.2% to 0%. Those runs took about 4.3 and 2.0 seconds on this machine. This makes convergence a release criterion and supports precomputing strict results before mobile practice.

## Engine candidates

| Candidate | Why benchmark it |
| --- | --- |
| b-inary `postflop-solver` | Existing AGPL-licensed baseline for heads-up postflop, with reproducible river fixtures in this repository. The upstream project suspended development. Its optional card-bunching support is available for future comparison. RangeLab's bridge does not currently pass ranges for folded seats. [Project](https://github.com/b-inary/postflop-solver) · [Development status](https://github.com/b-inary/postflop-solver/issues/46) |
| `ucsandman/postflop` and TexasSolver | Independent heads-up engines for comparison on equivalent trees. `ucsandman/postflop` documents best-response checks and a CLI/WASM interface. Verify rake configuration, ranges, wagers, and licensing for the pinned version before reusing output. [ucsandman/postflop](https://github.com/ucsandman/postflop) · [TexasSolver](https://github.com/bupticybee/TexasSolver) |
| GTOpen | Apache-2.0 candidate for offline heads-up and three-player postflop solves. Three-player support is beta and needs separate quality checks. Its documentation describes modeled preflop terminal values and a flat-calling bias. That preflop model falls outside the solver-only requirement. [GTOpen documentation](https://github.com/MatthewPDingle/GTOpen) |

The reviewed projects did not establish a single open-source engine with verified deep-stack six-max preflop and postflop coverage for all of RangeLab's current configurations. Compare engines per supported game type. A vendor claim, a runtime benchmark, or an `exact` flag from a matching JSON record doesn't establish strategy quality by itself.

## Release acceptance

1. Pin the source revision, build hash, license, input tree and output schema. Record seat count, live seats, positions, each stack, blinds, rake rate and cap, board, exact action amounts and starting combo weights. Source drift or a changed condition invalidates the match.
2. Run the same heads-up test trees through at least two independent solvers. Compare payouts, action EV and convergence or a best-response check. Evaluate near-indifferent actions by EV and uncertainty before treating different mix percentages as disagreement. For a multiway tree, measure each seat's gain from a unilateral deviation and check that conclusions hold across runs.
3. Store the solved node and its actions directly. Sample opponent actions from its distribution. For a wager absent from the reference, either solve a new tree containing that wager or withhold its grade. Keep unsupported nodes and synthetic examples out of GTO accuracy and leak totals.
4. Run coverage checks through every player entry point, including live training, both parts of a 50/50 mix, scenario edits, graph study, range questions, and imported hands. Exercise missing data, failed solves, off-tree actions and unsupported table sizes. The expected outcome is an unavailable grade with no estimated EV.

Offline, versioned solution packs fit the current static hosting model. They can be built in advance from approved open-source engines and served alongside the app without sending imported hand histories to a solve service.
