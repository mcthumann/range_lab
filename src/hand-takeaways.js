import { explanationNeed } from './hand-read.js';
import { decisionInsight } from './insight.js';

const round2 = (value) => Math.round(value * 100) / 100;
const actionName = (action) => action?.label ?? action?.id ?? '';

/** Keep a short coaching note at the time of the decision, before later cards are known. */
export function handTakeaway(feedback, continuation = null) {
  if (!feedback?.spot || !feedback.result) return null;
  const { spot, result, tone, action, best, read, questions } = feedback;
  const sizeMiss = feedback.sizeTone === 'miss' && Number.isFinite(feedback.bestSize) && result.sizingMeta;
  const loss = sizeMiss ? feedback.sizeLoss : feedback.loss;
  const need = explanationNeed({ actions: result.actions, factors: result.factors, heroCards: spot.heroCards, board: spot.board, read });
  const priority = tone === 'miss' || sizeMiss ? 2 : need.show && tone !== 'ungraded' ? 1 : 0;
  const estimate = (sizeMiss ? result.sizingMeta.confidence?.bars : result.confidence?.bars) === 1;
  const insight = tone === 'ungraded' || sizeMiss ? null
    : decisionInsight({ spot, result, read, questions, chosen: action, tone, full: need.show, brief: priority === 0 });
  let text;
  let sizeWhy = '';
  if (sizeMiss) {
    const committed = spot.heroCommitted ?? 0;
    const yours = round2(committed + result.sizingMeta.size);
    const target = round2(committed + feedback.bestSize);
    const larger = target < yours;
    sizeWhy = larger
      ? 'An oversized bet changes who continues: the weaker hands that would pay a smaller size fold, and mostly hands that beat you or nearly do call. You risk more chips to win from fewer hands.'
      : 'An undersized bet lets draws and weaker hands continue at a cheap price, and leaves chips behind with the hands that would have paid more. The size sets the price everyone behind you gets.';
    text = `You chose ${yours} BB; the strategy's size here is ${target} BB, ${larger ? 'smaller' : 'larger'} than yours.`;
  } else if (tone === 'ungraded') {
    text = 'This line was outside the available reference. The decision was left ungraded.';
  } else if (tone === 'miss') {
    text = `You played ${actionName(action).toLowerCase()}; the strategy plays ${actionName(best).toLowerCase()}${loss > 0.005 ? ` (${round2(loss)} BB better)` : ''}.`;
  } else if (action?.id === 'fold' && spot.toCall > 0) {
    text = `Folding saved the ${round2(spot.toCall)} BB it would have taken to continue.`;
  } else {
    text = `Your ${actionName(action).toLowerCase()} fit the strategy for this spot.`;
  }
  // The takeaway explains why the decision matters (lesson.js whyItMatters): what the action does to
  // the pot and to the hands that continue, which is what carries to the next hand. What happened
  // sits under it as a short fact; the dialog's own sentences are not copied here.
  const rule = insight?.rule ?? '';
  const why = sizeWhy || insight?.why || '';
  const plain = !why && !rule;
  return { street: spot.street, priority, loss: loss ?? 0, estimate, continuation, rule, why, key: plain ? insight?.key : null, detail: plain ? insight?.followUp : null, text };
}

/** Pick one point for a routine hand. Add a second when another decision merits review. */
export function selectHandTakeaways(notes = []) {
  if (!notes.length) return [];
  const ranked = [...notes].reverse().sort((a, b) => b.priority - a.priority || b.loss - a.loss);
  const [first, ...rest] = ranked;
  const id = (note) => note.why || note.rule || note.key || note.text;
  const second = rest.find((note) => (note.priority === 2 || (note.priority === 1 && (note.why || note.rule || note.key)))
    && id(note) !== id(first));
  return second ? [first, second].sort((a, b) => notes.indexOf(a) - notes.indexOf(b)) : [first];
}
