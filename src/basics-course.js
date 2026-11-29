const seats = [
  ['UTG', 'Under the gun'],
  ['HJ', 'Hijack'],
  ['CO', 'Cutoff'],
  ['BTN', 'Button'],
  ['SB', 'Small blind'],
  ['BB', 'Big blind'],
];

const handRanks = [
  ['Straight flush', 'Five in sequence, all one suit. A royal flush is the ace-high version.'],
  ['Four of a kind', 'Four cards of one rank.'],
  ['Full house', 'Three of one rank plus a pair.'],
  ['Flush', 'Five cards of one suit.'],
  ['Straight', 'Five in sequence. A–2–3–4–5 is five-high.'],
  ['Three of a kind', 'Three cards of one rank.'],
  ['Two pair', 'Two cards of one rank and two of another.'],
  ['One pair', 'Two cards of one rank.'],
  ['High card', 'The highest card leads when there is no other combination.'],
];

const actions = [
  ['Check', 'Pass the action when you owe no more chips.'],
  ['Bet', 'Put in the first wager on a street with no wager yet.'],
  ['Fold', 'Give up your hand and any chips you already put in.'],
  ['Call', 'Match what you still owe, up to the chips you have left.'],
  ['Raise', 'Increase the current wager when betting is open to you.'],
  ['All-in', 'Commit your remaining chips. This can be a call, bet, or raise.'],
];

export const courseContent = {
  lessons: [
    { id: 'positions', title: 'Who acts first?' },
    { id: 'hands', title: 'Which hand wins?' },
    { id: 'actions', title: 'What can you play?' },
  ],
  questions: [
    {
      id: 'six-max-first',
      prompt: 'A six-player hand just started. Who acts first preflop?',
      options: ['Small blind', 'Under the gun', 'Button'],
      correct: 1,
      explanation: 'Preflop starts immediately to the left of the big blind. At a six-player table, that seat is under the gun.',
    },
    {
      id: 'flop-first',
      prompt: 'The cutoff, button, and big blind see the flop. Who acts first?',
      options: ['Big blind', 'Cutoff', 'Button'],
      correct: 0,
      explanation: 'After the flop, start just left of the button. The small blind folded, so the big blind acts first. The button acts last if still in.',
    },
    {
      id: 'heads-up-blinds',
      prompt: 'Only two players were dealt in. Who posts the small blind and acts first preflop?',
      options: ['The player off the button', 'Whoever won the last hand', 'The button'],
      correct: 2,
      explanation: 'At a two-player table the button also posts the small blind. The button acts first preflop and the big blind acts first on later streets.',
    },
    {
      id: 'best-five',
      prompt: 'The board is A♠ K♠ Q♠ J♠ T♠. You have A♥ A♦ and your opponent has 7♣ 6♥. Who wins?',
      options: ['You', 'You split the pot', 'Your opponent'],
      correct: 1,
      explanation: 'The five board cards already make a royal flush. Each player can use all five community cards, so both play the same hand.',
    },
    {
      id: 'hand-order',
      prompt: 'One player has a queen-high flush. The other has an ace-high straight. Which wins?',
      options: ['The flush', 'The straight', 'They tie'],
      correct: 0,
      explanation: 'Compare hand categories first. Any flush outranks a straight in Texas Hold’em, regardless of the cards’ ranks.',
    },
    {
      id: 'kickers',
      prompt: 'The board is Q♠ Q♦ 9♣ 4♥ 2♣. You have A♥ 5♠ and your opponent has K♥ J♦. Who wins?',
      options: ['Your opponent', 'You split the pot', 'You'],
      correct: 2,
      explanation: 'Both players have a pair of queens. Your first kicker is an ace and your opponent’s is a king. That settles the hand before the lower kickers matter.',
    },
    {
      id: 'facing-bet',
      prompt: 'You face the first bet on the turn and have plenty of chips. Which actions are open to you?',
      options: ['Check, bet, or fold', 'Fold, call, or raise', 'Check, call, or raise'],
      correct: 1,
      explanation: 'You owe chips to stay in. Calling pays that price, raising increases it, and folding gives up the hand.',
    },
    {
      id: 'minimum-raise',
      prompt: 'On the flop a player bets 2 BB and another raises to 6 BB. What is your smallest full raise-to size?',
      options: ['10 BB', '8 BB', '12 BB'],
      correct: 0,
      explanation: 'The last raise added 4 BB to the 2 BB bet. A full raise must add at least another 4 BB to the current 6 BB wager.',
    },
  ],
};

const { lessons, questions } = courseContent;

export function createBasicsCourse() {
  return { phase: 'lesson', index: 0, order: questions.map((question) => question.id), answers: {} };
}

function getQuestion(state) {
  return questions.find((question) => question.id === state.order[state.index]);
}

function missedQuestions(state) {
  return questions.filter((question) => state.answers[question.id] !== question.correct);
}

export function updateBasicsCourse(state, command, answerId) {
  if (state.phase === 'lesson') {
    if (command === 'basics-back' && state.index > 0) return { ...state, index: state.index - 1 };
    if (command !== 'basics-next') return state;
    if (state.index < lessons.length - 1) return { ...state, index: state.index + 1 };
    return { ...state, phase: 'quiz', index: 0 };
  }

  if (state.phase === 'quiz') {
    const question = getQuestion(state);
    const answered = Object.hasOwn(state.answers, question.id);
    if (command === 'basics-answer' && !answered && /^[0-2]$/.test(String(answerId))) {
      return { ...state, answers: { ...state.answers, [question.id]: Number(answerId) } };
    }
    if (command === 'basics-back' && state.index === 0 && !answered && state.order.length === questions.length) {
      return { ...state, phase: 'lesson', index: lessons.length - 1 };
    }
    if (command !== 'basics-next' || !answered) return state;
    if (state.index < state.order.length - 1) return { ...state, index: state.index + 1 };
    return { ...state, phase: 'complete', index: 0 };
  }

  if (state.phase === 'complete' && command === 'basics-retry') {
    const missed = missedQuestions(state);
    if (!missed.length) return state;
    const answers = Object.fromEntries(questions
      .filter((question) => state.answers[question.id] === question.correct)
      .map((question) => [question.id, question.correct]));
    return { phase: 'quiz', index: 0, order: missed.map((question) => question.id), answers };
  }

  return state;
}

const lessonBodies = {
  positions: () => `
    <div class="basics-table">
      <ol class="basics-position-grid" aria-label="Clockwise six-player seat order, starting with the first preflop action">
        ${seats.map(([code, label]) => `<li data-position="${code}"><strong>${code}</strong><span>${label}</span></li>`).join('')}
      </ol>
    </div>
    <dl class="basics-positions">
      <div><dt>Preflop</dt><dd>Before the cards come out, the small and big blinds post forced bets. Action starts left of the big blind and goes clockwise.</dd></div>
      <div><dt>Flop, turn, river</dt><dd>Three board cards, then one, then one. Each round starts with the first player still able to act to the left of the button.</dd></div>
      <div><dt>Two players dealt in</dt><dd>The button posts the small blind and acts first preflop. The big blind acts first on every later street.</dd></div>
    </dl>`,
  hands: () => `
    <p>At showdown, play your best five cards using any combination of your two hole cards and the five board cards. Suits have equal rank. Identical winning five-card hands split the pot.</p>
    <ol class="basics-ranks" aria-label="Poker hands, strongest first">
      ${handRanks.map(([name, detail]) => `<li><strong>${name}</strong><span>${detail}</span></li>`).join('')}
    </ol>
    <div class="basics-example">
      <strong>Kicker example</strong>
      <p>On K♠ K♦ 8♣ 5♦ 2♠, A♥ J♣ beats Q♥ J♦. Both have kings, so compare the next highest card in each best five. The ace beats the queen.</p>
    </div>`,
  actions: () => `
    <dl class="basics-positions basics-action-list">
      ${actions.map(([name, detail]) => `<div><dt>${name}</dt><dd>${detail}</dd></div>`).join('')}
    </dl>
    <p>If everyone before the big blind calls or folds preflop, the big blind already paid the current price and can check or raise.</p>
    <div class="basics-example">
      <strong>Call 6 BB or raise to 10 BB</strong>
      <p>If one player bets 2 BB and the next raises to 6 BB, you can call 6 BB if you have put in nothing this street. A full raise must add at least the last 4 BB increase, so your minimum is 10 BB total. BB stands for big blinds.</p>
    </div>`,
};

function renderLesson(state) {
  const lesson = lessons[state.index];
  return `<p class="basics-progress">Lesson ${state.index + 1} of ${lessons.length}</p>
    <h2 id="basics-course-title">${lesson.title}</h2>
    <div class="basics-lesson">${lessonBodies[lesson.id]()}</div>
    <div class="basics-actions">
      ${state.index > 0 ? '<button type="button" class="button button-ghost" data-command="basics-back">Back</button>' : ''}
      <button type="button" class="button button-primary" data-command="basics-next">${state.index === lessons.length - 1 ? 'Start quiz' : 'Next lesson'}</button>
    </div>`;
}

function renderQuiz(state) {
  const question = getQuestion(state);
  const answer = state.answers[question.id];
  const answered = answer !== undefined;
  const correct = answer === question.correct;
  const last = state.index === state.order.length - 1;
  return `<p class="basics-progress">Question ${state.index + 1} of ${state.order.length}</p>
    <h2 id="basics-course-title">${question.prompt}</h2>
    <div class="basics-options">
      ${question.options.map((option, index) => {
        const result = answered && index === question.correct ? 'correct' : answered && index === answer ? 'incorrect' : '';
        return `<button type="button" class="button button-ghost basics-option${result ? ` is-${result}` : ''}" data-command="basics-answer" data-answer="${index}" ${answered ? 'disabled' : ''}>${option}${result ? ` <span class="basics-option-result">${result === 'correct' ? 'Correct answer' : 'Your answer'}</span>` : ''}</button>`;
      }).join('')}
    </div>
    ${answered ? `<div class="basics-feedback ${correct ? 'is-correct' : 'is-incorrect'}" role="status"><strong>${correct ? 'Correct' : 'Try this reasoning'}</strong><p>${question.explanation}</p></div>` : ''}
    <div class="basics-actions">
      ${state.index === 0 && !answered && state.order.length === questions.length ? '<button type="button" class="button button-ghost" data-command="basics-back">Review lessons</button>' : ''}
      ${answered ? `<button type="button" class="button button-primary" data-command="basics-next">${last ? 'See results' : 'Next question'}</button>` : ''}
    </div>`;
}

function renderComplete(state) {
  const missed = missedQuestions(state).length;
  return `<h2 id="basics-course-title">Hold’em basics complete</h2>
    <p class="basics-progress">${questions.length - missed} of ${questions.length} correct</p>
    <div class="basics-actions">
      ${missed ? '<button type="button" class="button button-ghost" data-command="basics-retry">Retry missed questions</button>' : ''}
      <button type="button" class="button button-primary" data-command="basics-exit">Finish</button>
    </div>`;
}

export function renderBasicsCourse(state) {
  const renderPhase = { lesson: renderLesson, quiz: renderQuiz, complete: renderComplete };
  return `<section class="basics-course" aria-labelledby="basics-course-title">
    ${state.phase !== 'complete' ? '<button type="button" class="button button-ghost basics-exit" data-command="basics-exit">Close</button>' : ''}
    ${renderPhase[state.phase](state)}
  </section>`;
}
