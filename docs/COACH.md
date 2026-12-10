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

**Answering.** The replies and the text box sit at the foot of the Coach's window while the conversation scrolls above them; a progress strip shows the five parts; the undo button takes back the last answer; number keys 1 to 9 pick a reply on desktop. When the player answers, their words and a typing indicator appear first and the lesson engine runs on the next frame, so a solve shows as the Coach thinking instead of a frozen page. The Coach's face reacts: it hops on a read that matched the strategy and tilts on a miss.

**Typing.** Typed text is matched to the replies on offer without a model (`matchTyped`): a number or "half" answers a percentage question, "call", "3-bet", "c-bet 75" or "muck" pick a play, "more", "less", "same", "me", "them" and a few words from a reply's text pick that reply. A typed reply that was read as one of the replies shows which one under the player's words ("Read as: Limp"). Some words work at every step: "idk", "not sure", "help" and "hint" pick whatever helps most there (I'm not sure, the hint, the walkthrough, why, or just tell me); "undo" or "go back" takes back the last answer; "what is pot odds?" defines the term from the trainer's glossary plus the Coach's own terms; "how much should I bet?" names the strategy's sizes once they are shown. "Just tell me", "why", "next lesson" and "teach me 3-bet pots" still work anywhere. A topic word alone ("raising steals the blinds") is an answer, not a request to switch. Anything else gets a note that lists only words that work, or goes to the AI voice when it is on.

**Reading the lesson right.** A first read that names a play ("I have top pair, so I call") is credited at the reveal and counts in the summary. The concept question is asked once (the curriculum reply keeps its statements and drops its own question). Mixes read frequency first ("78% bet 75% pot, 22% bet 33% pot"). A one-bar estimate says "by this estimate, the strategy almost never…" instead of "never". Facing a bet after the flop, the equity is labelled as against the whole range, and the Coach says the betting range is stronger. Asking "why" shows the idea once; the takeaway then keeps to its first line. Lines that repeat every lesson (the reveal, the last hand, the close) vary, fixed per lesson. Studying a topic again within six hours says "Same topic again, with a new hand" instead of "let's see if it stuck".

**Study rhythm.** "Your game" shows the day streak and lessons this week from the lesson log (`coachStreak`).

## Choosing hands worth asking about

- The teaching hand comes from the player's own records first: saved mistakes, then imported and
  trainer hands (the 12 most recent preflop, 4 postflop), keeping the seats they played from.
- A hand with nothing to learn is skipped: the player did what the strategy does and the strategy's
  leading play is 90% or more (folding 7-3 offsuit in the cutoff).
- With no hand of theirs worth teaching, the example is a close decision: every hand class is
  scanned preflop (the template's neighbours postflop) and one of the most mixed is picked.
- The "what changes it" question is asked only when a nearby hand flips the leading play or moves
  it by at least 10 points (`CONTRAST_MIN_SHIFT`). The "your turn" hand must be a close decision or
  a different play from the lesson's hand; otherwise the lesson goes straight to the takeaway.
- Hand-history stats use cash hands; with only tournament hands imported, those are used instead.

## One message at a time

The pop-up shows the Coach's latest reply as short pages (`coachPages` in `src/coach-ui.js`),
grouped from the end so the question shares its page with what leads to it: at most one chart per
page and about 260 characters of text. Next (Enter or →) turns the page, Back (←) re-reads; the
player's last answer sits above the page. Hand cards are left off because the table shows the hand.
The clock button switches to the whole conversation. On desktop the pop-up sizes to its page; on
short phones a page with a chart may rise over the table instead of scrolling.

## Edge hands

With no hand of the player's worth teaching, the example is a clear decision on the edge of the
range: a hand whose leading play is 70% or more and where a one-card change flips it (A-6 suited
raises in the CO, A-6 offsuit folds). Coin-flip mixes are the fallback. Solves are cached in
`coachSolve` (app.js) so picking the hand stays quick.

## Big-picture questions

After the hands, each lesson asks one general question from `src/coach-ideas.js`: minimum defense,
bluff share, pot odds, range and nut advantage, who a board suits, polarization, blockers,
showdown value, thin value, position, equity realization, capped ranges, stack to pot, geometric
sizing, semi-bluffs, mixed strategies and implied odds. The ideas are the standard ones from The
Theory of Poker, The Mathematics of Poker, Applications of No-Limit Hold'em, Modern Poker Theory
and Professional No-Limit Hold'em, written in our own words (nothing quoted). Each idea lists the
spots it fits; the numeric ones work out their answer from a random bet size. The ideas asked are
kept in the lesson log so the next lessons ask new ones. "Big-picture question" at the end of a
lesson, or typing "ask me a theory question", asks another.

## Model voices (step 4)

All voices implement the contract at the top of `src/coach-voice.js`.

1. **Chrome's built-in model** (Prompt API, desktop Chrome and Edge), on the device and free: **started**. `chromeVoice()` handles typed text the engine could not read. The model sees only the conversation as shown (the last eight messages) and the replies on offer, and returns structured JSON: either one of the replies' ids (the lesson then advances with the player's words, shown "Read as: …"), or a one to three sentence answer. `acceptVoiceReply` keeps an answer only when every number in it already appeared on screen, so it can't leak the strategy before the reveal or invent a figure; otherwise the engine's own note is shown. The voice is on by default when the model is already on the device, labelled "AI" in the chat header, and can be switched in Your game → Coach voice. When Chrome would have to download the model first, it waits for the player to pick it and shows download progress. Each reply runs on a fresh clone of the session, with a 12-second limit.
2. **Apple's on-device model** in the iOS app, through a small Swift plugin with no network access. Not started.
3. **An opt-in hosted small model** for phone browsers, labelled, sending only the current lesson's chat, never the hand history. Not started.

Next for the Chrome voice: `phrase()` (rewording the scripted lines in a warmer voice, kept only when grounded), and short follow-up questions after a reveal ("why does the strategy check AJ here?") answered from the reveal's own sentence.

## Privacy

Everything above runs on the device and makes no network requests. Hands, the profile and the lesson log stay in the browser's storage. The hosted voice, when it exists, will be off until the player turns it on and will say what it sends.
