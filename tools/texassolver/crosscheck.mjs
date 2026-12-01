#!/usr/bin/env node
// Solves the same turn/river spots with postflop-solver (the engine RangeLab
// runs in the browser) and with TexasSolver, then compares strategies.
// Usage: node crosscheck.mjs spots.json <postflop crosscheck binary> <TexasSolver console_solver> <TexasSolver resources dir> <work dir>
// TexasSolver silently treats every showdown as a tie when it cannot find
// resources/compairer, so the resources dir is required.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const [spotsFile, binaryEngine, texasEngine, texasResources, work] = process.argv.slice(2);
if (!existsSync(join(texasResources, 'compairer', 'card5_dic_sorted.txt'))) throw new Error('TexasSolver resources dir lacks compairer/card5_dic_sorted.txt');
const spots = JSON.parse(readFileSync(spotsFile, 'utf8'));
const TARGET_PCT = 0.1;
mkdirSync(work, { recursive: true });

const sortKey = (combo) => {
  const a = combo.slice(0, 2), b = combo.slice(2, 4);
  return [a, b].sort().join('');
};
// Maps either engine's action label to a shared name such as "bet:50".
function norm(label) {
  const s = label.toUpperCase();
  if (s.startsWith('CHECK')) return 'check';
  if (s.startsWith('FOLD')) return 'fold';
  if (s.startsWith('CALL')) return 'call';
  const n = Math.round(Number((s.match(/[\d.]+/) || [0])[0]));
  if (s.startsWith('ALLIN')) return `bet:${n}`;
  if (s.startsWith('BET')) return `bet:${n}`;
  if (s.startsWith('RAISE')) return `raise:${n}`;
  return s;
}

function texasInput(spot, out) {
  const board = spot.board.match(/../g).join(',');
  const streets = spot.board.length === 10 ? ['river'] : ['turn', 'river'];
  const lines = [
    `set_pot ${spot.pot}`, `set_effective_stack ${spot.stack}`, `set_board ${board}`,
    `set_range_ip ${spot.ip}`, `set_range_oop ${spot.oop}`,
  ];
  for (const street of streets) for (const p of ['oop', 'ip']) {
    lines.push(`set_bet_sizes ${p},${street},bet,50,100`);
    if (p === 'oop') lines.push(`set_bet_sizes oop,${street},donk,50,100`);
    lines.push(`set_bet_sizes ${p},${street},raise`, `set_bet_sizes ${p},${street},allin`);
  }
  lines.push('set_allin_threshold 0.99', 'build_tree', 'set_thread_num 2', `set_accuracy ${TARGET_PCT}`,
    'set_max_iteration 1000', 'set_print_interval 25', 'set_use_isomorphism 1', 'start_solve',
    'set_dump_rounds 1', `dump_result ${out}`);
  return lines.join('\n') + '\n';
}

function texasNode(node) {
  const actions = node.strategy.actions.map(norm);
  const hands = {};
  for (const [combo, s] of Object.entries(node.strategy.strategy)) hands[sortKey(combo)] = s;
  return { actions, hands };
}

function binaryNode(node) {
  const actions = node.actions.map(norm);
  const hands = {};
  for (const [combo, h] of Object.entries(node.hands)) hands[sortKey(combo)] = { ...h };
  return { actions, hands };
}

// Range frequencies use postflop-solver's reach weights for both engines.
function compare(bin, tex) {
  const shared = bin.actions.filter((a) => tex.actions.includes(a));
  if (shared.length !== bin.actions.length || shared.length !== tex.actions.length) {
    return { error: `action mismatch: ${bin.actions} vs ${tex.actions}` };
  }
  const freq = { binary: {}, texas: {} };
  let wsum = 0, l1 = 0, worst = { combo: null, diff: 0 };
  for (const [combo, h] of Object.entries(bin.hands)) {
    const t = tex.hands[combo];
    if (!t) continue;
    wsum += h.w;
    let d = 0;
    shared.forEach((a, i) => {
      const ti = tex.actions.indexOf(a);
      freq.binary[a] = (freq.binary[a] || 0) + h.w * h.s[i];
      freq.texas[a] = (freq.texas[a] || 0) + h.w * t[ti];
      d += Math.abs(h.s[i] - t[ti]);
    });
    d /= 2;
    l1 += h.w * d;
    if (d > worst.diff) worst = { combo, diff: d };
  }
  for (const k of Object.keys(freq)) for (const a of shared) freq[k][a] = Math.round(1000 * freq[k][a] / wsum) / 10;
  const rangeGap = Math.max(...shared.map((a) => Math.abs(freq.binary[a] - freq.texas[a])));
  return { actions: shared, freq, rangeGapPct: Math.round(rangeGap * 10) / 10,
    comboDiffPct: Math.round(1000 * l1 / wsum) / 10,
    worst: { combo: worst.combo, diffPct: Math.round(1000 * worst.diff) / 10 } };
}

const results = [];
for (const spot of spots) {
  const req = { ...spot, bet: '50%, 100%, a', raise: 'a', target_pct: TARGET_PCT, max_iter: 1000 };
  const binOut = JSON.parse(execFileSync(binaryEngine, { input: JSON.stringify(req), maxBuffer: 1 << 26 }).toString());
  const texFile = join(work, `${spot.id}.texas.json`);
  const inFile = join(work, `${spot.id}.texas.txt`);
  writeFileSync(inFile, texasInput(spot, texFile));
  const t0 = Date.now();
  const log = execFileSync(texasEngine, ['-i', inFile, '-r', texasResources], { cwd: work, maxBuffer: 1 << 26 }).toString();
  const texMs = Date.now() - t0;
  const expl = [...log.matchAll(/Total exploitability ([\d.]+)/g)].pop()?.[1];
  const tex = JSON.parse(readFileSync(texFile, 'utf8'));
  const check = Object.keys(tex.childrens).find((k) => k.startsWith('CHECK'));
  const row = {
    id: spot.id, board: spot.board,
    exploitabilityPct: { binary: +binOut.exploitability_pct.toFixed(3), texas: +Number(expl).toFixed(3) },
    ms: { binary: binOut.ms, texas: texMs },
    oopRoot: compare(binaryNode(binOut.root), texasNode(tex)),
    ipAfterCheck: compare(binaryNode(binOut.after_check), texasNode(tex.childrens[check])),
  };
  results.push(row);
  console.error(`${spot.id}: root gap ${row.oopRoot.rangeGapPct} pts, combo diff ${row.oopRoot.comboDiffPct}%; after check gap ${row.ipAfterCheck.rangeGapPct} pts, combo diff ${row.ipAfterCheck.comboDiffPct}%`);
}
console.log(JSON.stringify({ generated: new Date().toISOString(), targetExploitabilityPct: TARGET_PCT, results }, null, 2));
