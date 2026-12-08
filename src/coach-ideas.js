/**
 * @module coach-ideas
 * Big-picture questions for the Coach: the general ideas that sit under every hand, asked away
 * from any one hand. The ideas are the standard ones from the poker theory canon (The Theory of
 * Poker, The Mathematics of Poker, Applications of No-Limit Hold'em, Modern Poker Theory, Professional
 * No-Limit Hold'em), written here in our own words. Nothing is quoted.
 *
 * Each idea is { id, title, source, fits, make(random) } where `fits` lists the curriculum spots it
 * belongs to (prefixes such as 'pf-', 'rv-', or 'any'), and make() returns
 * { ask, options: [{ text, right }], explain }. Ideas with a number in them work it out from a bet
 * size picked at random, so the same idea can come back with a new number.
 */

const pct = (x) => Math.round(x);
const SIZES = [33, 50, 75, 100, 150];
const pickOf = (list, random) => list[Math.floor(random() * list.length) % list.length];
const sizeWords = (b) => (b === 100 ? 'pot' : `${b}% of the pot`);

/** Three numeric answers: the right one and two that are the usual slips. */
function numberOptions(right, slips) {
  const kept = [right];
  for (const n of [...slips, right + 20, right - 15, right + 30].map(pct)) {
    if (kept.length < 3 && n >= 5 && n <= 95 && kept.every((k) => Math.abs(k - n) >= 6)) kept.push(n);
  }
  return kept.map((n, i) => ({ text: `About ${n}%`, right: i === 0 }));
}

export const IDEAS = Object.freeze([
  {
    id: 'mdf', title: 'Minimum defense', source: 'The Mathematics of Poker', fits: ['any'],
    make(random) {
      const b = pickOf(SIZES, random);
      const right = pct((100 / (100 + b)) * 100);
      return {
        ask: `Big-picture question. Someone bets ${sizeWords(b)}. If you fold too often, any two cards can bet at you and profit. Roughly how often do you need to keep going so a pure bluff doesn't print money?`,
        options: numberOptions(right, [100 - right, pct((b / (100 + 2 * b)) * 100), right + 20]),
        explain: `A bluff risks ${b} to win the 100 already there, so it profits if you fold more than ${b} ÷ (${b} + 100) of the time. Turn that around: continue about 100 ÷ (100 + ${b}), roughly ${right}%, and the bluff stops being free. That is "minimum defense frequency". It is a guide, not a rule: against a player who never bluffs you can fold more, and some boards simply hurt your range.`,
      };
    },
  },
  {
    id: 'bluff-ratio', title: 'How many bluffs', source: 'The Mathematics of Poker', fits: ['rv-', 'tn-'],
    make(random) {
      const b = pickOf(SIZES, random);
      const right = pct((b / (100 + 2 * b)) * 100);
      return {
        ask: `Big-picture question. On the river you bet ${sizeWords(b)} with a polarized range: strong hands and bluffs, nothing in the middle. About what share of those bets can be bluffs so the caller can't do better by always calling or always folding?`,
        options: numberOptions(right, [pct((100 / (100 + b)) * 100), pct((b / (100 + b)) * 100), right + 20]),
        explain: `The caller risks ${b} to win the pot plus your bet, ${100 + b}, so a call needs to win ${b} ÷ (${100 + 2 * b}), about ${right}% of the time. Make about ${right}% of your bets bluffs and calling and folding come out the same for them. Bigger bets earn more bluffs: at pot size it is one bluff for every two value bets.`,
      };
    },
  },
  {
    id: 'price', title: 'Pot odds', source: 'The Theory of Poker', fits: ['any'],
    make(random) {
      const b = pickOf(SIZES, random);
      const right = pct((b / (100 + 2 * b)) * 100);
      return {
        ask: `Big-picture question. Facing a ${sizeWords(b)} bet on the river, how often does your call need to win to break even?`,
        options: numberOptions(right, [pct((b / (100 + b)) * 100), pct((100 / (100 + b)) * 100), right + 20]),
        explain: `You call ${b} to win the ${100 + b} in the middle, so you need ${b} ÷ (${b} + ${100 + b}), about ${right}%. The usual slip is dividing by the pot before your call goes in. Same number as the bluff share for that size: the price the caller gets is exactly what sets how often the bettor can bluff.`,
      };
    },
  },
  {
    id: 'fundamental', title: 'Where profit comes from', source: 'The Theory of Poker', fits: ['any'],
    make() {
      return {
        ask: 'Big-picture question. Where does your profit in poker actually come from?',
        options: [
          { text: 'Opponents misplaying against what I hold', right: true },
          { text: 'Winning more pots than other players', right: false },
          { text: 'Holding better cards over time', right: false },
        ],
        explain: 'Every time an opponent does something different from what they would do if they could see your cards, you gain, and every time you do the same, they gain. Cards even out; decisions do not. That is why folding a hand that is behind is a win too, even though you never "win" the pot.',
      };
    },
  },
  {
    id: 'range-advantage', title: 'Range advantage', source: "Applications of No-Limit Hold'em", fits: ['fl-', 'tn-'],
    make() {
      return {
        ask: "Big-picture question. The button raises, the big blind calls, and the flop is A♠K♦7♣. Whose range does this flop favour, and why?",
        options: [
          { text: "The raiser's: more A-A, K-K, A-K", right: true },
          { text: "The big blind's: it has more hands", right: false },
          { text: 'Neither, the flop is random', right: false },
        ],
        explain: "The big blind would usually have 3-bet its best aces and kings, so the raiser holds far more of the hands that crush this board. When your whole range is ahead you can bet often and small: most of the caller's hands can't stand much pressure. It works the other way on low, connected flops, where the big blind has the two-pair and straight combos.",
      };
    },
  },
  {
    id: 'nut-advantage', title: 'Nut advantage', source: 'Modern Poker Theory', fits: ['fl-', 'tn-', 'rv-'],
    make() {
      return {
        ask: 'Big-picture question. Having more of the very strongest hands than your opponent (the "nut advantage") mostly lets you do what?',
        options: [
          { text: 'Bet big, even overbet', right: true },
          { text: 'Bet small and often', right: false },
          { text: 'Check to trap every time', right: false },
        ],
        explain: 'Big bets need strong hands behind them; otherwise the opponent just calls or raises with their best hands. When only you can hold the nuts, they can never be sure, so large bets get paid by strong hands and let more bluffs through. A range advantage (being ahead on average) tends to mean small bets; a nut advantage means big ones.',
      };
    },
  },
  {
    id: 'low-boards', title: 'Who a board hits', source: "Applications of No-Limit Hold'em", fits: ['fl-', 'pf-bb-defend'],
    make() {
      return {
        ask: 'Big-picture question. Cutoff raises, big blind calls. The flop is 7♥6♥5♣. Who does that board suit better?',
        options: [
          { text: 'The big blind', right: true },
          { text: 'The cutoff', right: false },
          { text: 'Both the same', right: false },
        ],
        explain: 'The big blind defends with many low suited and connected hands (9-8, 8-4, 6-5, small pairs) that the cutoff folds preflop, so it flops more straights, sets and two pairs here. The raiser has the overpairs but few of the nuts. Expect the raiser to check more and the big blind to raise more on boards like this.',
      };
    },
  },
  {
    id: 'polarized', title: 'Polarized ranges', source: 'The Mathematics of Poker', fits: ['tn-', 'rv-'],
    make() {
      return {
        ask: 'Big-picture question. Why do big river bets usually come from very strong hands and bluffs, with few medium hands?',
        options: [
          { text: 'A big bet only gets called by better', right: true },
          { text: 'Medium hands are too weak to ever bet', right: false },
          { text: 'To hide what you have', right: false },
        ],
        explain: 'A big bet folds out the worse hands and gets called by the better ones, so a medium hand loses value betting big and prefers to check and get to showdown cheaply. The very strong hands want calls, and the hands with no showdown value lose nothing by trying. That split, strong or nothing, is a polarized range.',
      };
    },
  },
  {
    id: 'blockers', title: 'Blockers', source: 'Modern Poker Theory', fits: ['rv-', 'tn-'],
    make() {
      return {
        ask: 'Big-picture question. Picking a river bluff, which kind of hand is better to bluff with?',
        options: [
          { text: 'One that blocks the hands they call with', right: true },
          { text: 'One that blocks the hands they fold', right: false },
          { text: 'Blockers do not matter', right: false },
        ],
        explain: 'Holding a card from their strong hands makes those hands less likely, so they fold more often to you. Holding cards from their weak hands does the opposite: it removes the hands that would have folded. Blockers are small edges and they break ties between hands with no showdown value; they rarely turn a bad bluff into a good one.',
      };
    },
  },
  {
    id: 'showdown-value', title: 'Which hands bluff', source: 'The Theory of Poker', fits: ['rv-'],
    make() {
      return {
        ask: 'Big-picture question. On the river, which hands make the best bluffs?',
        options: [
          { text: 'Hands that lose if it checks down', right: true },
          { text: 'Middle pairs that might be best', right: false },
          { text: 'Hands that missed but have high cards', right: false },
        ],
        explain: 'A bluff only has to beat what you would earn by checking. A hand that can win at showdown gives that up when it bets and gets called by better; a hand that never wins at showdown has nothing to lose. So the weakest hands bluff, and the medium ones check.',
      };
    },
  },
  {
    id: 'thin-value', title: 'Value bets', source: 'The Theory of Poker', fits: ['rv-', 'tn-'],
    make() {
      return {
        ask: 'Big-picture question. Should you bet a good but not great hand for value on the river? What is the test?',
        options: [
          { text: 'Worse hands call more than better ones', right: true },
          { text: 'My hand is probably best', right: false },
          { text: 'I have top pair or better', right: false },
        ],
        explain: 'A value bet needs callers that are worse. Being ahead of their whole range is not enough if their worse hands all fold and only the better ones call. Ask which hands call, not just which hands you beat.',
      };
    },
  },
  {
    id: 'position', title: 'Why position matters', source: 'The Theory of Poker', fits: ['pf-', 'fl-'],
    make() {
      return {
        ask: 'Big-picture question. The same hand is worth more in position. What is the main reason?',
        options: [
          { text: 'You act last, seeing what they do first', right: true },
          { text: 'You get better cards in position', right: false },
          { text: 'Opponents fold more to the button', right: false },
        ],
        explain: 'Acting last means every decision is made with more information: you see their check or bet before choosing, you can take free cards, and you can keep the pot small or build it. That is why the button opens the widest and the blinds lose money over time even when they play well.',
      };
    },
  },
  {
    id: 'realization', title: 'Equity realization', source: 'Modern Poker Theory', fits: ['pf-'],
    make() {
      return {
        ask: 'Big-picture question. 8♥7♥ and K♣2♦ have similar raw equity against a typical opening range. Which one earns more of that equity in practice?',
        options: [
          { text: '8-7 suited', right: true },
          { text: 'K-2 offsuit', right: false },
          { text: 'About the same', right: false },
        ],
        explain: 'Raw equity assumes you see all five cards. In a real hand you are bet off your hand often, so what matters is how often you get to showdown. 8-7 suited makes strong draws and big hands that can keep going; K-2 makes weak one pair hands that mostly fold or lose big pots. Playability, not raw equity, decides which hands to defend.',
      };
    },
  },
  {
    id: 'bb-defense', title: 'The big blind defends wide', source: "Applications of No-Limit Hold'em", fits: ['pf-bb-defend', 'pf-'],
    make() {
      return {
        ask: 'Big-picture question. Why does the big blind call so many more hands than any other seat?',
        options: [
          { text: 'It already has a blind in and closes the action', right: true },
          { text: 'It plays best after the flop', right: false },
          { text: 'Openers usually bluff', right: false },
        ],
        explain: 'One big blind is already in, so calling a small raise costs little next to the pot it can win, and no one behind can raise. That price makes many weak-looking hands profitable calls, even out of position.',
      };
    },
  },
  {
    id: 'capped', title: 'Capped ranges', source: "Applications of No-Limit Hold'em", fits: ['pf-', 'fl-', 'tn-'],
    make() {
      return {
        ask: 'Big-picture question. A player just calls your raise from the button instead of 3-betting. What does that usually tell you?',
        options: [
          { text: 'Few A-A or K-K: their range is capped', right: true },
          { text: 'They are trapping with a monster', right: false },
          { text: 'Nothing at all', right: false },
        ],
        explain: 'Most players 3-bet their best hands, so a flat call removes much of the top of the range. A capped range struggles when big bets go in, which is one reason the raiser can keep up pressure on boards that favour strong hands.',
      };
    },
  },
  {
    id: 'spr', title: 'Stack to pot', source: "Professional No-Limit Hold'em", fits: ['fl-3bp', 'fl-4bp', 'tn-3bp', 'rv-3bp', 'fl-'],
    make() {
      return {
        ask: 'Big-picture question. In a 3-bet pot the stacks are only about twice the pot on the flop. What does that do to a hand like top pair?',
        options: [
          { text: 'Usually happy to get all the money in', right: true },
          { text: 'Needs to slow down and control the pot', right: false },
          { text: 'Should fold to any raise', right: false },
        ],
        explain: 'When the stack to pot ratio is small, one or two bets get everyone all-in, and strong one pair hands are well ahead of what the opponent will put chips in with. Deep stacks change that: with a lot behind, one pair loses to the hands that want to play big pots.',
      };
    },
  },
  {
    id: 'geometric', title: 'Sizing across streets', source: 'The Mathematics of Poker', fits: ['tn-', 'rv-', 'fl-'],
    make() {
      return {
        ask: 'Big-picture question. You want all the chips in by the river and have two bets left to make. How should the two bets compare?',
        options: [
          { text: 'The same share of the pot each time', right: true },
          { text: 'Small first, then a big shove', right: false },
          { text: 'Big first, then a small one', right: false },
        ],
        explain: 'Equal fractions of the pot each street, the "geometric" size, get the stacks in while keeping the price the same on both streets. A small bet followed by a huge shove gives the opponent a cheap look and then an easy fold.',
      };
    },
  },
  {
    id: 'semi-bluff', title: 'Semi-bluffs', source: 'The Theory of Poker', fits: ['fl-', 'tn-'],
    make() {
      return {
        ask: 'Big-picture question. Why does betting a flush draw often beat checking it?',
        options: [
          { text: 'It can win now or win later', right: true },
          { text: 'It will usually be ahead', right: false },
          { text: 'It hides the draw', right: false },
        ],
        explain: 'A semi-bluff has two ways to win: the opponent folds now, or you hit and win a bigger pot later. A pure bluff with no outs only has the first. That second chance is why draws are the first hands chosen to bet or raise as bluffs.',
      };
    },
  },
  {
    id: 'mixing', title: 'Mixed strategies', source: 'Modern Poker Theory', fits: ['any'],
    make() {
      return {
        ask: 'Big-picture question. Why does the strategy sometimes split one hand between two plays, like raise some of the time and call the rest?',
        options: [
          { text: 'Both plays are worth about the same', right: true },
          { text: 'It is unsure which one is right', right: false },
          { text: 'To confuse opponents at random', right: false },
        ],
        explain: 'A hand is split when both plays earn about the same, and the split keeps the range behind each play balanced, so neither line becomes easy to attack. For you at the table, either play is fine; the mistakes are the plays the strategy never makes.',
      };
    },
  },
  {
    id: 'implied-odds', title: 'Implied odds', source: 'The Theory of Poker', fits: ['pf-', 'fl-'],
    make() {
      return {
        ask: 'Big-picture question. Why do small pairs like calling a raise more with deep stacks than short ones?',
        options: [
          { text: 'They win a big pot when they hit a set', right: true },
          { text: 'They are often ahead preflop', right: false },
          { text: 'They are easy to bluff with', right: false },
        ],
        explain: 'A small pair makes a set about one flop in eight and rarely wins much otherwise. The call is paid for by the big pots it wins when it hits, and those need deep stacks. Short stacked, there is not enough money left to win, so the same call loses.',
      };
    },
  },
]);

/** The ideas that fit a curriculum spot. */
export function ideasFor(nodeId = '') {
  return IDEAS.filter((idea) => idea.fits.some((f) => f === 'any' || nodeId.startsWith(f) || nodeId === f));
}

/**
 * One big-picture question for a spot: a fitting idea not asked lately, its options in a random
 * order. Returns { id, title, source, ask, options, explain }.
 */
export function pickIdea(nodeId, { random = Math.random, recent = [] } = {}) {
  const fitting = ideasFor(nodeId);
  const fresh = fitting.filter((idea) => !recent.includes(idea.id));
  const pool = fresh.length ? fresh : IDEAS.filter((idea) => !recent.includes(idea.id));
  const idea = pickOf(pool.length ? pool : IDEAS, random);
  const made = idea.make(random);
  const options = [...made.options];
  for (let i = options.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1)) % (i + 1);
    [options[i], options[j]] = [options[j], options[i]];
  }
  return { id: idea.id, title: idea.title, source: idea.source, ask: made.ask, options, explain: made.explain };
}
