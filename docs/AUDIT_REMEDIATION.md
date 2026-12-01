# RangeLab audit remediation

This records decisions made in response to the December 1, 2026 software-team report. RL-10 was reserved in that report.

| Finding | Change and rationale |
| --- | --- |
| RL-01 | Preserve the actual decision, ranges, street-start range, and line when opening Scenario Preview. The heads-up solver uses the street-start range and replays the current street. The sampled model uses the range already conditioned on the line. Solver cache entries keep those inputs distinct. Choosing a different preset or editing a matrix deliberately changes that side's range. Graph examples use the same evaluator with their own visible assumptions. The broadway monotone BB example uses a check-only baseline in the sampled heads-up single-raised-pot model. Leads outside that reference are available to play and are ungraded. |
| RL-02 | Evaluate the paired-river example against the opponent's continuing range after the turn raise. A weak two pair can win at showdown against hands that fold to a bet. Regression coverage checks that checking is supported by both the sampled model and the bundled heads-up solver. |
| RL-03 | Explain what a bet earns from worse calls or better folds, and what a final-street call wins against bluffs. Label examples as possible responses when the solver exposes frequencies and EV but lacks combo-level calls or folds for the opponent. Keep action frequencies in the graphic. |
| RL-04, RL-05 | Use one authored 169-class chart across play, the simulator, range review, and the quiz. The 100 BB reference opens approximately 22.1% in HJ and 29.0% in CO. BB versus a BTN 2.5 BB open has positive defense weight on low suited connectors including 54s and 65s. Source notes appear below. |
| RL-06 | Distinguish chart, starting preset, custom, and line-conditioned weights. Round modeled range labels for display, account for visible card removal, and separately mark the hero hand if it had to be retained outside the model. Actions narrow weights and new cards remove combinations. |
| RL-07, RL-08 | Express EV in additional BB at the current decision with folding as the zero baseline. Mark matches to displayed precision so a mix can use different frequencies even when EVs round to the same number. The first-in shove uses its own estimate based on possible calls, folds, pot and equity. Its estimate is outside the chart's normal-size EV comparison, so it does not assign a fabricated missed-EV cost. |
| RL-09 | Teach open-or-fold first in outside the blinds. Keep SB completes, heads-up BTN completes, and overlimps where applicable. The change summary reports the current legal action set. |
| RL-11 | Show and score range feedback before unlocking poker actions. The range score has its own denominator. The strategy mix stays hidden until a poker action is submitted. |
| RL-12 | Hold each decision review until the player continues. In Full Hand, review comes before opponent playback. A correct fold settles the previous hand then advances directly when the player selects Next hand. |
| RL-13 | Keep the raise amount blank until the player drags, swipes, or types a valid amount. On touch screens, horizontal swipes move the current selection while the sizing panel is open. Pot landmarks give the player a scale without revealing the recommended size, which appears in review. For raises, the landmark counts the call before measuring the pot and includes prior committed chips in the displayed raise-to total. |
| RL-14 | Clicking the current room preserves the hand. Leaving an active Full Hand asks before discarding it. Scenario Preview indicates that changes are for study. |
| RL-15 | Distinguish hands with graded decisions, completed full hands, and total decisions. Keep range questions separate, reconcile the saved leak drill counts across Profile and the rooms, and reserve recurring leak language for sample-based findings. Imported hands and completed training hands have distinct counts. |
| RL-16 | Require 30 hands in one position before showing positional BB/100 and 100 settled full hands before showing session BB/100. Require 24 postflop bets, raises or calls including at least five calls for aggression factor. The displayed ratio is bets plus raises divided by calls. Rating requires 30 hands or 30 decisions and smooths the most recent 100 of each available source. |
| RL-17 | List all imported hands with pagination. Show the featured count and threshold for Key Pots. Paste and files pass through the same parser and deduplication on the device. Study spot opens a modeled exercise from a record's cards and pot. |
| RL-18, RL-19 | Anchor review controls inside the dialog and keep verdict animation clear of the teaching content. Put expandable session stats in the layout with wrapping labels. Draw Map edges behind opaque nodes. Grouped folds have a text label. Round model SPR to hundredths. Skip is offered during an active replay with meaningful time left. Keep phone range matrices readable, provider tabs wrapped, and hand cards compact. |

## Model and data references

The preflop chart is authored for RangeLab and reflects a six-max cash baseline. Adjustments for stack, table size, position, and available cards are training estimates. Exact preflop comparisons require the same stack, rake, open size, and action tree. The report's reference solver export was unavailable for validation.

The CO A♦5♦ 100 BB shove estimate is −1.67 BB under the implementation's calling assumptions. The Q♠7♠ paired-river regression uses a representative turn-raise range because the original live range snapshot was unavailable. Six canonical spots cover study, trainer, and preview normalization with identical inputs.

- Preflop range shape, solver assumptions, and blind defense. [GTO Wizard preflop range morphology](https://blog.gtowizard.com/preflop-range-morphology/) · [GTO Wizard solution settings](https://blog.gtowizard.com/status-and-info-about-our-solutions/) · [GTO Wizard BB vs BTN cash example](https://blog.gtowizard.com/crush-3-bet-pots-oop-in-cash-games/)
- Postflop monotone boards and final-street value and bluff incentives. [GTO Wizard monotone flops](https://blog.gtowizard.com/maximizing-value-on-monotone-flops/) · [GTO Wizard river play](https://blog.gtowizard.com/principles-of-river-play/)
- Heads-up turn and river references use the bundled engine when the action line and sizes are supported. Other spots can use a sampled and restricted tree. [Postflop Solver](https://github.com/b-inary/postflop-solver)

## Verification

- `node --test` passed 229 tests. `node scripts/build.mjs --pages` built the project site and included the new shove module in the service worker cache.
- Local Chrome checks covered phone and desktop review, a 30-second pause before continuing, correct Full Hand folds, and the Map labels. At 390 and 400 pixels all seven import guides fit and remained selectable.
- The audit's original import file was unavailable. A five-hand fixture based on the bundled PokerStars sample exercised the same IDs. All five appeared after paste and reload, and Key Pots displayed four with the selection rule. The paste generated no network POST containing hand data.
- Repeated the range feedback, 30-second review, Full Hand fold and replay, and five-hand paste checks on the public Pages site. Reproduced the older Key Pots view by holding a pre-audit tab open across a service worker update. Added the build label and update prompt so this case is visible. Verified that reloading keeps prior imports and that the installed build can still open offline.

## Hosting scope

The project URL returned HTTP 200 and the bare owner URL returned HTTP 404. A redirect at the bare URL requires a GitHub Pages user site in the separate `mcthumann.github.io` repository. The RangeLab repository publishes its project path. [RangeLab project site](https://mcthumann.github.io/range_lab/) · [GitHub Pages repository requirements](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site)
