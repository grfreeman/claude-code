// charts.js — Chart.js wrappers for the simulator

const PLAYER_COLORS = [
  '#60a5fa', '#f87171', '#4ade80', '#fbbf24',
  '#a78bfa', '#fb923c', '#34d399', '#f472b6',
  '#94a3b8', '#e879f9',
];

function rgba(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

// ── Shared chart defaults ──────────────────────────────────────────────────

const BASE_OPTS = {
  responsive: true,
  maintainAspectRatio: false,
  animation: { duration: 300 },
  plugins: {
    legend: { labels: { color: '#cbd5e1', font: { size: 11 } } },
    tooltip: { mode: 'index', intersect: false },
  },
  scales: {
    x: { ticks: { color: '#94a3b8' }, grid: { color: '#1e293b' } },
    y: { ticks: { color: '#94a3b8' }, grid: { color: '#1e293b' }, beginAtZero: true },
  },
};

function mergeOpts(extra) {
  return JSON.parse(JSON.stringify({ ...BASE_OPTS, ...extra }));
}

// ── Chart registry ─────────────────────────────────────────────────────────

const charts = {};

function destroyChart(id) {
  if (charts[id]) { charts[id].destroy(); delete charts[id]; }
}

function getCtx(canvasId) {
  return document.getElementById(canvasId)?.getContext('2d');
}

// ── 1. Spoon levels over time ──────────────────────────────────────────────

export function renderSpoonChart(canvasId, aggResult) {
  destroyChart(canvasId);
  const ctx = getCtx(canvasId);
  if (!ctx) return;

  const { spoons, numPlayers, numDays } = aggResult;
  const labels = [];
  for (let d = 1; d <= numDays; d++) {
    labels.push(`D${d} AM`);
    labels.push(`D${d} PM`);
  }

  const datasets = [];
  for (let p = 0; p < numPlayers; p++) {
    const color = PLAYER_COLORS[p % PLAYER_COLORS.length];
    const means = spoons[p].map(s => +s.mean.toFixed(2));
    const stds  = spoons[p].map(s => s.std);

    datasets.push({
      label: `P${p + 1} mean`,
      data: means,
      borderColor: color,
      backgroundColor: rgba(color, 0.15),
      tension: 0.3,
      fill: false,
      pointRadius: 3,
    });

    // Upper/lower error bands
    datasets.push({
      label: `P${p + 1} +1σ`,
      data: means.map((m, i) => +(m + stds[i]).toFixed(2)),
      borderColor: rgba(color, 0.2),
      borderDash: [3, 3],
      backgroundColor: 'transparent',
      pointRadius: 0,
      fill: false,
    });
    datasets.push({
      label: `P${p + 1} −1σ`,
      data: means.map((m, i) => +(Math.max(0, m - stds[i])).toFixed(2)),
      borderColor: rgba(color, 0.2),
      borderDash: [3, 3],
      backgroundColor: rgba(color, 0.08),
      pointRadius: 0,
      fill: '-1',
    });
  }

  const opts = mergeOpts({});
  opts.plugins.title = { display: true, text: 'Spoon Levels Over Time', color: '#e2e8f0' };
  opts.scales.y.max = 12;

  charts[canvasId] = new Chart(ctx, { type: 'line', data: { labels, datasets }, options: opts });
}

// ── 2. Down beats per day ──────────────────────────────────────────────────

export function renderDownBeatChart(canvasId, aggResult) {
  destroyChart(canvasId);
  const ctx = getCtx(canvasId);
  if (!ctx) return;

  const { downBeats, numDays } = aggResult;
  const labels = Array.from({ length: numDays }, (_, i) => `Day ${i + 1}`);

  charts[canvasId] = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'Avg Down Beats',
        data: downBeats.map(d => +d.mean.toFixed(2)),
        backgroundColor: rgba('#f87171', 0.7),
        borderColor: '#f87171',
        borderWidth: 1,
        error: downBeats.map(d => d.std),
      }],
    },
    options: {
      ...mergeOpts({}),
      plugins: {
        ...BASE_OPTS.plugins,
        title: { display: true, text: 'Avg Down Beats per Day', color: '#e2e8f0' },
      },
    },
  });
}

// ── 3. Encounter counts per day ────────────────────────────────────────────

export function renderEncounterChart(canvasId, aggResult) {
  destroyChart(canvasId);
  const ctx = getCtx(canvasId);
  if (!ctx) return;

  const { encounterCount, numDays } = aggResult;
  const labels = Array.from({ length: numDays }, (_, i) => `Day ${i + 1}`);
  const baseCount = aggResult.numPlayers - 1;

  charts[canvasId] = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Avg Encounters',
          data: encounterCount.map(d => +d.mean.toFixed(2)),
          backgroundColor: rgba('#60a5fa', 0.7),
          borderColor: '#60a5fa',
          borderWidth: 1,
        },
        {
          label: 'Baseline',
          data: Array(numDays).fill(baseCount),
          type: 'line',
          borderColor: '#94a3b8',
          borderDash: [4, 4],
          pointRadius: 0,
          fill: false,
        },
      ],
    },
    options: {
      ...mergeOpts({}),
      plugins: {
        ...BASE_OPTS.plugins,
        title: { display: true, text: 'Encounters per Day (cascades)', color: '#e2e8f0' },
      },
    },
  });
}

// ── 4. Archetype reversals per day ─────────────────────────────────────────

export function renderReversalChart(canvasId, aggResult) {
  destroyChart(canvasId);
  const ctx = getCtx(canvasId);
  if (!ctx) return;

  const { archReversals, numDays } = aggResult;
  const labels = Array.from({ length: numDays }, (_, i) => `Day ${i + 1}`);

  charts[canvasId] = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'Avg Total Reversed Archetypes',
        data: archReversals.map(d => +d.mean.toFixed(2)),
        borderColor: '#fb923c',
        backgroundColor: rgba('#fb923c', 0.2),
        fill: true,
        tension: 0.3,
      }],
    },
    options: {
      ...mergeOpts({}),
      plugins: {
        ...BASE_OPTS.plugins,
        title: { display: true, text: 'Reversed Archetypes at End of Day', color: '#e2e8f0' },
      },
    },
  });
}

// ── 5. Crisis frequency per player ─────────────────────────────────────────

export function renderCrisisChart(canvasId, aggResult, playerConfigs) {
  destroyChart(canvasId);
  const ctx = getCtx(canvasId);
  if (!ctx) return;

  const { crises, numPlayers } = aggResult;
  const labels = Array.from({ length: numPlayers }, (_, i) =>
    playerConfigs[i]?.name || `P${i + 1}`
  );

  charts[canvasId] = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'Avg Crisis Events (hit 0 spoons)',
        data: crises.map(c => +c.mean.toFixed(2)),
        backgroundColor: PLAYER_COLORS.slice(0, numPlayers).map(c => rgba(c, 0.7)),
        borderColor: PLAYER_COLORS.slice(0, numPlayers),
        borderWidth: 1,
      }],
    },
    options: {
      ...mergeOpts({}),
      plugins: {
        ...BASE_OPTS.plugins,
        title: { display: true, text: 'Crisis Frequency per Player', color: '#e2e8f0' },
      },
    },
  });
}

// ── 6. Encounter cascade distribution ─────────────────────────────────────

export function renderCascadeChart(canvasId, aggResult) {
  destroyChart(canvasId);
  const ctx = getCtx(canvasId);
  if (!ctx) return;

  const { cascades } = aggResult;
  const labels = ['1', '2', '3', '4', '5'];
  const total = Object.values(cascades).reduce((a, b) => a + b, 0) || 1;

  charts[canvasId] = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: '% of Days at Each Encounter Count',
        data: labels.map(l => +((cascades[+l] / total) * 100).toFixed(1)),
        backgroundColor: labels.map((_, i) => rgba(
          ['#4ade80', '#60a5fa', '#fbbf24', '#fb923c', '#f87171'][i], 0.75
        )),
        borderWidth: 1,
      }],
    },
    options: {
      ...mergeOpts({}),
      plugins: {
        ...BASE_OPTS.plugins,
        title: { display: true, text: 'Encounter Count Distribution (all days)', color: '#e2e8f0' },
      },
      scales: {
        ...BASE_OPTS.scales,
        y: { ...BASE_OPTS.scales.y, max: 100, title: { display: true, text: '%', color: '#94a3b8' } },
      },
    },
  });
}

// ── Render all at once ─────────────────────────────────────────────────────

export function renderAllCharts(aggResult, playerConfigs) {
  renderSpoonChart('chart-spoons', aggResult);
  renderDownBeatChart('chart-downbeats', aggResult);
  renderEncounterChart('chart-encounters', aggResult);
  renderReversalChart('chart-reversals', aggResult);
  renderCrisisChart('chart-crisis', aggResult, playerConfigs);
  renderCascadeChart('chart-cascades', aggResult);
}
