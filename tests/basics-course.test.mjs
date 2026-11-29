import test from 'node:test';
import assert from 'node:assert/strict';
import { courseContent, createBasicsCourse, renderBasicsCourse, updateBasicsCourse } from '../src/basics-course.js';

function startQuiz() {
  return courseContent.lessons.reduce((state) => updateBasicsCourse(state, 'basics-next'), createBasicsCourse());
}

function answerQuestion(state, answer) {
  const answered = updateBasicsCourse(state, 'basics-answer', String(answer));
  return updateBasicsCourse(answered, 'basics-next');
}

test('basics lessons teach the quiz topics and can be revisited before the first answer', () => {
  const first = createBasicsCourse();
  const hands = updateBasicsCourse(first, 'basics-next');
  const actions = updateBasicsCourse(hands, 'basics-next');
  const quiz = updateBasicsCourse(actions, 'basics-next');

  assert.match(renderBasicsCourse(first), /Under the gun[\s\S]+Two players dealt in/);
  assert.match(renderBasicsCourse(hands), /Straight flush[\s\S]+High card[\s\S]+Kicker example/);
  assert.match(renderBasicsCourse(actions), /All-in[\s\S]+Call 6 BB or raise to 10 BB/);
  assert.equal(quiz.phase, 'quiz');
  assert.deepEqual(updateBasicsCourse(quiz, 'basics-back'), actions);
  assert.equal(updateBasicsCourse(first, 'basics-back'), first);
});

test('quiz feedback appears only after a valid choice is locked in', () => {
  const quiz = startQuiz();
  const firstQuestion = courseContent.questions[0];
  const pendingMarkup = renderBasicsCourse(quiz);
  assert.match(pendingMarkup, /Question 1 of 8/);
  assert.equal((pendingMarkup.match(/data-answer=/g) ?? []).length, 3);
  assert.doesNotMatch(pendingMarkup, /is-correct|Correct answer|<div class="basics-feedback/);
  assert.equal(updateBasicsCourse(quiz, 'basics-next'), quiz);
  for (const invalid of ['', '01', '3', null, undefined]) {
    assert.equal(updateBasicsCourse(quiz, 'basics-answer', invalid), quiz);
  }

  const answered = updateBasicsCourse(quiz, 'basics-answer', '0');
  assert.equal(answered.answers[firstQuestion.id], 0);
  assert.equal(updateBasicsCourse(answered, 'basics-answer', String(firstQuestion.correct)), answered);
  assert.match(renderBasicsCourse(answered), /is-incorrect[\s\S]+Your answer[\s\S]+is-correct[\s\S]+Correct answer/);
  assert.ok(renderBasicsCourse(answered).includes(firstQuestion.explanation));
  assert.match(renderBasicsCourse(updateBasicsCourse(answered, 'basics-next')), /Question 2 of 8/);
});

test('completion scores the quiz and retries only the missed questions', () => {
  const questions = courseContent.questions;
  const missedIndexes = [0, 5];
  const completed = questions.reduce((state, question, index) => {
    const answer = missedIndexes.includes(index) ? (question.correct + 1) % question.options.length : question.correct;
    return answerQuestion(state, answer);
  }, startQuiz());

  assert.equal(completed.phase, 'complete');
  assert.match(renderBasicsCourse(completed), /6 of 8 correct/);
  assert.match(renderBasicsCourse(completed), /Retry missed questions/);
  const retry = updateBasicsCourse(completed, 'basics-retry');
  assert.equal(retry.phase, 'quiz');
  assert.deepEqual(retry.order, missedIndexes.map((index) => questions[index].id));
  assert.match(renderBasicsCourse(retry), /Question 1 of 2/);

  const fixed = missedIndexes.reduce((state, index) => answerQuestion(state, questions[index].correct), retry);
  assert.equal(fixed.phase, 'complete');
  assert.match(renderBasicsCourse(fixed), /8 of 8 correct/);
  assert.doesNotMatch(renderBasicsCourse(fixed), /Retry missed questions/);
  assert.equal(updateBasicsCourse(fixed, 'basics-retry'), fixed);
});
