import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHandHistory, analyzeProfile } from '../src/hand-history.js';
import { buildProfileSummary, generateProfileSummary, onDeviceAiAvailability } from '../src/profile-summary.js';
import { renderProfile } from '../src/profile-ui.js';

const fixture = readFileSync(new URL('../data/sample-hands/sample-6max-session.txt', import.meta.url), 'utf8');
const imports = parseHandHistory(fixture.replaceAll('25190010', '12990010')).hands;
const drills = Array.from({ length: 12 }, () => ({
  mode: 'preflop', domain: 'bb-defense', grade: 'strong', evLoss: 0,
  tablePlayers: 6, stackDepth: 100, reference: 'estimate',
}));

test('summary separates observed stats and practice evidence with exact denominators', () => {
  const demo = parseHandHistory(fixture).hands;
  assert.equal(buildProfileSummary({ imported: demo }), null);
  const evidence = buildProfileSummary({
    imported: [...imports, { ...imports[0], tournament: true }, ...demo],
    drills: [...drills, { mode: 'hand', grade: 'mixed' }],
  });
  assert.equal(evidence.sample.imports.count, 24);
  assert.equal(evidence.sample.imports.excludedTournaments, 1);
  assert.deepEqual(evidence.sample.imports.tableSizes, [6]);
  assert.equal(evidence.sample.imports.stackSamples, 24);
  assert.equal(evidence.sample.training.stackSamples, 12);
  assert.equal(evidence.sample.training.estimate, 12);
  assert.equal(evidence.sample.training.count, 13);
  assert.ok(evidence.highlights.some((f) => f.source === 'imported' && f.group === 'leaks' && f.drill?.id));
  assert.ok(evidence.highlights.some((f) => f.source === 'training' && f.group === 'strengths' && f.sample.count === 12));
  assert.equal(buildProfileSummary({ imported: imports.slice(0, 1) }).highlights.length, 0);
  assert.doesNotMatch(JSON.stringify(evidence), /heroName|heroCards|potBB|netBB|12990010/);
});

test('the profile renders grounded drill targets and escapes model text', () => {
  const summary = buildProfileSummary({ imported: imports, drills });
  const html = renderProfile(analyzeProfile(imports, drills), {
    summary, uploadedCount: imports.length,
    summaryAi: { provider: 'on-device', saved: { text: '<img src=x>', provider: 'on-device' } },
  });
  assert.match(html, /24 imported hands/);
  assert.match(html, /12 trainer decisions/);
  assert.match(html, /data-map-practice="preflop-co-open"/);
  assert.match(html, /On-device AI/);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.doesNotMatch(html, /<img src=x>/);
});

test('endpoint receives the profile task and accepts only usable summary text', async () => {
  const evidence = buildProfileSummary({ imported: imports, drills });
  const endpoint = 'https://coach.example/coach';
  const fetcher = async (url, options) => {
    assert.equal(url, endpoint);
    const posted = JSON.parse(options.body);
    assert.equal(posted.task, 'profile-summary');
    assert.deepEqual(posted.evidence, evidence);
    return { ok: true, json: async () => ({ summary: 'Review your preflop participation first.' }) };
  };
  assert.equal(await generateProfileSummary(evidence, { endpoint, fetcher }), 'Review your preflop participation first.');
  await assert.rejects(generateProfileSummary(evidence, {
    endpoint, fetcher: async () => ({ ok: true, json: async () => ({ summary: '' }) }),
  }), /usable summary/);
});

test('on-device generation sends evidence to the model and releases the session', async () => {
  let destroyed = false;
  const evidence = buildProfileSummary({ drills });
  const model = {
    availability: async () => 'available',
    create: async () => ({
      async prompt(prompt, options) {
        assert.match(prompt, /"training":/);
        assert.ok(options.responseConstraint.required.includes('summary'));
        return '{"summary":"Your blind-defense drill results are an encouraging practice signal."}';
      },
      destroy() { destroyed = true; },
    }),
  };
  assert.match(await generateProfileSummary(evidence, { model }), /practice signal/);
  assert.equal(destroyed, true);
});

test('the on-device model is never downloaded without the player approving it', async () => {
  let created = 0;
  const model = {
    availability: async () => 'downloadable',
    create: async () => { created += 1; return { prompt: async () => JSON.stringify({ summary: 'Fine.' }), destroy() {} }; },
  };
  const evidence = { leaks: [] };
  await assert.rejects(generateProfileSummary(evidence, { model }), (error) => error.code === 'needs-download');
  assert.equal(created, 0);
  assert.equal(await generateProfileSummary(evidence, { model, allowDownload: true }), 'Fine.');
  assert.equal(created, 1);
  assert.equal(await onDeviceAiAvailability(model), 'downloadable');
  assert.equal(await onDeviceAiAvailability(undefined), 'unavailable');
});
