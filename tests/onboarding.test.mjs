import assert from 'node:assert/strict';
import test from 'node:test';
import { onboardingSources, renderOnboarding, toggleOnboardingSource } from '../src/onboarding.js';

test('keeps legacy choices and lets players pick several rooms or replace them with no experience', () => {
  const legacy = { source: 'pokerstars' };
  assert.deepEqual(onboardingSources(legacy), ['pokerstars']);
  const sources = toggleOnboardingSource(legacy, 'ggpoker', true);
  assert.deepEqual(sources, ['pokerstars', 'ggpoker']);
  assert.deepEqual(toggleOnboardingSource({ sources }, 'pokerstars', false), ['ggpoker']);
  assert.deepEqual(toggleOnboardingSource({ sources }, 'none', true), ['none']);
  assert.deepEqual(toggleOnboardingSource({ sources: ['none'] }, 'live', true), ['live']);
  assert.deepEqual(onboardingSources({ ...legacy, sources: [] }), []);
});

test('keeps every selected guide and the file chooser available after an import', () => {
  const html = renderOnboarding({
    stage: 'source',
    preferences: { sources: ['pokerstars', 'ggpoker'] },
    hands: [{ site: 'PokerStars' }, { site: 'PokerStars' }, { site: 'GGPoker' }],
    activeGuide: 'ggpoker',
  });
  assert.match(html, /data-onboarding-source="pokerstars" checked/);
  assert.match(html, /data-setup-guide="pokerstars"/);
  assert.match(html, /data-setup-guide="ggpoker" open/);
  assert.match(html, /3 hands imported/);
  assert.match(html, /PokerStars · 2/);
  assert.match(html, /GGPoker · 1/);
  assert.match(html, /Add more hand history files/);
  assert.match(html, /View my profile/);
  assert.ok(html.indexOf('Add more hand history files') < html.indexOf('Where have you played?'));
  assert.ok(html.indexOf('View my profile') < html.indexOf('Where have you played?'));
});
