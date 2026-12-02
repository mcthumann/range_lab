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
  if (sizeMiss) {
    const committed = spot.heroCommitted ?? 0;
    const yours = round2(committed + result.sizingMeta.size);
    const target = round2(committed + feedback.bestSize);
    text = `The ${yours} BB size was ${target < yours ? 'larger' : 'smaller'} than this spot called for. Aim closer to ${target} BB next time.`;
  } else if (tone === 'ungraded') {
    text = 'This line was outside the available reference. The decision was left ungraded.';
  } else if (tone === 'miss') {
    text = `You played ${actionName(action).toLowerCase()}; the strategy plays ${actionName(best).toLowerCase()}${loss > 0.005 ? ` (${round2(loss)} BB better)` : ''}.`;
  } else if (action?.id === 'fold' && spot.toCall > 0) {
    text = `Folding saved the ${round2(spot.toCall)} BB it would have taken to continue.`;
  } else {
    text = `Your ${actionName(action).toLowerCase()} fit the strategy for this spot.`;
  }
  // The takeaway distills, it does not repeat: the transferable rule from the lesson (lesson.js) is
  // the line to carry into the next hand, with what happened under it. The dialog's own sentences
  // are not copied here.
  const rule = insight?.rule ?? '';
  return { street: spot.street, priority, loss: loss ?? 0, estimate, continuation, rule, key: rule ? null : insight?.key, detail: rule ? null : insight?.followUp, text };
}

/** Pick one point for a routine hand. Add a second when another decision merits review. */
export function selectHandTakeaways(notes = []) {
  if (!notes.length) return [];
  const ranked = [...notes].reverse().sort((a, b) => b.priority - a.priority || b.loss - a.loss);
  const [first, ...rest] = ranked;
  const second = rest.find((note) => (note.priority === 2 || (note.priority === 1 && (note.rule || note.key)))
    && (note.rule || note.key || note.text) !== (first.rule || first.key || first.text));
  return second ? [first, second].sort((a, b) => notes.indexOf(a) - notes.indexOf(b)) : [first];
}
