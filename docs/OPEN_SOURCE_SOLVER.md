# Open-source solver verification

RangeLab prefers a reproducible open-source solve for the decision the player faced. When the available references have gaps, the trainer can use a lower-confidence reference or a training estimate. The review shows which source was used. Solver convergence applies to the configured tree and input ranges.

## Confidence in review

| Bars | Evidence |
| --- | --- |
| 3 | A verified solve matches the available action sizes, reached at most 0.25% pot exploitability, and has direct values for the displayed tree. |
| 2 | A matched reference has a limitation such as modeled input ranges, grouped sizes, weaker convergence, or unverified import provenance. |
| 1 | The benchmark uses an authored chart, a sampled tree with estimated continuations, an opponent tendency adjustment, or an illustrative fixture. A sizing estimate also lowers the review's displayed confidence when sizing is graded. |

The badge expands to show the source and reason. It appears after acting in the training rooms and alongside the strategy in Decision Graph study. It describes the current graded decision. The full-hand simulator can still use modeled opponents and estimated preflop lines.

## Current coverage

| Surface | Current source and coverage gap |
| --- | --- |
| Preflop grading and charts | 6-max 40, 100 and 200 BB zero-rake decisions on heads-up raising lines (first in, facing an open, a 3-bet or a 4-bet) are graded against a GTOpen preflop solve, at two bars because flop values come from its equity-realization model. See [tools/gtopen](../tools/gtopen/README.md). Other table sizes, stacks, small-blind first-in decisions and multiway lines still use authored 169-class charts, and range questions and simulated opponents still use the charts. |
| Postflop grading | The four flop c-bet drill boards are graded against precomputed full flop solves (postflop-solver, at most 0.2% of the pot in exploitability); see [tools/flop-packs](../tools/flop-packs/README.md). The bundled b-inary solver can attempt eligible heads-up turn and river nodes. Starts from RangeLab ranges and solves a restricted tree. Other spots can fall back to a sampled solver with estimated continuations. Some live trees also group positive-frequency extra wagers into the nearest displayed sizes. |
| Full Hand | Opponents use authored policies. A solver-only hand needs sampled actions and conditional ranges from a covered tree at each opponent and hero node. |
| Scenario Preview and Decision Graph | Share the strategy engine and its fallbacks. Model comparisons and related drills can fall back when matching references are unavailable. |
| Raise sizing | A matched wager can have a direct reference EV while a two- or three-action mix is rebuilt from a wider tree. Off-tree sizes use translation or estimates. Both must be distinguished from a direct, complete solution. |
| Profile | The 19-record river pack comes from the bundled solver at 100 BB with zero rake and RangeLab starting ranges. Imports and descriptive statistics are observed data. A GTO leak grade needs the matching game configuration and reference for the recorded decision. |

In the initial benchmark, the WASM adapter accepted requests for 4 of 15 built-in templates and 8 of 24 graph examples at 100 BB. All 12 requests returned a result with no wager projection in this sample. Reported exploitability was 0.17–0.19% of the street-start pot on rivers and 0.79–1.38% on turns under the previous turn target. These counts describe fixed sample decisions with the app's existing ranges and zero-rake solve configuration.

On two canonical turn spots, targeting 0.25% on the same tree reduced measured exploitability from 1.35% to 0.19% and from 0.95% to 0.22%. In the first spot, the small bet went from 23.2% to 0%. Those runs took about 4.3 and 2.0 seconds on this machine. The live turn adapter now uses the tighter target with its existing iteration cap. A player action waits up to eight seconds for an eligible reference, then uses the best result already available.

## Engine candidates

| Candidate | Why benchmark it |
| --- | --- |
| b-inary `postflop-solver` | Existing AGPL-licensed baseline for heads-up postflop, with reproducible river fixtures in this repository. The upstream project suspended development. Its optional card-bunching support is available for future comparison. RangeLab's bridge does not currently pass ranges for folded seats. [Project](https://github.com/b-inary/postflop-solver) · [Development status](https://github.com/b-inary/postflop-solver/issues/46) |
| TexasSolver | AGPL-3.0, native C++. Used offline as a second engine to cross-check postflop-solver on turn and river trees (console branch, revision `02c8021`). On five spots solved to 0.1% of the pot, the two engines' range frequencies agreed within 2.4 points; see [tools/texassolver](../tools/texassolver/README.md). [TexasSolver](https://github.com/bupticybee/TexasSolver) |
| `ucsandman/postflop` | Independent heads-up engine for comparison on equivalent trees. It documents best-response checks and a CLI/WASM interface. Verify rake configuration, ranges, wagers, and licensing for the pinned version before reusing output. [ucsandman/postflop](https://github.com/ucsandman/postflop) |
| GTOpen | Apache-2.0. Integrated for 6-max 40, 100 and 200 BB preflop through offline packs (revision `5983432`, `balanced` flop values, card removal). Its preflop solve values flop leaves with an equity-realization model, so references are labelled as modeled rather than complete solves. Its learned `leafnet` flop values were unstable between refreshes on CPU; see [tools/gtopen](../tools/gtopen/README.md). Its heads-up and three-player postflop solvers remain candidates for offline flop packs. [GTOpen documentation](https://github.com/MatthewPDingle/GTOpen) |

The reviewed projects did not establish a single open-source engine with verified deep-stack six-max preflop and postflop coverage for all of RangeLab's current configurations. Compare engines per supported game type. A vendor claim, a runtime benchmark, or an `exact` flag from a matching JSON record doesn't establish strategy quality by itself.

## Validating a new solver or pack

1. Pin the source revision, build hash, license, input tree and output schema. Record seat count, live seats, positions, each stack, blinds, rake rate and cap, board, exact action amounts and starting combo weights. Source drift or a changed condition invalidates the match.
2. Run the same heads-up test trees through at least two independent solvers. Compare payouts, action EV and convergence or a best-response check. Evaluate near-indifferent actions by EV and uncertainty before treating different mix percentages as disagreement. For a multiway tree, measure each seat's gain from a unilateral deviation and check that conclusions hold across runs.
3. Store the solved node and its actions directly. For a wager absent from the reference, a new solve can give direct EV. The current sizing model labels estimated EV when it has to translate from neighboring sizes.
4. Run coverage checks through live training, both parts of a 50/50 mix, scenario edits, graph study, range questions, and imported hands. Exercise missing data, failed solves, off-tree actions, and unsupported table sizes. Confirm that every downgrade uses the corresponding lower confidence and preserves the original grade if a stronger solve arrives late.

Offline, versioned solution packs fit the current static hosting model. They can be built in advance from approved open-source engines and served alongside the app without sending imported hand histories to a solve service.
