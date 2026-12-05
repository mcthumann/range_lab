// Cards named in the explanation text, drawn as small card faces inline with the words.
//
// Specific cards (the hero's hole cards, the board, a named combo like K♥Q♣) are written in the
// text as rank + suit glyph and become suited tiles. Hand classes ("J-10 offsuit", "A-Q suited",
// "7-7", "AKs", "K4o") name no suits, so they become plain rank tiles with a suited/offsuit marker:
// picking suits for them would claim cards the text never meant.
//
// Works on HTML that is already escaped: only the text between tags is touched, so attributes and
// glossary buttons are left as they are.

const SUIT_OF = { '♠': 's', '♥': 'h', '♦': 'd', '♣': 'c' };
const SUIT_NAME = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const RANK_NAME = { A: 'ace', K: 'king', Q: 'queen', J: 'jack', T: 'ten', 10: 'ten', 9: 'nine', 8: 'eight', 7: 'seven', 6: 'six', 5: 'five', 4: 'four', 3: 'three', 2: 'two' };
const shown = (rank) => (rank === 'T' ? '10' : rank);

const R = '(?:10|[2-9TJQKA])';
const CARD = `${R}[♠♥♦♣]`;
// A run of specific cards: "K♥Q♣", "K♥ Q♣", "4♣ 10♠ 10♦".
const CARDS_RE = new RegExp(`(^|[^A-Za-z0-9])(${CARD}(?: ?${CARD})*)`, 'g');
const ONE_CARD_RE = new RegExp(`(${R})([♠♥♦♣])`, 'g');
// "J-10 offsuit", "A-Q suited", or a pair "7-7". Not part of a longer dash run like a board "Q-7-2".
const CLASS_RE = /(^|[^A-Za-z0-9-])(10|[2-9JQKA])-(10|[2-9JQKA])(?: (suited|offsuit))?(?![A-Za-z0-9-])/g;
// Range shorthand: "AKs", "K4o", "A5s" and the letter pairs "AA" to "TT".
const SHORT_RE = /(^|[^A-Za-z0-9])(?:([AKQJT2-9])([AKQJT2-9])([so])|(AA|KK|QQ|JJ|TT))(?![A-Za-z0-9])/g;

const suitedTile = (rank, suit) => `<span class="ct ct-${suit}" data-suit="${suit}">${shown(rank)}<span class="ct-suit">${{ s: '♠', h: '♥', d: '♦', c: '♣' }[suit]}\uFE0E</span></span>`;
const rankTile = (rank) => `<span class="ct ct-rank">${shown(rank)}</span>`;

function specific(run) {
  const cards = [...run.matchAll(ONE_CARD_RE)].map(([, rank, glyph]) => [rank, SUIT_OF[glyph]]);
  const label = cards.map(([rank, suit]) => `${RANK_NAME[rank]} of ${SUIT_NAME[suit]}`).join(', ');
  return `<span class="ct-hand" role="img" aria-label="${label}">${cards.map(([rank, suit]) => suitedTile(rank, suit)).join('')}</span>`;
}

/**
 * Rank tiles for a hand class. `mark` adds a small "s" / "o" tag for shorthand like "AKs", where no
 * word follows; a written-out class keeps its own word ("J-10 offsuit") after the tiles instead.
 */
function handClass(hi, lo, kind, mark) {
  const pair = hi === lo;
  const label = pair ? `pair of ${RANK_NAME[hi]}s` : `${RANK_NAME[hi]}-${RANK_NAME[lo]}${kind ? ` ${kind}` : ''}`;
  const tag = mark && kind ? `<span class="ct-mark ct-mark-${kind}">${kind === 'suited' ? 's' : 'o'}</span>` : '';
  const cls = kind ? ` ct-${kind}` : pair ? ' ct-pair' : '';
  return `<span class="ct-hand ct-class${cls}" role="img" aria-label="${label}">${rankTile(hi)}${rankTile(lo)}${tag}</span>`;
}

const PASSES = [
  [CARDS_RE, (_, lead, run) => `${lead}${specific(run)}`],
  [CLASS_RE, (whole, lead, hi, lo, kind) => {
    if (!kind && hi !== lo) return whole;
    // The word stays as text after the tiles, so the sentence still reads "J-10 offsuit".
    return `${lead}<span class="ct-phrase">${handClass(hi, lo, kind ?? '', false)}${kind ? ` ${kind}` : ''}</span>`;
  }],
  [SHORT_RE, (whole, lead, a, b, so, pair) => {
    if (pair) return `${lead}${handClass(pair[0], pair[1], '', false)}`;
    if (a === b) return whole;
    return `${lead}${handClass(a, b, so === 's' ? 'suited' : 'offsuit', true)}`;
  }],
];

const HINT = /[♠♥♦♣]|(?:10|[2-9JQKA])-(?:10|[2-9JQKA])|[AKQJT2-9][AKQJT2-9]/;

/** Escaped HTML in, the same HTML with every named card or hand class drawn as tiles. */
export function cardTiles(html) {
  let out = String(html ?? '');
  if (!HINT.test(out)) return out;
  // Each pass rewrites only the text between tags, so tiles from an earlier pass (and glossary
  // buttons' attributes) are never read as card text again.
  for (const [re, fn] of PASSES) {
    out = out.split(/(<[^>]*>)/).map((part, i) => (i % 2 ? part : part.replace(re, fn))).join('');
  }
  return out;
}
