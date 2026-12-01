// Converts the GTOpen exporter's output (examples/rangelab_export.rs) into RangeLab's
// preflop pack: node --test-free usage `node tools/gtopen/to-pack.mjs RAW.json OUT.json REVISION`.
import { readFile, writeFile } from 'node:fs/promises';

const [raw, out, revision = 'unknown'] = process.argv.slice(2);
if (!raw || !out) {
  console.error('usage: node tools/gtopen/to-pack.mjs RAW.json OUT.json [GTOPEN_REVISION]');
  process.exit(1);
}
const source = JSON.parse(await readFile(raw, 'utf8'));
const { config } = source;
if (config.rake_pct !== 0) throw new Error('RangeLab grades zero-rake games; re-export with rake_pct 0.');

// RangeLab lets only the small blind complete. A solve with limping allowed is used for the
// small blind's unopened pots and the lines that follow its raise, and nothing else.
const sbComplete = config.limp === true;
const keep = (node) => !sbComplete || (node.raisers.length === 0 ? node.actor === 'SB' : node.raisers[0].position === 'SB');
const gap = source.brGapBB.reduce((sum, value) => sum + value, 0);
const pack = {
  engine: 'GTOpen (Apache-2.0) https://github.com/MatthewPDingle/GTOpen',
  revision,
  iterations: source.iterations,
  bestResponseGapBB: Math.round(gap * 10000) / 10000,
  game: {
    players: config.positions.length,
    stack: config.stack,
    rakeRate: 0,
    ...(sbComplete ? { limp: 'SB' } : {}),
    model: `${config.realization}${config.leaf_net ? ` ${config.leaf_net}` : ''}${config.card_removal ? ', card removal' : ''}`,
    sizes: {
      open: config.open_raises,
      openBySeat: config.open_raises_by_seat,
      threeBet: { inPosition: config.raise_mults, outOfPosition: config.raise_mults_oop },
      fourBet: { inPosition: config.fourbet_mults, outOfPosition: config.fourbet_mults_oop },
    },
  },
  nodes: source.nodes.filter(keep).map((node) => ({
    actor: node.actor,
    raisers: node.raisers,
    pot: node.pot,
    invested: node.invested,
    toCall: node.toCall,
    actions: node.actions.map(({ kind, to }) => ({ kind, to })),
    hands: node.hands,
  })),
};
await writeFile(out, JSON.stringify(pack));
console.log(`${pack.nodes.length} nodes, summed best-response gap ${pack.bestResponseGapBB} bb after ${pack.iterations} iterations`);
