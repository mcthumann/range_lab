# Can a language model explain the solver? (test, 2026-11-29)

**Question (Cole):** given the full hand context and the solver solution, does a language model explain *why* the solver plays a spot the way it does (frequencies, bluffs, blockers, range vs. range, exploits) well enough that the gain over RangeLab's template text is obvious?

**Short answer:** yes for Sonnet 5.5 and Opus 5.5, with two conditions. The gain is obvious when the model gets per-combo solver data (what similar hands in your range do at the same node); without it the models mostly restate the numbers. And they explain the data well, but they do not *understand* the solver beyond it: they never derived a reason the data didn't show, and the one blocker story in the set (TT and 88 block the bluffs, JJ does not) was missed by all three. Haiku 5.5 is cheap but shallow and made the most errors.

## Setup

- 11 spots from the app's own spots, chosen to be non-trivial: river bluff-catch (strong and marginal), river thin value, river missed-draw bluff, turn probe with a combo draw, turn barrel with a gutshot, monotone flop with the nut-flush blocker, a three-way wet flop, a preflop A5s 3-bet, and two exploit spots (thin value vs. a Calling Station, TPTK bluff-catch vs. a Nit).
- 8 spots are exact solves from the app's WASM solver (postflop-solver, DCFR); 3 are the app's built-in flop and preflop estimates.
- Each spot was exported as JSON (`tools/ai-coach-eval/export-spots.mjs`): the spot, strategy with frequencies and EVs, both ranges by hand kind, the range read, the app's decision factors, data caveats, the exploit model when used, the hero's range-wide strategy, and (exact solves only) the solver strategy for ~176 other combos in the hero's range at the same node.
- One system prompt for every spot (`tools/ai-coach-eval/coach-prompt.md`): explain why, grade the hero's choice by EV, discuss the exploit, use only numbers from the data, 120–220 words.
- Models: Haiku 5.5, Sonnet 5.5, Opus 5.5. There is no Anthropic API key on the laptop, so each model ran as a Claude Code sub-session that only read the JSON and wrote text. The output should be close to a raw API call, but not identical.
- Every claim in every explanation (33 AI + 11 template) was checked against the JSON and the per-combo table.

## Results

| | Spots with a factual error | What the errors were | Depth |
|---|---|---|---|
| Template (today) | 2 of 11 | Tells JJ it has "about 67% equity" when the solver says 31.2% (it uses the range-read shares as equity); calls JT's bluff "a close bet" when checking is 0% and loses 1.49 bb | No mixing reasons, no combo comparisons, ignores the player type entirely |
| Haiku 5.5 | 2 of 11 (3 errors) | Gives AJ on J-T-9 an open-ended straight draw it doesn't have; adds a 27.5% figure to the wrong groups; flags correct data as "contradictory" | Mostly restates the numbers |
| Sonnet 5.5 | 1 of 11 | A "backdoor heart draw" on the turn with only three hearts | Good: combo comparisons, sizing logic, flags bad data |
| Opus 5.5 | 1 of 11 (plus 1 unsupported claim) | "Only the best top pairs can raise" when Q8 to Q4 shove about 70% at that node; says the big bluff gets "slightly more folds" with no fold data | Best: combo comparisons, derived numbers (check EV = 5.1% × 22 bb), the clearest caveats |

Every number the Sonnet and Opus explanations quoted from the JSON was right. Their errors were poker reasoning added on top of the data, not misread numbers.

## What the models did that the template can't

- **Explained a mix with the data.** On the turn probe (KhQh on Qc 9h 4s Th), Sonnet and Opus both found that KsQs, the same top pair without the heart draw, calls 99.9%, while KhQh raises 29.4%. So the flush draw is what makes raising possible. The template says "It is a mix, so raising is fine some of the time too."
- **Found what separates bets from checks.** In the thin-value river, AQ and QJ bet small while QT and Q8 check 100%: the kicker decides it. In the missed-draw river, KJ, KT and the ace-highs check while JT, K4s and T8 bluff: showdown value decides it.
- **Graded the choice in big blinds.** For example, "your fold gave up about 0.46 bb, and the edge over the price is under one point of equity."
- **Called out bad model output instead of rationalizing it.** All three noticed that the Nit exploit makes TPTK shove 32.7% into a player the app itself describes as betting a top-heavy, under-bluffed range. Opus and Haiku also noticed that against the Station, the highest-EV size (75% bet, 20.19 bb) is chosen less often than the small bet.

## Side by side

**JJ facing a 17 bb river bet into 39 bb (Qd 7s 2c 9s 3c), hero folded.** Solver: call 98.3% (+0.46 bb), fold 1.7%. Equity 31.2% vs. 30.4% needed.

- Template: "…is a clear call… You have about 67% equity against the 30% the pot odds ask for." (wrong equity, and a 0.8-point edge is called "clear")
- Opus: "Folding was a small mistake… your fold gave up about 0.46 bb… You need 30.4% equity. You have 31.2%, just enough… TT has 29.6–30% equity and splits close to 50/50… 88 has about 26% and folds roughly 68%. JJ is right at the point where your bluff-catchers start to call."
- What no model said: TT and 88 block the opponent's T9s and 98s bluffs, and JJ blocks none of them. That is part of why JJ calls and TT doesn't.

**AQ bluff-catching the same river vs. a Nit (exploit mode), hero called.**

- Template: "…is a close call… It is a mix, so going all-in is fine some of the time too." (no mention of the Nit)
- Sonnet: "By the numbers the all-in is worth 34.02 bb against 32.65 for your call… I would not trust that gap. The model describes the Nit as someone who… rarely bluffs… if he rarely bluffs, his bet is mostly value, and a raise with one pair mostly folds out the few hands you beat while the better hands call."

**JT missed draw, checked to on the river.** Solver: bet 100% (75% pot 58.8%, 33% pot 35.7%, shove 5.5%); check is worth 1.49 bb less.

- Template: "…is a close bet… Checking leaves the pot at its current size."
- Opus: "Checking was a clear mistake… the 1.12 bb check EV is just that 5.1% share of the 22 bb pot… KJ and KT (about 20% and 16% equity) and the ace-highs check 100%, because they win often enough at showdown to keep. Your range bets about 56% overall, and your bluffs come from the hands with the least showdown value."

## Cost and speed (current list prices)

The spot JSON was about 12k input tokens, mostly the per-combo table. Output was about 300 words, plus thinking.

| Model | Per explanation | Per 1,000 |
|---|---|---|
| Haiku 5.5 ($0.10 / $0.50 per M) | ~$0.002 | ~$2 |
| Sonnet 5.5 ($2 / $10 per M) | ~$0.04 | ~$40 |
| Opus 5.5 ($4 / $20 per M) | ~$0.08 | ~$80 |

Cutting the combo table to the 20–30 combos that matter (same class, same hand kind, neighbors) would bring the input to about 4k tokens, or about $0.02 per explanation on Sonnet. Asking only on the spots `explanationNeed()` already flags (mixed, counterintuitive, range-driven) is a fraction of all decisions. Expect a few seconds on Sonnet and about 5–15 s on Opus, so fetch it in the background after the player acts.

## Recommendation

It's worth building as an optional "Deep dive" under the template text, not as a replacement:

1. Use Sonnet 5.5 by default. It matched Opus on errors at half the price. Opus is optional for flagged spots. Skip Haiku.
2. Send a trimmed per-combo table with every exact solve. That data is the quality gain. River tables are cheap (176 combos solved in about 12 s in Node, and fewer would be needed). Turn tables took 3–4 minutes here, so they need fewer combos or a precompute.
3. Check every number in the reply against the JSON before showing it, and drop or flag any reply that quotes a number the data doesn't contain. It's cheap, and it catches the main failure mode.
4. Fix the app's own bad signals first, or the model will spend its words arguing with the app (see below).

## Issues the test turned up in the app

- **Template equity bug (`src/insight.js` `numbers()`).** On the river it reports `ahead + close/2` of the range read as equity. For JJ that gives 67% when the solver's showdown equity is 31.2%. The read counts combos as "ahead" without weighting them by how they play, and it uses the unnarrowed range.
- **"Close" label (`whyBest`).** A spot that bets 100% split across two sizes (58.8% + 35.7%) is called "a close bet" because only the single largest action is compared with 60%.
- **Nit exploit (`calculateExploitStrategy`).** Facing a bet with 76%+ equity, it adds EV to raises, so TPTK shoves 32.7% against a Nit. That is the opposite of the app's own note ("over-fold medium hands"). The equity is still measured against the modeled range, not a nit's range.
- **Station exploit frequencies.** The highest-EV size gets 34.5% and the smaller bet gets 61.7%, because the weights start from the GTO frequencies.
- **Weak top pairs shove about 70% in the river bluff-catch node** (Q8 to Q4). This is probably an artifact of ranges that are not narrowed by earlier streets. It is worth checking before any explanation, AI or template, tries to justify it.
