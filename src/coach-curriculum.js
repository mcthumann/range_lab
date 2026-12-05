/**
 * @module coach-curriculum
 * What the Coach knows how to teach, one entry per curriculum spot in `knowledge-graph.js`.
 *
 * Each entry holds the poker idea in words (no numbers: numbers come from the solver at lesson
 * time), the ways a player commonly reasons about the spot, and the Socratic reply to each way of
 * reasoning. A reply asks or points; it never grades. `concept` names the engine fact the lesson
 * engine computes next for that line of thought:
 *   price       - the equity a call needs, from the pot and the bet
 *   strength    - how wide the opponent's range is and the hand's equity against it
 *   position    - who acts last on later streets
 *   foldEquity  - how often a bet must fold out the opponent to break even as a bluff
 *   (anything else is taught in words only)
 */

export const CONCEPTS = Object.freeze(['price', 'strength', 'position', 'foldEquity']);

export const CURRICULUM = Object.freeze({
  'pf-rfi': {
    idea: 'Open wider the fewer players are left behind you: each player who folds is one fewer who can wake up with a better hand, and the blinds you win are already in the pot.',
    misconception: 'Playing the same opening range from every seat.',
    thoughts: [
      { text: 'My hand is too weak to open', concept: 'strength', reply: 'Weak compared to what, though? First in, you are not up against a range yet. You are up against the players still to act, and how often one of them has something better.' },
      { text: "I didn't want to play out of position", concept: 'position', reply: 'Fair worry. Who is actually left behind you, and which of them would play the next streets after you?' },
      { text: 'Raising steals the blinds', concept: 'foldEquity', reply: 'That is part of it. How often do the players behind need to fold for an open to profit even when you never win at showdown?' },
    ],
  },
  'pf-bb-defend': {
    idea: 'In the big blind you already have a blind in the pot, so the price to call a late-position open is good, and the button opens a wide range. Many hands that look weak defend; the ones that fold are the hands dominated and hard to play out of position.',
    misconception: 'Folding the big blind to steals because the hand "isn\'t good enough".',
    thoughts: [
      { text: 'My hand is too weak to call', concept: 'strength', reply: 'Weak against what range, though? What kind of hands does the button open when everyone folds to them?' },
      { text: "I'll be out of position after the flop", concept: 'position', reply: 'True, and that costs something. The question is whether it costs more than the discount you are getting on the call.' },
      { text: 'The price is good, so I play', concept: 'price', reply: 'That is the right place to start. How good is the price, exactly?' },
    ],
  },
  'pf-bvb-open': {
    idea: 'From the small blind only the big blind is left, so you can play many hands, but you will be out of position every street. Raising wins the pot outright often; completing keeps the pot small with hands that play badly against a raise.',
    misconception: 'Treating the small blind like the button because only one player is left.',
    thoughts: [
      { text: 'Only one player left, so I raise', concept: 'foldEquity', reply: 'One player left is a reason to play. How often does the big blind have to fold for a raise to work by itself?' },
      { text: "I'm out of position for the whole hand", concept: 'position', reply: 'That is the catch of the small blind. Which hands can still make money when you act first on every street?' },
      { text: 'My hand is too weak', concept: 'strength', reply: 'Against one random hand from the big blind? How wide is their range when you have not raised yet?' },
    ],
  },
  'pf-3bet-ip': {
    idea: 'On the button against a cutoff open, a 3-bet wins the pot often, takes the initiative and keeps the blinds out. Calling lets the blinds squeeze or join cheaply. Good 3-bet bluffs block the hands that would continue.',
    misconception: 'Flatting everything in position because position is enough.',
    thoughts: [
      { text: 'I have position, so I just call', concept: 'position', reply: 'You do have position on the cutoff. Who else gets to act after your call, though?' },
      { text: 'A 3-bet wins the pot right now', concept: 'foldEquity', reply: 'It often does. How often does the cutoff need to fold for a 3-bet to pay for itself?' },
      { text: 'My hand is too weak to continue', concept: 'strength', reply: 'Compared to what the cutoff opens? How wide is that range?' },
    ],
  },
  'pf-3way-coldcall': {
    idea: 'With an open and a caller in front of you, the big blind gets an even better price, but must beat two ranges. Hands that make strong, disguised hands (suited, connected) gain; offsuit hands that make one pair lose value.',
    misconception: 'Defending the big blind exactly the same way three-way as heads-up.',
    thoughts: [
      { text: 'The price is great with two players in', concept: 'price', reply: 'It is a better price than heads-up. How much better, and what do you need to win three-way?' },
      { text: 'Two ranges to beat is too many', concept: 'strength', reply: 'Good instinct. Which kinds of hands still do well when they have to beat two players?' },
      { text: 'I could squeeze', concept: 'foldEquity', reply: 'A squeeze has to get through two players. How often would both need to fold?' },
    ],
  },
  'pf-4bet-oop': {
    idea: 'Facing a 3-bet out of position, calling plays a big pot without position, so the hands that continue are the ones that play well or can 4-bet. A 4-bet leaves little behind, so think about which hands can call or jam over it.',
    misconception: 'Calling 3-bets out of position with hands that make one weak pair.',
    thoughts: [
      { text: 'My hand is strong enough to continue', concept: 'strength', reply: 'Strong against which hands? What does the button 3-bet with against your open?' },
      { text: "I'm out of position in a big pot", concept: 'position', reply: 'That is the real cost here. What does it do to the hands you would call with?' },
      { text: 'A 4-bet would fold them out', concept: 'foldEquity', reply: 'Some of the time. How often do they need to fold for a 4-bet to work by itself?' },
    ],
  },
  'fl-srp-hu-dry': {
    idea: 'On a dry, high flop the preflop raiser has more strong hands than the caller, so a small bet can go in with much of the range: it gets value from weaker pairs and makes the caller fold hands with little equity.',
    misconception: 'Betting big with top pair on a dry board "to protect it".',
    thoughts: [
      { text: 'I have top pair, so I bet for value', concept: 'strength', reply: 'Value from what, exactly? Which worse hands in the big blind\'s range can call?' },
      { text: 'The board is dry, so a small bet works', concept: 'foldEquity', reply: 'Why would a small bet work here? What does the big blind fold?' },
      { text: 'I wanted to protect my hand', concept: 'strength', reply: 'Protect it from what? On this board, how many hands can outdraw you?' },
    ],
  },
  'fl-srp-hu-wet': {
    idea: 'On a connected flop the big blind\'s calling range hits hard: two pair, sets, straights and many draws. The preflop raiser bets less often and needs a reason: value that worse hands call, or a hand that gains from folds.',
    misconception: 'C-betting every flop because you raised preflop.',
    thoughts: [
      { text: 'I raised preflop, so I c-bet', concept: 'foldEquity', reply: 'Does raising preflop help you on this board? Which range connects better with these cards?' },
      { text: 'I have a pair and draws', concept: 'strength', reply: 'Good hand, but what does the big blind continue with if you bet?' },
      { text: "I'm worried about a check-raise", concept: 'position', reply: 'You should be. What does checking back with your position let you avoid?' },
    ],
  },
  'fl-srp-hu-xr': {
    idea: 'Facing a c-bet with a draw, a check-raise wins the pot when they fold and builds a pot you can win when you hit. Calling keeps the pot smaller. The best check-raises have equity when called and block their strongest continues.',
    misconception: 'Only calling with draws because they are not made hands yet.',
    thoughts: [
      { text: 'I have a draw, so I call', concept: 'price', reply: 'Calling works if the price is right. What price are you getting?' },
      { text: 'A check-raise could take it down', concept: 'foldEquity', reply: 'It could. How often does the button have to fold, and what if they call?' },
      { text: "I'm behind to anything strong", concept: 'strength', reply: 'Against their whole betting range, though, how much equity does your draw have?' },
    ],
  },
  'fl-srp-3way-cbet': {
    idea: 'Three-way, a bluff must get through two players and a value bet needs a worse hand to call from either. Bet the hands that are strong or have good equity; check more of the hands that would rather see a free card or showdown.',
    misconception: 'C-betting three-way as often as heads-up.',
    thoughts: [
      { text: 'I have top pair, so I bet', concept: 'strength', reply: 'Against two ranges now. Which worse hands can call, and from whom?' },
      { text: 'A c-bet takes it down', concept: 'foldEquity', reply: 'It has to fold two players. How often do both need to give up?' },
      { text: 'I want to see what they do first', concept: 'position', reply: 'Checking does give information. Who acts after you if you check?' },
    ],
  },
  'fl-srp-3way-middle': {
    idea: 'Facing a bet with a player still to act behind you, calling is not the end of the action: the big blind can raise. Marginal hands lose value; continue with hands that can stand a raise or have strong equity.',
    misconception: 'Calling marginal pairs in the middle as if the action closes.',
    thoughts: [
      { text: 'I have a pair, so I call', concept: 'price', reply: 'The price looks fine. Does your call close the action, though?' },
      { text: 'The big blind behind me worries me', concept: 'position', reply: 'It should. What can the big blind do after you call?' },
      { text: "My hand isn't good enough", concept: 'strength', reply: 'Against the cutoff\'s bet, or against both players? What beats you here?' },
    ],
  },
  'fl-bvb-donk': {
    idea: 'On a low board the big blind\'s defending range has many low pairs, sets and straights, so the small blind\'s range advantage is small. Small blind bets less, and the hands that bet are the ones that want value or protection.',
    misconception: 'Always c-betting blind versus blind because you raised.',
    thoughts: [
      { text: 'I raised, so I c-bet', concept: 'foldEquity', reply: 'Does your preflop raise help on these low cards? Whose range hits them more?' },
      { text: 'My overcards and pair are good', concept: 'strength', reply: 'Good against what? What does the big blind call a small-blind raise with?' },
      { text: "I'm out of position", concept: 'position', reply: 'You are. Does that make betting or checking better for this hand?' },
    ],
  },
  'fl-3bp-ip-cbet': {
    idea: 'On an ace-high flop in a 3-bet pot, the 3-bettor has more strong aces than the caller, who would often 4-bet the best ones. The 3-bettor can bet small and often; hands with no ace still get folds.',
    misconception: 'Giving up without an ace because "they could have an ace too".',
    thoughts: [
      { text: "I missed, so I check", concept: 'strength', reply: 'You missed, but who has more aces on this board, you or the cutoff?' },
      { text: 'A small bet should fold them out', concept: 'foldEquity', reply: 'How often does the cutoff need to fold for that to work?' },
      { text: 'They might have an ace', concept: 'strength', reply: 'Might. How many of the strong aces did they 4-bet instead of call?' },
    ],
  },
  'fl-4bp-oop-cbet': {
    idea: 'In a 4-bet pot the stack is small compared to the pot, so even a small bet commits you. Bet small with much of the range; there is little room to fold later, so plan the stack, not just the street.',
    misconception: 'Thinking you can still bet and fold in a 4-bet pot.',
    thoughts: [
      { text: 'I have overcards and a strong hand', concept: 'strength', reply: 'Strong against what the button calls a 4-bet with?' },
      { text: 'A small bet is enough', concept: 'foldEquity', reply: 'Why would a small bet be enough here? What is left in the stacks?' },
      { text: "I'm not sure how much is left behind", concept: 'price', reply: 'That is the key question in a 4-bet pot. Compare the stack to the pot.' },
    ],
  },
  'tn-double-barrel': {
    idea: 'A turn card that helps the preflop raiser more (high cards, especially aces) is a good card to bet again: it improves your value hands and makes the caller\'s one-pair hands worse.',
    misconception: 'Giving up on the turn after the flop c-bet is called.',
    thoughts: [
      { text: 'They called the flop, so I slow down', concept: 'strength', reply: 'They called with something, sure. What did they call with, and does this turn help those hands?' },
      { text: 'The turn card helps me', concept: 'foldEquity', reply: 'Why does it help you more than them? Who has more of this card in their range?' },
      { text: 'I have a strong hand', concept: 'strength', reply: 'Then what worse hands still call a second bet?' },
    ],
  },
  'tn-delayed-cbet': {
    idea: 'When the flop checks through, the big blind\'s range is capped by many hands that would have bet or check-raised, and the preflop raiser can bet the turn with hands that want value or that would like a fold now.',
    misconception: 'Checking the turn again because the flop checked through.',
    thoughts: [
      { text: 'I checked the flop, so I keep checking', concept: 'strength', reply: 'What did checking the flop tell you about their range, and about yours?' },
      { text: 'They checked twice, so they are weak', concept: 'foldEquity', reply: 'Sometimes. How often do they need to fold for a turn bet to work?' },
      { text: 'I want a showdown', concept: 'position', reply: 'You do have position. Is a showdown worth more than a bet now?' },
    ],
  },
  'tn-probe-oop': {
    idea: 'When the preflop raiser checks back the flop, their range is weaker; on a turn that helps the big blind, leading out (a probe) gets value and protection before the raiser checks again.',
    misconception: 'Always checking to the preflop raiser.',
    thoughts: [
      { text: 'I always check to the raiser', concept: 'position', reply: 'Why give them the choice? What did their flop check say about their range?' },
      { text: 'The turn helped me', concept: 'strength', reply: 'Which hands in your range does this card help more than theirs?' },
      { text: 'A bet might fold them out', concept: 'foldEquity', reply: 'How often do they need to fold for that bet to profit?' },
    ],
  },
  'tn-xr-barrel': {
    idea: 'After a flop check-raise is called, the turn decides whether the raise keeps paying: blanks keep the strong hands strong and the draws drawing; cards that complete the caller\'s draws favour slowing down.',
    misconception: 'Firing every turn after a check-raise, or giving up on every turn.',
    thoughts: [
      { text: 'I check-raised, so I keep betting', concept: 'strength', reply: 'What did the button call your raise with, and does this card help them?' },
      { text: 'My draw still has equity', concept: 'price', reply: 'It does. Would you rather bet it or see the river for free?' },
      { text: 'A bet makes them fold', concept: 'foldEquity', reply: 'What can they still fold after calling a check-raise?' },
    ],
  },
  'tn-3way-barrel': {
    idea: 'Two flop calls make both ranges stronger. A second barrel three-way needs a clear value target or real fold equity against both players; otherwise check and keep the pot under control.',
    misconception: 'Barrelling three-way like it is heads-up.',
    thoughts: [
      { text: 'I have top pair top kicker', concept: 'strength', reply: 'Good hand. What do two players who called the flop hold?' },
      { text: 'I bet the flop, so I bet again', concept: 'foldEquity', reply: 'You need two folds for that. How likely is that after two calls?' },
      { text: 'I want to control the pot', concept: 'position', reply: 'Who acts after you if you check, and what can they do?' },
    ],
  },
  'tn-3bp-geo': {
    idea: 'In a 3-bet pot, choose the turn size so the river bet fits the stack: a larger turn bet sets up an all-in river, and the hands that pay both bets decide whether that plan works.',
    misconception: 'Picking each street\'s size on its own.',
    thoughts: [
      { text: 'I have a strong hand, bet big', concept: 'strength', reply: 'Big now, and then what on the river? Which hands pay both bets?' },
      { text: 'Bet small to keep them in', concept: 'foldEquity', reply: 'Small now leaves a big river. How much stack is behind after this bet?' },
      { text: 'I just bet my usual size', concept: 'price', reply: 'Your usual size in this pot leaves how much for the river?' },
    ],
  },
  'rv-bluff-catch': {
    idea: 'On the river, a call needs to win at the price the bet gives you. Count the value hands that bet and the bluffs that bet; the best bluff-catchers block value hands and leave bluffs in their range.',
    misconception: 'Calling because the hand is "good" or folding because it is "only one pair", without counting bluffs.',
    thoughts: [
      { text: 'I have top pair, so I call', concept: 'price', reply: 'Top pair is a hand, but the river asks something else. What does the price say you need?' },
      { text: 'They have it, so I fold', concept: 'strength', reply: 'Always? Which bluffs can they have here, and how often?' },
      { text: 'My hand blocks some of their value', concept: 'strength', reply: 'Good thought. Which value hands does it block, and does it block their bluffs too?' },
    ],
  },
  'rv-thin-value': {
    idea: 'A thin value bet needs worse hands that call. Name them first. A smaller bet keeps more of them calling; a larger bet folds them and only gets called by better.',
    misconception: 'Checking back good-but-not-great hands "to get to showdown".',
    thoughts: [
      { text: 'I want to get to showdown', concept: 'strength', reply: 'You already have showdown value. Which worse hands would call a bet?' },
      { text: 'I bet for value', concept: 'price', reply: 'For value from what? Which of their hands call and lose?' },
      { text: 'They could check-raise me', concept: 'position', reply: 'They could. How often does the big blind check-raise this river?' },
    ],
  },
  'rv-3bp-jam': {
    idea: 'On the river of a 3-bet pot, an all-in is the biggest size the stacks allow. It works for value when worse hands still call it, and as a bluff when it folds out hands that would call a smaller bet.',
    misconception: 'Using the same river size for value and bluffs without asking who calls.',
    thoughts: [
      { text: 'I have the nuts or close, so I jam', concept: 'strength', reply: 'Which worse hands call an all-in, though?' },
      { text: 'I missed, so I give up', concept: 'foldEquity', reply: 'You have a bet that folds a lot. How often would they need to fold?' },
      { text: 'A small bet gets called more', concept: 'price', reply: 'It does. Does getting called more make you more money here?' },
    ],
  },
  'rv-3way-showdown': {
    idea: 'Three-way on the river, a value bet needs a worse hand from either player to call. With a medium hand, checking keeps showdown value against two ranges that could each hold better.',
    misconception: 'Value betting thin into two players.',
    thoughts: [
      { text: 'I have top pair, so I bet', concept: 'strength', reply: 'Against two players now. Which worse hands call from either of them?' },
      { text: "They both checked, so they're weak", concept: 'foldEquity', reply: 'Weak enough to fold, or weak enough to call with worse?' },
      { text: 'I just want a showdown', concept: 'position', reply: 'You are last to act. Is a check really losing value here?' },
    ],
  },
});

/** The curriculum entry for a spot, or a generic one so a lesson never breaks. */
export function curriculumFor(nodeId) {
  return CURRICULUM[nodeId] ?? {
    idea: 'Every decision weighs the price, your hand against their range, and what position lets you do later.',
    misconception: '',
    thoughts: [
      { text: 'My hand is too weak', concept: 'strength', reply: 'Weak against what range?' },
      { text: 'The price is right', concept: 'price', reply: 'How good is the price, exactly?' },
      { text: 'Position matters here', concept: 'position', reply: 'Who acts last on the next streets?' },
    ],
  };
}
