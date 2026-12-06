# The Coach: a Socratic poker tutor

RangeLab's Coach tab is a tutor that knows your game and teaches by asking. It replaces the Decision Graph tab. The other tabs drill and grade; the Coach talks. It opens with a spot from your own play, asks what you were thinking, lets you reason it out, and only then shows the hand, the strategy and the range. The decision map is still there, but as something the Coach shows inside the conversation, not a screen you navigate.

The full design, with costs and options for the model voices, is in the [RangeLab Coach design doc](https://claude.ai/artifact/9JbXtZcNoykCgeVXVM7Tj6).

## What it should feel like

- **It starts with you.** "13% of your 8 trainer decisions here were in the strategy. Let's look at a spot you missed: BB with K♣ 7♦."
- **It asks before it tells.** You pick the way you were thinking ("My hand is too weak to call"), and it answers with a question: "Weak against what range, though?"
- **It measures one thing with you.** The price of the call, how often a bet has to work, how wide their range is, who acts last. Real numbers for this hand, worked out in front of you.
- **It shows the evidence.** Your cards as tiles, the strategy mix with its source, the opponent's range on a 13×13 grid, and where the spot sits on the map.
- **It shows what moves the decision.** "If you had K9o, would the strategy call more often?" Then the two hands side by side.
- **It checks transfer, not memory.** One similar hand, not a ten-question quiz.
- **It closes the loop.** The takeaway goes in your lesson plan, and the Coach shows your accuracy in that spot before and after.

There are no timers, no scores and no right/wrong badges. Replies are suggestions in a chat, and "Just tell me" is always one of them.

## How it is built

The expertise is plain code. A language model is only ever the voice.

| Part | File | What it does |
| --- | --- | --- |
| Player profile | `src/coach-profile.js` | Builds leaks (with sample sizes), strengths, per-spot accuracy trends and the lesson history from imported hands, trainer hands, graded decisions, the mistake bank and the lesson log. |
| Curriculum | `src/coach-curriculum.js` | For each of the 24 curriculum spots: the idea, the common ways of reasoning, and a Socratic reply to each. No numbers. |
| Lesson engine | `src/coach-lessons.js` | Picks the next lesson, finds the teaching hand (the player's own hand furthest from the solver), computes every fact, and runs the conversation as a small state machine (`startLesson`, `advanceLesson`). |
| Voice | `src/coach-voice.js` | The plug-in point for model voices and the number check. Today the voice is the engine's own sentences. |
| Coach tab | `src/coach-ui.js`, `coach.css` | The chat, inline cards (hand, mix, range, comparison, map slice) and the "Your game" panel. |

### Ground truth

Every frequency, EV, equity and price comes from `calculateStrategy` with the same solver router the trainer grades with (preflop solver packs, flop packs, the live solver or the labelled estimate). Each card says which source it used. Every coach message carries the `facts` it was written from, and `isGrounded()` checks that a reply's numbers are among them. A model reply that adds a number of its own is dropped and the engine's sentence is shown instead.

### A lesson

1. **Your read.** The leak and the evidence, then the teaching hand as a card. "Which of these is closest to what you are thinking?" A first lesson opens with one line on how the Coach works.
2. **The numbers.** The player's line of thought picks one measurable concept: `price`, `strength`, `position` or `foldEquity`. Number questions offer plain bands (under 33%, 33% to 50%, over 50%), a hint that sets up the sum without the answer, and "work it out for me".
3. **Your call.** "Knowing that, what do you play?" Every legal play is offered in table order (fold, check, call, bet, raise, all-in), so neither the list nor its order gives the answer away.
4. **Reveal.** How the player's play sits in the strategy, then the mix with `lesson.js`'s reason sentence, and the opponent's range (folded away) for preflop spots facing a raise.
5. **What changes it.** One card changed (suitedness or the second card), solved, with a "more, less or the same?" question first.
6. **Your turn.** A similar hand: "What do you do?" The answer is the strategy's mix, not a grade.
7. **Close.** A summary card with how many reads matched the strategy, the takeaway logged (`rangelab.coachLog`), and the next lesson, practice of the spot, the map slice, or any topic.

**The scene.** The Coach tab deals the lesson's newest hand on a felt (your seat at the bottom with your cards, the opponent's seat marked, the board and pot in the middle), and the Coach, a purple poker chip with gold inserts, a dealer's visor and a smirk, pops up over the table in a chat window: on the right on desktop, as a sheet over the lower table on a phone. "Your game" slides in from the side behind the person button (its badge counts leaks), the shuffle button picks a different lesson, and the fold button shrinks the Coach to a bubble in the corner with its last line; tapping it reopens the lesson where it was.

**Sending.** Every form in the app sends through one click handler in `app.js` that raises the submit event itself. The published artifact runs in a sandboxed frame that blocks native form submission, which had left the Coach's Send button (and Enter) doing nothing there.

**Answering.** The replies and the text box sit at the foot of the Coach's window while the conversation scrolls above them; a progress strip shows the five parts; the undo button takes back the last answer; number keys 1 to 9 pick a reply on desktop. Typed text is matched to the replies on offer without a model (`matchTyped`): a number or "half" answers a percentage question, "call", "3-bet", "c-bet 75" or "muck" pick a play, "more", "less", "same", "me", "them", "hint", "idk" and a few words from a reply's text pick that reply. Requests still work anywhere: "just tell me", "why", "next lesson", "teach me 3-bet pots". Anything else gets a short note on what to type for the question on screen.

**Study rhythm.** "Your game" shows the day streak and lessons this week from the lesson log (`coachStreak`).

## Next: model voices (step 4)

All voices implement the contract at the top of `src/coach-voice.js` and go through `speak()`:

1. **Chrome's built-in model** (Prompt API, desktop Chrome and Edge), on the device and free. RangeLab already uses it for the Profile summary.
2. **Apple's on-device model** in the iOS app, through a small Swift plugin with no network access.
3. **An opt-in hosted small model** (Claude Haiku) for phone browsers, labelled, sending only the current lesson's facts and chat, never the hand history.

A voice can rephrase a message and answer free text from the lesson's facts. It never grades and never adds numbers.

## Privacy

Everything above runs on the device and makes no network requests. Hands, the profile and the lesson log stay in the browser's storage. The hosted voice, when it exists, will be off until the player turns it on and will say what it sends.
