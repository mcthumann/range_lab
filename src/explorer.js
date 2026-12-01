/**
 * @module explorer
 * Pure HTML string renderers for the Scenario Editor modal, Range Matrix tab, and Decision Graph tab.
 *
 * Key exports:
 * - `renderScenarioEditor(spot, feedback)`: Modal form (`#spotEditorDialog`) for editing seats,
 *   stacks, board cards, pot/call sizes, bet sizing stops, and registering custom spots.
 * - `renderRanges(spot, state, strategy)`: 13×13 Hero/Villain range grid with weight brush (`0/25/50/75/100%`),
 *   preset selector, and collapsible strategy breakdown.
 * - `renderPatternLesson(...)`, `renderGraph(...)`, `drawGraphEdges(...)`: Curriculum (`Study`) and
 *   personal history (`My play`) Decision Graph views with curved SVG transition edges.
 */
import { DECK, RANGE_PROFILES, getSpots, positionsFor, rangeMatrix } from './game.js';
import { canonicalHand, preflopRangeChart } from './preflop-gto.js';
import { rangeWeightBand, rangeWeightText } from './ranges.js';
import { strategyStudy } from './ui.js';
import {
  CURRICULUM_CHAPTERS,
  GRAPH_EDGES,
  GRAPH_FILTERS,
  GRAPH_NODES,
  GRAPH_STREETS,
  POT_TYPE_LABELS,
  buildSpotFromGraphNode,
  buildPersonalGraph,
  connectedPath,
  filterGraph,
  getGraphNode,
} from './knowledge-graph.js';

const suitSymbols = { s: '♠', h: '♥', d: '♦', c: '♣' };
const suitNames = { s: 'Spades', h: 'Hearts', d: 'Diamonds', c: 'Clubs' };
const textureNames = { dry: 'Dry', wet: 'Wet', paired: 'Paired', monotone: 'Monotone' };

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function option(value, label, current, disabled = false) {
  const selected = String(value) === String(current) ? ' selected' : '';
  return `<option value="${escapeHtml(value)}"${selected}${disabled ? ' disabled' : ''}>${escapeHtml(label)}</option>`;
}

function selectField(label, field, entries, current) {
  return `<label class="explorer-field">
    <span>${escapeHtml(label)}</span>
    <select name="${field}" data-field="${field}">
      ${entries.map(([value, text]) => option(value, text, current)).join('')}
    </select>
  </label>`;
}

function numberField(label, field, value, minimum, maximum, step, unit) {
  return `<label class="explorer-field">
    <span>${escapeHtml(label)}</span>
    <span class="explorer-unit-field">
      <input type="number" inputmode="decimal" name="${field}" data-field="${field}"
        value="${escapeHtml(value)}" min="${minimum}" max="${maximum}" step="${step}" required>
      <span aria-hidden="true">${unit}</span>
    </span>
  </label>`;
}

function cardLabel(card) {
  if (!card) return '';
  const rank = card.slice(0, -1);
  return `${rank === 'T' ? '10' : rank}${suitSymbols[card.at(-1)] ?? ''}`;
}

function cardField(label, field, current, unavailable) {
  const options = Object.entries(suitNames).map(([suit, name]) => `
    <optgroup label="${name}">
      ${DECK.filter(card => card.endsWith(suit)).map(card => (
        option(card, cardLabel(card), current, card !== current && unavailable.has(card))
      )).join('')}
    </optgroup>`);
  return `<label class="explorer-field explorer-card-field">
    <span>${escapeHtml(label)}</span>
    <select name="${field}" data-field="${field}" data-suit="${current?.at(-1) ?? ''}">
      ${options.join('')}
    </select>
  </label>`;
}

function rangeOptions(current) {
  const profiles = Object.entries(RANGE_PROFILES);
  if (typeof current === 'object') {
    profiles.push(['custom', 'Custom mix']);
  }
  return profiles;
}

export function renderScenarioEditor(state, { hasLiveHand = false } = {}) {
  const hero = state.heroCards ?? [];
  const board = state.board ?? [];
  const unavailable = new Set([...hero, ...board]);
  const positions = positionsFor(state.players).map(position => [position, position]);
  const stackDepths = [...new Set([40, 100, 200, state.stackDepth])].sort((a, b) => a - b);
  const stackOptions = stackDepths.map(depth => [depth, `${depth} bb`]);
  const spr = state.pot > 0 ? Math.round(state.effectiveStack / state.pot * 100) / 100 : 0;
  const boardCardNames = ['Flop 1', 'Flop 2', 'Flop 3', 'Turn', 'River'];
  return `<section class="explorer-dialog scenario-editor" id="scenario-editor" aria-labelledby="scenario-editor-title">
    <header class="explorer-dialog-header">
      <div>
        <h2 id="scenario-editor-title" tabindex="-1">Scenario preview</h2>
        <p class="scenario-preview-note">${hasLiveHand ? 'Explore a copy of this spot. Resume hand returns to the live hand.' : 'Explore a copy of this spot.'}</p>
      </div>
      <button class="explorer-close" type="button" data-close-editor aria-label="Close scenario editor">×</button>
    </header>
    <div class="explorer-dialog-content">
      <details class="scenario-group" data-editor-group="cards" open>
        <summary>${board.length ? 'Cards and board' : 'Hole cards'}</summary>
        <div class="explorer-card-fields">
          ${hero.map((card, index) => cardField(`Your card ${index + 1}`, `heroCards.${index}`, card, unavailable)).join('')}
          ${board.map((card, index) => cardField(boardCardNames[index], `board.${index}`, card, unavailable)).join('')}
        </div>
      </details>
      <details class="scenario-group" data-editor-group="pot">
        <summary>Pot and stack</summary>
        <div class="explorer-field-grid">
          ${numberField('Pot', 'pot', state.pot, 0.1, 1000, 'any', 'bb')}
          ${numberField('Amount to call', 'toCall', state.toCall, 0, state.effectiveStack, 'any', 'bb')}
          ${selectField('Starting stack', 'stackDepth', stackOptions, state.stackDepth)}
          ${numberField('Effective stack', 'effectiveStack', state.effectiveStack, 0.1, state.stackDepth, 'any', 'bb')}
          ${numberField('SPR', 'spr', spr, 0.01, Math.max(spr, state.stackDepth / Math.max(state.pot, 0.1)), 'any', '×')}
        </div>
      </details>
      ${board.length ? `<details class="scenario-group" data-editor-group="sizes">
        <summary>Board texture and bet sizes</summary>
        <div class="explorer-field-grid">
          ${selectField('Board texture', 'texture', Object.entries(textureNames), state.texture)}
          ${numberField('Small bet', 'betSizes.0', state.betSizes[0], 1, 500, 'any', '%')}
          ${numberField('Large bet', 'betSizes.1', state.betSizes[1], 1, 500, 'any', '%')}
        </div>
      </details>` : ''}
      <details class="scenario-group" data-editor-group="ranges">
        <summary>Positions and ranges</summary>
        <div class="explorer-field-grid">
          ${selectField('Your position', 'heroPosition', positions, state.heroPosition)}
          ${selectField('Opponent position', 'opponentPosition', positions, state.opponentPosition)}
          ${selectField('Hero range', 'heroRange', rangeOptions(state.heroRange), typeof state.heroRange === 'object' ? 'custom' : state.heroRange)}
          ${selectField('Opponent range', 'opponentRange', rangeOptions(state.opponentRange), typeof state.opponentRange === 'object' ? 'custom' : state.opponentRange)}
        </div>
      </details>
    </div>
  </section>`;
}

function matrixCell(cell, side, heroHand, basis, retainedHand) {
  const weight = Number(cell.weight) || 0;
  const current = side === 'hero' && cell.hand === heroHand;
  const term = basis === 'modeled' ? 'estimated line weight' : basis === 'chart' ? 'training chart weight' : 'range weight';
  const weightDescription = current && retainedHand === cell.hand ? 'included for analysis' : `${rangeWeightText(weight, basis)} ${term}`;
  const description = current && !weight
    ? 'dealt hand, outside this range'
    : `${weightDescription}${current ? ', dealt hand' : ''}`;
  return `<button type="button" class="explorer-range-cell${current ? ' is-current-hand' : ''}"
    data-range-side="${side}" data-range-hand="${escapeHtml(cell.hand)}" data-weight="${rangeWeightBand(weight)}"
    title="${escapeHtml(cell.hand)} · ${escapeHtml(description)}" aria-label="${escapeHtml(cell.hand)}, ${escapeHtml(description)}">
    ${escapeHtml(cell.hand)}
  </button>`;
}

function renderRange(state, side, label) {
  const position = state[`${side}Position`];
  const profile = state[`${side}Range`];
  const weights = state[`${side}RangeWeights`];
  const lineLabel = state[`${side}RangeLabel`];
  const chart = lineLabel ? null : preflopRangeChart(state, side);
  const matrix = rangeMatrix(chart?.weights ?? profile, position, weights, state.players);
  const isCustom = !lineLabel && (typeof profile === 'object' || Boolean(weights && Object.keys(weights).length));
  const basis = state[`${side}RangeBasis`] ?? (lineLabel ? 'modeled' : chart && !isCustom ? 'chart' : 'preset');
  const profileName = lineLabel ?? (isCustom ? 'Custom mix' : chart?.label ?? RANGE_PROFILES[profile] ?? profile);
  const definition = basis === 'modeled'
    ? 'Estimated share of each available hand class retained after the actions shown. Can change with actions and blockers.'
    : basis === 'chart'
      ? 'Training chart estimates of how often each hand takes this action or continues.'
      : 'Starting preset or custom weights for each hand class.';
  const heroHand = state.heroCards?.length === 2 ? canonicalHand(state.heroCards) : '';
  return `<section class="explorer-range" aria-label="${label} range matrix">
    <div class="explorer-range-heading">
      <div>
        <h3>${label} range</h3>
        <p title="${escapeHtml(definition)}">${escapeHtml(position)} <span aria-hidden="true">·</span> ${escapeHtml(profileName)} <span aria-hidden="true">·</span> ${basis === 'modeled' ? 'Estimated weights' : basis === 'chart' ? 'Training chart' : 'Range weights'}</p>
      </div>
      ${isCustom ? `<button class="explorer-reset" type="button" data-range-reset="${side}">Reset</button>` : ''}
    </div>
    <div class="explorer-matrix" role="group" aria-label="${escapeHtml(definition)}">${matrix.flat().map(cell => matrixCell(cell, side, heroHand, basis, state.heroRangeRetainedHand)).join('')}</div>
  </section>`;
}

export function renderRanges(state) {
  return `<section class="explorer-ranges" aria-label="Range explorer">
    <div class="explorer-range-layout">
      ${renderRange(state, 'hero', 'Hero')}
      ${renderRange(state, 'opponent', 'Opponent')}
    </div>
  </section>`;
}

function renderFilterGroup(label, key, items, activeValue) {
  return `<div class="kg-filter-group" role="group" aria-label="${escapeHtml(label)}">
    <div class="kg-filter-pills">
      ${items.map((item) => {
        const active = String(activeValue ?? 'all') === String(item.id);
        return `<button type="button" class="kg-pill${active ? ' is-active' : ''}"
          data-graph-filter="${escapeHtml(key)}" data-graph-value="${escapeHtml(item.id)}"
          aria-pressed="${active}">${escapeHtml(item.label)}</button>`;
      }).join('')}
    </div>
  </div>`;
}

function renderMiniBoard(board) {
  if (!board?.length) return '';
  return `<span class="kg-node-board" aria-label="Board ${board.map(cardLabel).join(', ')}">
    ${board.map((card) => `<span data-suit="${card.at(-1)}">${cardLabel(card)}</span>`).join('')}
  </span>`;
}

function renderPlayComparison(node, stat) {
  if (!stat?.heroMix) {
    return stat?.seen ? `<p class="kg-delta-empty">${stat.seen}/${stat.minSample} spots recorded</p>` : '';
  }

  const mixes = [
    { label: 'You', mix: stat.heroMix },
    { label: 'Benchmark', mix: stat.gtoMix },
  ];
  const passive = node.spot.spotType === 'rfi' ? 'Limp' : node.spot.toCall > 0 ? 'Call' : 'Check';
  return `<details class="kg-play-comparison">
    <summary>Frequencies · ${stat.seen} spots</summary>
    ${mixes.map(({ label, mix }) => {
      const segments = [
        { label: node.street === 'preflop' ? 'Raise' : 'Bet/Raise', pct: mix.agg, tone: 'gold' },
        { label: passive, pct: mix.passive, tone: passive === 'Check' ? 'violet' : 'sky' },
        { label: 'Fold', pct: mix.fold, tone: 'slate' },
      ].filter(({ pct }) => pct > 0);
      const legend = segments.map((s) => `${s.label} ${s.pct}%`).join(' · ');
      return `<div class="kg-mix">
        <div class="kg-mix-head"><span>${label}</span><span class="kg-mix-legend">${escapeHtml(legend)}</span></div>
        <div class="kg-mix-bar" aria-hidden="true">
          ${segments.map((s) => `<span class="kg-mix-seg tone-${s.tone}" style="width:${s.pct}%"></span>`).join('')}
        </div>
      </div>`;
    }).join('')}
    <p class="kg-delta-note">${escapeHtml(stat.deltaSummary)}</p>
  </details>`;
}

function renderSpotContext(node, spot) {
  const figures = [node.matchup, `${spot.pot} BB pot`, `${spot.effectiveStack} BB eff`];
  if (spot.spotType !== 'rfi' && spot.toCall > 0) figures.push(`${spot.toCall} BB to call`);
  return `<p class="kg-lesson-sub">${escapeHtml(figures.join(' · '))}</p>`;
}

function renderSpotLine(node, spot) {
  return `<div class="kg-lesson-scene">
    <div class="kg-history" aria-label="Action history">
      ${node.actionHistory.map((step) => `<span class="kg-history-step">${escapeHtml(step)}</span>`).join('<span class="kg-history-sep" aria-hidden="true">›</span>')}
    </div>
    ${spot.board.length ? `<div class="kg-lesson-board">${renderMiniBoard(spot.board)}</div>` : ''}
  </div>`;
}

export function renderPatternLesson(options = {}) {
  const personal = options.personal ?? buildPersonalGraph([], []);
  const node = getGraphNode(options.nodeId) ?? getGraphNode(personal.recommendedNodeId) ?? GRAPH_NODES[0];
  const spot = buildSpotFromGraphNode(node.id, options.stackDepth);
  const chapterNodes = GRAPH_NODES.filter((item) => item.chapter === node.chapter);

  return `<section class="kg-learn" aria-label="Study spot">
    <div class="kg-learn-bar">
      <div class="kg-chapters" role="tablist" aria-label="Street">
        ${CURRICULUM_CHAPTERS.map((chapter) => {
          const active = chapter.id === node.chapter;
          return `<button type="button" role="tab" class="kg-chapter-tab${active ? ' is-active' : ''}" data-learn-chapter="${chapter.id}" aria-selected="${active}">
            ${escapeHtml(chapter.title)}
          </button>`;
        }).join('')}
      </div>
      <label class="kg-spot-select" aria-label="Select spot">
        <select data-learn-spot>
          ${chapterNodes.map((item) => option(item.id, item.title, node.id)).join('')}
        </select>
      </label>
    </div>

    <article class="kg-lesson-card">
      <div class="kg-lesson-head-row">
        <div class="kg-lesson-heading">
          <h2>${escapeHtml(node.title)}</h2>
          ${renderSpotContext(node, spot)}
        </div>
        <button type="button" class="kg-launch-btn kg-launch-primary" data-graph-launch="${escapeHtml(node.id)}">Practice spot</button>
      </div>
      ${renderSpotLine(node, spot)}
      <p class="kg-pattern-cue">${escapeHtml(node.cue)}</p>
      ${strategyStudy(spot, options.solver)}
    </article>
  </section>`;
}

function renderKgNode(node, selectedId, path, stat, personalMode) {
  const isSelected = node.id === selectedId;
  const isConnected = path.ancestors.has(node.id) || path.descendants.has(node.id);
  const status = stat?.status ?? 'unseen';
  const isVeiled = personalMode && status === 'unseen' && !isSelected;
  const isDimmed = (Boolean(selectedId) && !isSelected && !isConnected) || isVeiled;
  const potBadge = node.street === 'preflop' && node.potType === '3bp'
    ? '3-Bet Spot'
    : node.street === 'preflop' && node.potType === '4bp'
      ? '4-Bet Spot'
      : (POT_TYPE_LABELS[node.potType] ?? node.potType);
  const playersBadge = node.playersInPot === 3 ? '3-Way' : 'HU';
  const classes = [
    'kg-node',
    `status-${status}`,
    isSelected ? 'is-selected' : '',
    isConnected ? 'is-connected' : '',
    isDimmed ? 'is-dimmed' : '',
    isVeiled ? 'is-veiled' : '',
    node.playersInPot === 3 ? 'is-multiway' : '',
  ].filter(Boolean).join(' ');

  return `<button type="button" class="${classes}"
    data-graph-select="${escapeHtml(node.id)}"
    data-pot-type="${escapeHtml(node.potType)}"
    aria-pressed="${isSelected}"
    title="${escapeHtml(node.title)}">
    <span class="kg-node-top">
      <span class="kg-node-badges">
        <span class="kg-badge kg-badge-players${node.playersInPot === 3 ? ' is-3way' : ''}">${playersBadge}</span>
        <span class="kg-badge kg-badge-pot" data-pot="${escapeHtml(node.potType)}">${escapeHtml(potBadge)}</span>
      </span>
      ${stat?.seen ? `<span class="kg-node-delta status-${escapeHtml(status)}">${escapeHtml(stat.deltaLabel)}</span>` : ''}
    </span>
    <span class="kg-node-title">${escapeHtml(node.title)}</span>
    <span class="kg-node-foot">
      <span class="kg-node-matchup">${escapeHtml(node.matchup)}</span>
      ${renderMiniBoard(node.spot.board)}
    </span>
  </button>`;
}

function renderInspector(node, path, stat, { stackDepth, solver }) {
  if (!node) return '';
  const spot = buildSpotFromGraphNode(node.id, stackDepth);

  return `<section class="kg-inspector" aria-label="Selected spot">
    <div class="kg-inspector-main">
      <div class="kg-inspector-head">
        <div>
          <h2>${escapeHtml(node.title)}</h2>
          ${renderSpotContext(node, spot)}
        </div>
        <button type="button" class="kg-launch-btn" data-graph-launch="${escapeHtml(node.id)}">Practice spot</button>
      </div>
      ${renderSpotLine(node, spot)}
      <p class="kg-inspector-cue">${escapeHtml(node.cue)}</p>
      ${strategyStudy(spot, solver)}
    </div>

    <div class="kg-inspector-side">
      ${renderPlayComparison(node, stat)}
      <div class="kg-links">
        ${[[path.parents, 'Earlier spots', '←'], [path.children, 'Later spots', '→']].map(([links, title, arrow]) => links.length ? `<div class="kg-link-row">
          <span class="kg-link-label">${title}</span>
          <div class="kg-link-chips">
            ${links.map(({ node: related, label }) => `<button type="button" class="kg-jump" data-graph-select="${escapeHtml(related.id)}" title="${escapeHtml(label)}">
              <span aria-hidden="true">${arrow}</span> ${escapeHtml(related.title)}
            </button>`).join('')}
          </div>
        </div>` : '').join('')}
      </div>
    </div>
  </section>`;
}

export function renderGraph(state, _spots, options = {}) {
  const filters = options.filters ?? { players: 'all', potType: 'all', position: 'all' };
  const personal = options.personal ?? buildPersonalGraph([], []);
  const showAll = Boolean(options.showAll);
  const personalMode = !showAll && personal.unlockedCount > 0;
  const filtered = filterGraph(filters);
  const hasActiveFilter = filters.players !== 'all' || filters.potType !== 'all' || filters.position !== 'all';

  let selectedNode = options.selectedId ? getGraphNode(options.selectedId) : null;
  if (!selectedNode || !filtered.visibleIds.has(selectedNode.id)) {
    selectedNode = getGraphNode(personal.recommendedNodeId);
    if (!selectedNode || !filtered.visibleIds.has(selectedNode.id)) {
      selectedNode = filtered.nodes[0] ?? null;
    }
  }

  const selectedId = selectedNode?.id ?? '';
  const path = connectedPath(selectedId, filtered.edges);
  const fullPath = connectedPath(selectedId, GRAPH_EDGES);

  const countText = hasActiveFilter ? `${filtered.nodes.length}/${GRAPH_NODES.length}` : '';

  return `<section class="explorer-graph" aria-label="My play decision graph">
    ${personal.topLeaks.length ? `<div class="kg-delta-strip" aria-label="Leaks">
      <span class="kg-delta-strip-label">Leaks</span>
      ${personal.topLeaks.map((leak) => `<button type="button" class="kg-delta-chip${leak.id === selectedId ? ' is-selected' : ''}" data-graph-select="${escapeHtml(leak.id)}">
        <span>${escapeHtml(leak.node.title)}</span>
        <strong>${escapeHtml(leak.deltaLabel)}</strong>
      </button>`).join('')}
    </div>` : ''}

    <div class="kg-filters-bar">
      <div class="kg-filters" aria-label="Filter decision graph">
        ${renderFilterGroup('Players', 'players', GRAPH_FILTERS.players, filters.players)}
        ${renderFilterGroup('Pot type', 'potType', GRAPH_FILTERS.potType, filters.potType)}
        ${renderFilterGroup('Position', 'position', GRAPH_FILTERS.position, filters.position)}
      </div>
      <div class="kg-intro-meta">
        ${countText ? `<span class="explorer-graph-count">${escapeHtml(countText)}</span>` : ''}
        ${personal.unlockedCount ? `<button type="button" class="kg-reset-btn" data-graph-toggle-all>${showAll ? 'My spots' : 'All spots'}</button>` : ''}
        ${hasActiveFilter ? '<button type="button" class="kg-reset-btn" data-graph-reset>Reset</button>' : ''}
      </div>
    </div>

    ${filtered.nodes.length === 0 ? `<div class="kg-empty">
      <p>No matching spots.</p>
      <button type="button" class="kg-launch-btn" data-graph-reset>Reset filters</button>
    </div>` : `
      <div class="kg-canvas-wrap" data-kg-canvas data-selected="${escapeHtml(selectedId)}">
        <svg class="kg-edges" aria-hidden="true"></svg>
        <div class="kg-lanes">
          ${GRAPH_STREETS.map((street) => {
            const laneNodes = filtered.nodes.filter((n) => n.street === street.id);
            return `<section class="kg-lane" data-street="${escapeHtml(street.id)}" aria-label="${escapeHtml(street.label)}">
              <header class="kg-lane-head">
                <h2>${escapeHtml(street.label)}</h2>
                <span>${laneNodes.length}</span>
              </header>
              <div class="kg-lane-nodes">
                ${laneNodes.length
                  ? laneNodes.map((node) => renderKgNode(node, selectedId, path, personal.nodeStats[node.id], personalMode)).join('')
                  : '<p class="kg-lane-empty">—</p>'}
              </div>
            </section>`;
          }).join('')}
        </div>
      </div>

      ${renderInspector(selectedNode, fullPath, personal.nodeStats[selectedId], options)}
    `}
  </section>`;
}

/**
 * Draws pixel-aligned SVG cubic Bezier connectors between visible nodes in the Decision Graph.
 * Call after renderGraph() mounts into the DOM and on window resize.
 */
export function drawGraphEdges(rootEl = document) {
  const wrap = rootEl?.querySelector?.('[data-kg-canvas]');
  if (!wrap) return;
  const svg = wrap.querySelector('.kg-edges');
  if (!svg) return;

  const width = wrap.scrollWidth;
  const height = wrap.scrollHeight;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));

  // Hide cross-lane curves on single-column mobile layout
  if (wrap.clientWidth < 700) {
    svg.innerHTML = '';
    return;
  }

  const wrapRect = wrap.getBoundingClientRect();
  const nodeEls = new Map();
  wrap.querySelectorAll('[data-graph-select]').forEach((el) => {
    nodeEls.set(el.dataset.graphSelect, el);
  });

  const selectedId = wrap.dataset.selected || '';
  const visibleEdges = GRAPH_EDGES.filter((e) => nodeEls.has(e.from) && nodeEls.has(e.to));
  const { activeEdges } = connectedPath(selectedId, visibleEdges);

  const inactivePaths = [];
  const activePaths = [];

  for (const edge of visibleEdges) {
    const fromEl = nodeEls.get(edge.from);
    const toEl = nodeEls.get(edge.to);
    if (!fromEl || !toEl) continue;

    const r1 = fromEl.getBoundingClientRect();
    const r2 = toEl.getBoundingClientRect();
    const key = `${edge.from}->${edge.to}`;
    const isActive = activeEdges.has(key);

    let d = '';
    let endX = 0;
    let endY = 0;

    if (r2.left > r1.right + 6) {
      // Left-to-right cross-street Bezier curve
      const x1 = r1.right - wrapRect.left;
      const y1 = r1.top - wrapRect.top + r1.height / 2;
      const x2 = r2.left - wrapRect.left;
      const y2 = r2.top - wrapRect.top + r2.height / 2;
      const bend = Math.max(20, (x2 - x1) * 0.52);
      d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + bend).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - bend).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      endX = x2;
      endY = y2;
    } else if (Math.abs(r2.left - r1.left) < 16) {
      // Same-street escalation curve (Preflop RFI -> 3-Bet -> 4-Bet) hugged cleanly on left gutter
      const x1 = r1.left - wrapRect.left;
      const y1 = r1.top - wrapRect.top + r1.height * 0.65;
      const x2 = r2.left - wrapRect.left;
      const y2 = r2.top - wrapRect.top + r2.height * 0.35;
      const offset = Math.min(18, Math.max(10, Math.abs(y2 - y1) * 0.14));
      d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 - offset).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - offset).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      endX = x2;
      endY = y2;
    } else {
      continue;
    }

    if (isActive) {
      activePaths.push(`<path class="kg-edge is-active" d="${d}" />`);
      activePaths.push(`<circle class="kg-edge-dot" cx="${endX.toFixed(1)}" cy="${endY.toFixed(1)}" r="2.75" />`);
    } else {
      inactivePaths.push(`<path class="kg-edge" d="${d}" />`);
    }
  }

  svg.innerHTML = `${inactivePaths.join('')}${activePaths.join('')}`;
}
