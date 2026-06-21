// ui.js — UI controller for the See You Down the Road economy simulator
import { STRATEGY_LIST, INDULGE_LIST, buildStrategyMap, STRATEGIES } from './strategies.js';
import { simulateGame } from './engine.js';
import { renderAllCharts } from './charts.js';

// ── Default config ─────────────────────────────────────────────────────────

const DEFAULT_RULES = {
  spoonMaxBase: 10,
  numDays: 5,
  ante: 1,
  postEncounterLoss: 1,
  encounterBase: 'numPlayers - 1',
  maxEncountersPerDay: 5,
  downbeatAddsEncounter: true,
  memoryProbability: 0.5,
  pushLimitSpoonCost: 2,
};

function defaultPlayerConfig(i) {
  return {
    name: `Player ${i + 1}`,
    strategyName: 'copycat',
    indulgeStrategyName: 'lastResort',
  };
}

let state = {
  numPlayers: 4,
  playerConfigs: [0, 1, 2, 3].map(defaultPlayerConfig),
  rules: { ...DEFAULT_RULES },
  numSims: 1000,
  aggResult: null,
  singleGameLog: null,
  singleGamePlayers: null,
  singleStepIndex: 0,
  worker: null,
};

// ── Tab navigation ─────────────────────────────────────────────────────────

function initTabs() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`panel-${target}`)?.classList.add('active');
    });
  });
}

// ── Config panel ───────────────────────────────────────────────────────────

function buildStrategyOptions(selected) {
  return STRATEGY_LIST.map(s =>
    `<option value="${s.id}" ${s.id === selected ? 'selected' : ''}>${s.name}</option>`
  ).join('');
}

function buildIndulgeOptions(selected) {
  return INDULGE_LIST.map(s =>
    `<option value="${s.id}" ${s.id === selected ? 'selected' : ''}>${s.name}</option>`
  ).join('');
}

function renderPlayerRows() {
  const container = document.getElementById('player-rows');
  const COLORS = ['#60a5fa','#f87171','#4ade80','#fbbf24','#a78bfa','#fb923c','#34d399','#f472b6','#94a3b8','#e879f9'];
  container.innerHTML = state.playerConfigs.slice(0, state.numPlayers).map((pc, i) => `
    <div class="player-row" style="border-left: 3px solid ${COLORS[i]}">
      <input class="player-name" data-i="${i}" value="${pc.name}" placeholder="Name" aria-label="Player ${i+1} name">
      <select class="player-strat" data-i="${i}" aria-label="Strategy">
        ${buildStrategyOptions(pc.strategyName)}
      </select>
      <select class="player-indulge" data-i="${i}" aria-label="Indulge strategy">
        ${buildIndulgeOptions(pc.indulgeStrategyName)}
      </select>
      <div class="strat-hint">${STRATEGIES[pc.strategyName]?.description ?? ''}</div>
    </div>
  `).join('');

  container.querySelectorAll('.player-name').forEach(el => {
    el.addEventListener('input', e => {
      state.playerConfigs[+e.target.dataset.i].name = e.target.value;
    });
  });
  container.querySelectorAll('.player-strat').forEach(el => {
    el.addEventListener('change', e => {
      const i = +e.target.dataset.i;
      state.playerConfigs[i].strategyName = e.target.value;
      const hint = el.closest('.player-row').querySelector('.strat-hint');
      hint.textContent = STRATEGIES[e.target.value]?.description ?? '';
    });
  });
  container.querySelectorAll('.player-indulge').forEach(el => {
    el.addEventListener('change', e => {
      state.playerConfigs[+e.target.dataset.i].indulgeStrategyName = e.target.value;
    });
  });
}

function initConfig() {
  // Player count slider
  const countSlider = document.getElementById('num-players');
  const countLabel  = document.getElementById('num-players-label');
  countSlider.value = state.numPlayers;
  countLabel.textContent = state.numPlayers;

  countSlider.addEventListener('input', () => {
    state.numPlayers = +countSlider.value;
    countLabel.textContent = state.numPlayers;
    while (state.playerConfigs.length < state.numPlayers)
      state.playerConfigs.push(defaultPlayerConfig(state.playerConfigs.length));
    renderPlayerRows();
  });

  // Rule knobs
  const ruleInputs = [
    'spoonMaxBase', 'numDays', 'ante', 'postEncounterLoss',
    'maxEncountersPerDay', 'memoryProbability',
  ];
  ruleInputs.forEach(key => {
    const el = document.getElementById(`rule-${key}`);
    if (!el) return;
    el.value = state.rules[key];
    el.addEventListener('change', () => {
      state.rules[key] = el.type === 'checkbox' ? el.checked : +el.value;
    });
  });

  // Downbeat adds encounter toggle
  const dbToggle = document.getElementById('rule-downbeatAddsEncounter');
  if (dbToggle) {
    dbToggle.checked = state.rules.downbeatAddsEncounter;
    dbToggle.addEventListener('change', () => {
      state.rules.downbeatAddsEncounter = dbToggle.checked;
    });
  }

  // Encounter base toggle: "numPlayers - 1" vs custom
  const encBaseEl = document.getElementById('rule-encounterBase');
  if (encBaseEl) {
    encBaseEl.value = state.rules.encounterBase;
    encBaseEl.addEventListener('change', () => {
      state.rules.encounterBase = +encBaseEl.value || 'numPlayers - 1';
    });
  }

  // Sim count
  const simCountEl = document.getElementById('num-sims');
  if (simCountEl) {
    simCountEl.value = state.numSims;
    simCountEl.addEventListener('change', () => { state.numSims = +simCountEl.value; });
  }

  renderPlayerRows();
}

// ── Run batch simulation ────────────────────────────────────────────────────

function getConfig() {
  return {
    numPlayers: state.numPlayers,
    playerConfigs: state.playerConfigs.slice(0, state.numPlayers),
    rules: { ...state.rules },
  };
}

function runBatchSim() {
  const config = getConfig();
  const btn = document.getElementById('btn-run-batch');
  const progress = document.getElementById('batch-progress');
  const progressBar = document.getElementById('batch-progress-bar');
  const progressLabel = document.getElementById('batch-progress-label');

  btn.disabled = true;
  btn.textContent = 'Running…';
  progress.style.display = 'block';

  if (state.worker) { state.worker.terminate(); }
  state.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });

  state.worker.onmessage = (e) => {
    if (e.data.type === 'progress') {
      const pct = Math.round(e.data.progress * 100);
      progressBar.style.width = `${pct}%`;
      progressLabel.textContent = `${pct}%`;
    } else if (e.data.type === 'done') {
      state.aggResult = e.data.result;
      btn.disabled = false;
      btn.textContent = 'Run Simulations';
      progress.style.display = 'none';

      // Switch to stats tab
      document.querySelector('[data-tab="stats"]')?.click();
      renderAllCharts(state.aggResult, state.playerConfigs);
      updateSummaryStats(state.aggResult);
    }
  };

  state.worker.onerror = (err) => {
    console.error('Worker error:', err);
    btn.disabled = false;
    btn.textContent = 'Run Simulations';
    progress.style.display = 'none';
    alert('Simulation error — check console.');
  };

  state.worker.postMessage({ config, numSims: state.numSims });
}

function updateSummaryStats(result) {
  const el = document.getElementById('summary-stats');
  if (!el) return;
  const { downBeats, encounterCount, crises, numSims } = result;
  const avgDownBeats = downBeats.reduce((t, d) => t + d.mean, 0).toFixed(2);
  const avgEncounters = encounterCount.reduce((t, d) => t + d.mean, 0).toFixed(2);
  const avgCrises = crises.reduce((t, c) => t + c.mean, 0).toFixed(2);
  el.innerHTML = `
    <span>n = ${numSims.toLocaleString()}</span>
    <span>Avg total down beats: <strong>${avgDownBeats}</strong></span>
    <span>Avg total encounters: <strong>${avgEncounters}</strong></span>
    <span>Avg total crises: <strong>${avgCrises}</strong></span>
  `;
}

// ── Single game walkthrough ────────────────────────────────────────────────

function runSingleGame() {
  const config = getConfig();
  const strategies = buildStrategyMap(config.playerConfigs);
  const { log, players } = simulateGame(config, strategies);
  state.singleGameLog = log;
  state.singleGamePlayers = players;
  state.singleStepIndex = 0;

  document.querySelector('[data-tab="single"]')?.click();
  renderSingleGameLog();
}

function renderSingleGameLog() {
  const container = document.getElementById('single-game-log');
  if (!container) return;

  container.innerHTML = state.singleGameLog.map((evt, i) =>
    renderEvent(evt, i, state.singleGamePlayers, state.playerConfigs)
  ).join('');

  // Step buttons
  const stepForward = document.getElementById('btn-step-forward');
  const stepBack    = document.getElementById('btn-step-back');
  const stepAll     = document.getElementById('btn-reveal-all');
  const stepCount   = document.getElementById('step-count');
  const total = state.singleGameLog.length;

  function updateVisibility() {
    const events = container.querySelectorAll('.log-event');
    events.forEach((el, i) => {
      el.classList.toggle('hidden', i > state.singleStepIndex);
      el.classList.toggle('current', i === state.singleStepIndex);
    });
    stepCount.textContent = `${Math.min(state.singleStepIndex + 1, total)} / ${total}`;
    stepBack.disabled = state.singleStepIndex <= 0;
    stepForward.disabled = state.singleStepIndex >= total - 1;
  }

  stepForward.onclick = () => {
    if (state.singleStepIndex < total - 1) { state.singleStepIndex++; updateVisibility(); }
  };
  stepBack.onclick = () => {
    if (state.singleStepIndex > 0) { state.singleStepIndex--; updateVisibility(); }
  };
  stepAll.onclick = () => {
    state.singleStepIndex = total - 1;
    updateVisibility();
  };

  updateVisibility();
}

function pName(id, playerConfigs) {
  return playerConfigs[id]?.name || `P${id + 1}`;
}

function dicePips(dice) {
  return dice.map(d => `<span class="die die-${d}">${d}</span>`).join(' ');
}

function renderEvent(evt, i, players, pc) {
  let inner = '';
  let cls = '';

  switch (evt.type) {
    case 'day_start':
      inner = `<h3 class="day-header">── Day ${evt.day} ──</h3>`;
      cls = 'evt-day-start';
      break;

    case 'day_end':
      inner = `<div class="evt-label">End of Day ${evt.day}</div>
        <div class="spoon-row">${evt.spoons.map((s, pi) =>
          `<span class="spoon-chip" style="color:${playerColor(pi)}">${pName(pi, pc)}: ${s}🥄</span>`
        ).join('')}</div>`;
      cls = 'evt-day-end';
      break;

    case 'recovery': {
      const penalty = evt.debtPenalty > 0 ? ` <span class="tag tag-warn">-${evt.debtPenalty} debt</span>` : '';
      const flip = evt.flippedUpright ? ' <span class="tag tag-warn">forced upright</span>' : '';
      inner = `<div class="evt-label">${pName(evt.playerId, pc)} — Morning Recovery${flip}${penalty}</div>
        <div>Dice: ${dicePips(evt.dice)} → kept: ${dicePips(evt.kept || evt.dice)}
        → +${evt.recovered ?? evt.result} spoons → total: <strong>${evt.total ?? evt.result}</strong>🥄</div>`;
      cls = 'evt-recovery';
      break;
    }

    case 'spoon_change':
      if (Math.abs(evt.delta) === 0) return `<div class="log-event ${cls} hidden" data-i="${i}"></div>`;
      inner = `<span class="spoon-delta ${evt.delta > 0 ? 'gain' : 'loss'}">${pName(evt.playerId, pc)} ${evt.delta > 0 ? '+' : ''}${evt.delta}🥄 (${evt.label}) → ${evt.total}🥄</span>`;
      cls = 'evt-spoon evt-minor';
      break;

    case 'encounter_roll': {
      const dr = evt.driverPool;
      const hl = evt.helperPool;
      inner = `<div class="evt-label">Encounter (D${evt.dayIndex + 1}, #${evt.encounterIndex + 1})</div>
        <div class="roles">Nav: ${pName(evt.navId, pc)} &nbsp;|&nbsp; Driver: ${pName(evt.driverId, pc)} &nbsp;|&nbsp; Helper: ${pName(evt.helperId, pc)}</div>
        <div class="roll-row">
          <span>${pName(evt.driverId, pc)}: ${dicePips(dr.dice)} kept ${dicePips(dr.kept)} = <strong>${dr.kept.reduce((a,b)=>a+b,0)}</strong>${dr.penalty ? ' <span class="tag tag-bad">penalty</span>' : ''}</span>
          <span>${pName(evt.helperId, pc)}: ${dicePips(hl.dice)} kept ${dicePips(hl.kept)} = <strong>${hl.kept.reduce((a,b)=>a+b,0)}</strong>${hl.penalty ? ' <span class="tag tag-bad">penalty</span>' : ''}</span>
          <span>Difficulty: ${dicePips(evt.diffDice)} kept ${dicePips(evt.diffKept)} = <strong>${evt.difficulty}</strong></span>
        </div>`;
      cls = 'evt-encounter';
      break;
    }

    case 'encounter_result':
      inner = `<div class="result-banner ${evt.upbeat ? 'upbeat' : 'downbeat'}">
        ${evt.upbeat ? '✓ UP BEAT' : '✗ DOWN BEAT'} — ${pName(evt.driverId, pc)} + ${pName(evt.helperId, pc)}: ${evt.totalRoll} vs ${evt.difficulty}
      </div>`;
      cls = `evt-result`;
      break;

    case 'grief_roll': {
      const gp = evt.griefPool;
      inner = `<div class="evt-label">Grief Roll — ${pName(evt.playerId, pc)}</div>
        <div class="roll-row">
          <span>Pool: ${dicePips(gp.dice)} kept ${dicePips(gp.kept)} = <strong>${gp.kept.reduce((a,b)=>a+b,0)}</strong>${gp.penalty ? ' <span class="tag tag-bad">penalty</span>' : ''}</span>
          <span>Difficulty: ${dicePips(evt.diffDice)} = <strong>${evt.diffValue}</strong></span>
          <span class="${evt.upbeat ? 'upbeat-text' : 'downbeat-text'}">${evt.upbeat ? '✓ UP BEAT' : '✗ DOWN BEAT'}</span>
        </div>`;
      cls = 'evt-grief';
      break;
    }

    case 'crisis':
      inner = `<span class="tag tag-bad">⚠ Crisis!</span> ${pName(evt.playerId, pc)} reversed an archetype.`;
      cls = 'evt-crisis';
      break;

    case 'arch_reversed':
      inner = `<span class="tag tag-bad">↺</span> ${pName(evt.playerId, pc)}'s archetype reversed (${evt.reason}).`;
      cls = 'evt-arch evt-minor';
      break;

    case 'sabotage':
      inner = `<span class="tag tag-warn">⚡ Sabotage</span> ${pName(evt.playerId, pc)} sabotaged (flipped reversed arch upright).`;
      cls = 'evt-sabotage';
      break;

    case 'push_limit':
      inner = `<span class="tag tag-info">↑ Push</span> ${pName(evt.playerId, pc)} pushed their limit! Extra: ${dicePips(evt.extraDice)}`;
      cls = 'evt-push';
      break;

    case 'connection_restored':
      inner = `<span class="tag tag-good">♥ Connection</span> ${pName(evt.reacherId, pc)} restored a connection with ${pName(evt.responderId, pc)}.`;
      cls = 'evt-connection';
      break;

    case 'reach_out_failed':
      inner = `<span class="tag tag-bad">✗ Reach out</span> ${pName(evt.reacherId, pc)} reached out but ${pName(evt.responderId, pc)} didn't respond.`;
      cls = 'evt-connection';
      break;

    case 'memory_of_dead':
      inner = `<span class="tag tag-info">✦ Memory</span> Group shared a memory of the deceased. ${pName(evt.negativePlayerId, pc)} holds the difficult memory.`;
      cls = 'evt-memory';
      break;

    default:
      return `<div class="log-event evt-minor hidden" data-i="${i}"></div>`;
  }

  return `<div class="log-event ${cls} hidden" data-i="${i}">${inner}</div>`;
}

function playerColor(i) {
  const COLORS = ['#60a5fa','#f87171','#4ade80','#fbbf24','#a78bfa','#fb923c','#34d399','#f472b6','#94a3b8','#e879f9'];
  return COLORS[i % COLORS.length];
}

// ── Stats refresh when re-entering tab ────────────────────────────────────

function initStatsTab() {
  document.querySelector('[data-tab="stats"]')?.addEventListener('click', () => {
    if (state.aggResult) renderAllCharts(state.aggResult, state.playerConfigs);
  });
}

// ── Keyboard navigation for single game ───────────────────────────────────

document.addEventListener('keydown', (e) => {
  const singlePanel = document.getElementById('panel-single');
  if (!singlePanel?.classList.contains('active')) return;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
    document.getElementById('btn-step-forward')?.click();
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
    document.getElementById('btn-step-back')?.click();
  }
});

// ── Bootstrap ─────────────────────────────────────────────────────────────

export function init() {
  initTabs();
  initConfig();
  initStatsTab();

  document.getElementById('btn-run-batch')?.addEventListener('click', runBatchSim);
  document.getElementById('btn-run-single')?.addEventListener('click', runSingleGame);
  document.getElementById('btn-run-single-from-stats')?.addEventListener('click', runSingleGame);
}
