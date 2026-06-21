// strategies.js — Cooperation strategy implementations
// Adapted from Nicky Case's "Evolution of Trust" for a multi-player RPG context.
//
// "Cooperate" = spend spoons to help succeed
// "Defect"    = spend 0 spoons (roll 2d6 take lower, hurting the group)
//
// Each strategy object must export:
//   decideSpend(player, partner, allPlayers, context, config) → number of spoons
//   decideSabotage(player, allPlayers, config) → boolean
//   decideReachOut(player, partner, config) → boolean
//   decideReply(player, reacher, config) → boolean
//   decidePushLimit(player, allPlayers, config) → boolean
//   recordAction?(player, partnerId, theirAction: 'cooperate'|'defect', outcome: boolean) → void

const COOP_SPEND = 2; // default "cooperate" spoon spend

function ensureMemory(player, partnerId) {
  if (!player.memory[partnerId]) player.memory[partnerId] = {};
  return player.memory[partnerId];
}

// ── Naive Optimist (Always Cooperate) ─────────────────────────────────────
const naiveOptimist = {
  id: 'naive',
  name: 'Naive Optimist',
  color: '#4ade80',
  description: 'Always cooperates. Spends spoons freely, always reaches out, always replies.',

  decideSpend(player, partner, all, ctx, config) {
    const target = ctx === 'grief' ? COOP_SPEND : COOP_SPEND;
    return Math.min(target, Math.max(0, player.spoons));
  },
  decideSabotage() { return false; },
  decideReachOut(player) { return player.spoons > 0; },
  decideReply(player) { return player.spoons > 0; },
  decidePushLimit() { return true; },
};

// ── Cheater (Always Defect) ────────────────────────────────────────────────
const cheater = {
  id: 'cheater',
  name: 'Cheater',
  color: '#f87171',
  description: 'Always defects. Spends 0 spoons, never cooperates, sabotages when possible.',

  decideSpend() { return 0; },
  decideSabotage(player) {
    return player.archetypes.some(a => a.status === 'reversed');
  },
  decideReachOut() { return false; },
  decideReply() { return false; },
  decidePushLimit() { return false; },
};

// ── Copycat (Tit-for-Tat) ─────────────────────────────────────────────────
const copycat = {
  id: 'copycat',
  name: 'Copycat',
  color: '#60a5fa',
  description: 'Cooperates first, then mirrors what the partner did last round.',

  decideSpend(player, partner, all, ctx, config) {
    const mem = ensureMemory(player, partner?.id ?? -1);
    const cooperate = mem.lastPartnerAction !== 'defect';
    return cooperate ? Math.min(COOP_SPEND, Math.max(0, player.spoons)) : 0;
  },
  decideSabotage() { return false; },
  decideReachOut(player, partner) {
    const mem = ensureMemory(player, partner?.id ?? -1);
    return mem.lastPartnerAction !== 'defect' && player.spoons > 0;
  },
  decideReply(player, reacher) {
    const mem = ensureMemory(player, reacher?.id ?? -1);
    return mem.lastPartnerAction !== 'defect' && player.spoons > 0;
  },
  decidePushLimit(player) { return true; },
  recordAction(player, partnerId, theirAction) {
    ensureMemory(player, partnerId).lastPartnerAction = theirAction;
  },
};

// ── Grudger ────────────────────────────────────────────────────────────────
const grudger = {
  id: 'grudger',
  name: 'Grudger',
  color: '#fb923c',
  description: 'Cooperates until a partner defects once, then always defects against them.',

  decideSpend(player, partner, all, ctx, config) {
    const mem = ensureMemory(player, partner?.id ?? -1);
    return mem.grudge ? 0 : Math.min(COOP_SPEND, Math.max(0, player.spoons));
  },
  decideSabotage(player) {
    // Grudge against anyone? Sabotage if has grudge against active players
    return player.archetypes.some(a => a.status === 'reversed');
  },
  decideReachOut(player, partner) {
    const mem = ensureMemory(player, partner?.id ?? -1);
    return !mem.grudge && player.spoons > 0;
  },
  decideReply(player, reacher) {
    const mem = ensureMemory(player, reacher?.id ?? -1);
    return !mem.grudge && player.spoons > 0;
  },
  decidePushLimit() { return true; },
  recordAction(player, partnerId, theirAction) {
    const mem = ensureMemory(player, partnerId);
    if (theirAction === 'defect') mem.grudge = true;
  },
};

// ── Copykitten ────────────────────────────────────────────────────────────
const copykitten = {
  id: 'copykitten',
  name: 'Copykitten',
  color: '#a78bfa',
  description: 'Like Copycat but only retaliates after two consecutive defections.',

  decideSpend(player, partner, all, ctx, config) {
    const mem = ensureMemory(player, partner?.id ?? -1);
    return (mem.consecutiveDefections ?? 0) >= 2
      ? 0
      : Math.min(COOP_SPEND, Math.max(0, player.spoons));
  },
  decideSabotage() { return false; },
  decideReachOut(player, partner) {
    const mem = ensureMemory(player, partner?.id ?? -1);
    return (mem.consecutiveDefections ?? 0) < 2 && player.spoons > 0;
  },
  decideReply(player, reacher) {
    const mem = ensureMemory(player, reacher?.id ?? -1);
    return (mem.consecutiveDefections ?? 0) < 2 && player.spoons > 0;
  },
  decidePushLimit() { return true; },
  recordAction(player, partnerId, theirAction) {
    const mem = ensureMemory(player, partnerId);
    if (theirAction === 'defect') {
      mem.consecutiveDefections = (mem.consecutiveDefections ?? 0) + 1;
    } else {
      mem.consecutiveDefections = 0;
    }
  },
};

// ── Detective ─────────────────────────────────────────────────────────────
// First 4 interactions: cooperate, defect, cooperate, cooperate.
// After that: if partner ever defected → play Copycat; else play Cheater.
const detective = {
  id: 'detective',
  name: 'Detective',
  color: '#fbbf24',
  description: 'Tests partners (C-D-C-C sequence), then exploits non-retaliators or mirrors retaliators.',

  _probingSequence: ['cooperate', 'defect', 'cooperate', 'cooperate'],

  decideSpend(player, partner, all, ctx, config) {
    const mem = ensureMemory(player, partner?.id ?? -1);
    const round = mem.round ?? 0;
    let cooperate;
    if (round < 4) {
      cooperate = this._probingSequence[round] === 'cooperate';
    } else {
      // Exploit if partner never defected; mirror if they did
      cooperate = mem.partnerEverDefected
        ? (mem.lastPartnerAction !== 'defect')  // copycat
        : false;                                  // cheat
    }
    return cooperate ? Math.min(COOP_SPEND, Math.max(0, player.spoons)) : 0;
  },
  decideSabotage(player) {
    return player.archetypes.some(a => a.status === 'reversed');
  },
  decideReachOut(player, partner) {
    const mem = ensureMemory(player, partner?.id ?? -1);
    const round = mem.round ?? 0;
    if (round < 4) return this._probingSequence[round] === 'cooperate' && player.spoons > 0;
    return !mem.partnerEverDefected ? false : (mem.lastPartnerAction !== 'defect') && player.spoons > 0;
  },
  decideReply(player, reacher) {
    return player.spoons > 0; // always accept reach-outs (gather info)
  },
  decidePushLimit() { return true; },
  recordAction(player, partnerId, theirAction, outcome) {
    const mem = ensureMemory(player, partnerId);
    mem.round = (mem.round ?? 0) + 1;
    mem.lastPartnerAction = theirAction;
    if (theirAction === 'defect') mem.partnerEverDefected = true;
  },
};

// ── Simpleton (Pavlov) ────────────────────────────────────────────────────
// Start cooperating. If outcome was good (upbeat), repeat. If bad (downbeat), switch.
const simpleton = {
  id: 'simpleton',
  name: 'Simpleton',
  color: '#34d399',
  description: 'Repeats what worked last time, switches after a bad outcome.',

  decideSpend(player, partner, all, ctx, config) {
    const mem = ensureMemory(player, partner?.id ?? -1);
    const cooperate = mem.lastAction === undefined
      ? true
      : mem.lastOutcomeGood ? mem.lastAction === 'cooperate' : mem.lastAction !== 'cooperate';
    return cooperate ? Math.min(COOP_SPEND, Math.max(0, player.spoons)) : 0;
  },
  decideSabotage() { return false; },
  decideReachOut(player, partner) {
    const mem = ensureMemory(player, partner?.id ?? -1);
    const cooperate = mem.lastAction === undefined
      ? true
      : mem.lastOutcomeGood ? mem.lastAction === 'cooperate' : mem.lastAction !== 'cooperate';
    return cooperate && player.spoons > 0;
  },
  decideReply(player) { return player.spoons > 0; },
  decidePushLimit() { return true; },
  recordAction(player, partnerId, theirAction, outcome) {
    const mem = ensureMemory(player, partnerId);
    // "outcome" here is a boolean (upbeat). Track own last action.
    mem.lastAction = player.memory[partnerId]?._pendingAction ?? 'cooperate';
    mem.lastOutcomeGood = outcome;
    // Store current action for next round
    mem._pendingAction = mem.lastAction;
  },
};

// Fix simpleton: we need to capture own action before recording
const simpltonFixed = {
  ...simpleton,
  decideSpend(player, partner, all, ctx, config) {
    const mem = ensureMemory(player, partner?.id ?? -1);
    const cooperate = mem.lastAction === undefined
      ? true
      : mem.lastOutcomeGood
        ? mem.lastAction === 'cooperate'
        : mem.lastAction !== 'cooperate';
    // Store what we're about to do
    mem._pendingAction = cooperate ? 'cooperate' : 'defect';
    return cooperate ? Math.min(COOP_SPEND, Math.max(0, player.spoons)) : 0;
  },
  recordAction(player, partnerId, theirAction, outcome) {
    const mem = ensureMemory(player, partnerId);
    mem.lastAction = mem._pendingAction ?? 'cooperate';
    mem.lastOutcomeGood = outcome;
  },
};

// ── Random ────────────────────────────────────────────────────────────────
const random = {
  id: 'random',
  name: 'Random',
  color: '#94a3b8',
  description: '50/50 cooperate or defect every time. Unpredictable.',

  decideSpend(player, partner, all, ctx, config) {
    return Math.random() < 0.5 ? Math.min(COOP_SPEND, Math.max(0, player.spoons)) : 0;
  },
  decideSabotage(player) { return Math.random() < 0.3; },
  decideReachOut(player) { return Math.random() < 0.5 && player.spoons > 0; },
  decideReply(player) { return Math.random() < 0.5 && player.spoons > 0; },
  decidePushLimit() { return Math.random() < 0.5; },
};

// ── Indulge strategies ─────────────────────────────────────────────────────
// These determine when a player "steals from tomorrow" (goes into debt)

export const INDULGE_STRATEGIES = {
  never: {
    id: 'never',
    name: 'Never',
    description: 'Never borrows spoons from tomorrow.',
    shouldIndulge: () => false,
  },
  lastResort: {
    id: 'lastResort',
    name: 'Last Resort',
    description: 'Only borrows when spoons reach 0 and they still need to spend.',
    shouldIndulge: (player) => player.spoons <= 0,
  },
  afterTwoCrises: {
    id: 'afterTwoCrises',
    name: 'Two-Crisis Rule',
    description: 'Borrows after two consecutive rounds at 0 spoons.',
    shouldIndulge: (player) => (player._crisisStreak ?? 0) >= 2,
  },
  leastSpoons: {
    id: 'leastSpoons',
    name: 'Relative Scarcity',
    description: 'Borrows when they have fewer spoons than the group average.',
    shouldIndulge: (player, allPlayers) => {
      const avg = allPlayers.reduce((t, p) => t + p.spoons, 0) / allPlayers.length;
      return player.spoons < avg;
    },
  },
  aggressive: {
    id: 'aggressive',
    name: 'Aggressive',
    description: 'Borrows freely — treats tomorrow\'s spoons as always available.',
    shouldIndulge: () => true,
  },
};

// ── Registry ───────────────────────────────────────────────────────────────

export const STRATEGIES = {
  naive: naiveOptimist,
  cheater,
  copycat,
  grudger,
  copykitten,
  detective,
  simpleton: simpltonFixed,
  random,
};

export const STRATEGY_LIST = Object.values(STRATEGIES);
export const INDULGE_LIST = Object.values(INDULGE_STRATEGIES);

// Build a strategy instance map (cloned per game so state doesn't bleed between sims)
export function buildStrategyMap(playerConfigs) {
  const map = {};
  for (const pc of playerConfigs) {
    if (!map[pc.strategyName]) {
      map[pc.strategyName] = STRATEGIES[pc.strategyName] ?? STRATEGIES.naive;
    }
  }
  return map;
}
