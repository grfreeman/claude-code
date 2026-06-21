// engine.js — Core simulation engine for "See You Down the Road"

export const S = { UPRIGHT: 'upright', REVERSED: 'reversed' };

export function roll(n) {
  const dice = [];
  for (let i = 0; i < n; i++) dice.push(Math.floor(Math.random() * 6) + 1);
  return dice;
}

function keepHigh(dice, k) {
  return [...dice].sort((a, b) => b - a).slice(0, k);
}

function keepLow(dice, k) {
  return [...dice].sort((a, b) => a - b).slice(0, k);
}

function sum(arr) { return arr.reduce((a, b) => a + b, 0); }

// ── Player initialisation ──────────────────────────────────────────────────

export function initPlayers(config) {
  const { numPlayers, playerConfigs, rules } = config;
  return playerConfigs.slice(0, numPlayers).map((pc, i) => ({
    id: i,
    name: pc.name || `P${i + 1}`,
    strategyName: pc.strategyName,
    indulgeStrategyName: pc.indulgeStrategyName,
    // 3 archetypes per player, all start upright
    archetypes: [
      { id: 0, status: S.UPRIGHT },
      { id: 1, status: S.UPRIGHT },
      { id: 2, status: S.UPRIGHT },
    ],
    spoons: 0,
    maxSpoons: rules.spoonMaxBase,
    // Start with 1 connection each (to the next player clockwise)
    connections: [{ targetId: (i + 1) % numPlayers, restored: false }],
    debtSpoons: 0,
    // Per-opponent memory for reactive strategies
    memory: {},
    // Track once-per-day exemplify usage
    exemplifiedToday: false,
    // Indulge tracking: how many times indulged today
    inulgeCountToday: 0,
  }));
}

// ── Morning: recover spoons ────────────────────────────────────────────────

export function recoverSpoons(players, day, rules, log) {
  // Count players with no upright archetypes (reduces everyone's max)
  const noUprightCount = players.filter(
    p => p.archetypes.every(a => a.status === S.REVERSED)
  ).length;

  for (const p of players) {
    const restoredConns = p.connections.filter(c => c.restored).length;
    p.maxSpoons = Math.max(1, rules.spoonMaxBase + restoredConns - noUprightCount);

    if (day === 1) {
      const dice = roll(3);
      p.spoons = Math.min(sum(dice), p.maxSpoons);
      log.push({ type: 'recovery', day, playerId: p.id, dice, kept: dice, result: p.spoons });
    } else {
      let uprightCount = p.archetypes.filter(a => a.status === S.UPRIGHT).length;
      let flippedUpright = false;

      // If all reversed, flip one upright before rolling
      if (uprightCount === 0) {
        const rev = p.archetypes.find(a => a.status === S.REVERSED);
        if (rev) { rev.status = S.UPRIGHT; uprightCount = 1; flippedUpright = true; }
      }

      let numDice = uprightCount;
      if (restoredConns > 0) numDice += 1;
      if (flippedUpright) numDice -= 1; // penalty for no-upright recovery

      // Apply debt from previous day's indulging
      const debtPenalty = p.debtSpoons;
      p.debtSpoons = 0;

      let kept, dice;
      if (numDice <= 0) {
        dice = roll(2);
        kept = keepLow(dice, 1);
      } else {
        dice = roll(numDice);
        kept = keepHigh(dice, 1);
      }

      const recovered = Math.max(0, sum(kept) - debtPenalty);
      p.spoons = Math.min(p.spoons + recovered, p.maxSpoons);
      p.exemplifiedToday = false;
      p.inulgeCountToday = 0;

      log.push({
        type: 'recovery', day, playerId: p.id,
        numDice, dice, kept, debtPenalty, recovered, total: p.spoons, flippedUpright,
      });
    }

    // Clear tilted state from previous day
    for (const arch of p.archetypes) {
      if (arch.tilted) arch.tilted = false;
    }
  }
}

// ── Spoon helpers ──────────────────────────────────────────────────────────

export function spendSpoons(player, amount, label, log) {
  // Amount beyond current spoons becomes debt (indulge)
  const actual = amount;
  const debt = Math.max(0, actual - Math.max(0, player.spoons));
  player.spoons -= actual;
  if (debt > 0) player.debtSpoons += debt;
  log.push({ type: 'spoon_change', playerId: player.id, delta: -actual, debt, label, total: player.spoons });
}

export function gainSpoons(player, amount, label, log) {
  player.spoons = Math.min(player.spoons + amount, player.maxSpoons);
  log.push({ type: 'spoon_change', playerId: player.id, delta: amount, label, total: player.spoons });
}

export function checkCrisis(player, log) {
  // If at/below 0, must reverse an archetype
  if (player.spoons <= 0) {
    const upright = player.archetypes.filter(a => a.status === S.UPRIGHT);
    if (upright.length > 0) {
      // Reverse the one most recently used (index 0 as default)
      upright[0].status = S.REVERSED;
      log.push({ type: 'crisis', playerId: player.id, archetypeId: upright[0].id });
      return true;
    }
  }
  return false;
}

// ── Assembling a dice pool ─────────────────────────────────────────────────

// keepK = how many to keep high; zeroSpoonN / zeroSpoonKeepK = fallback when spending 0
export function assemblePool(spendCount, keepK, zeroSpoonN, zeroSpoonKeepK) {
  if (spendCount <= 0) {
    const dice = roll(zeroSpoonN);
    const kept = keepLow(dice, zeroSpoonKeepK);
    return { dice, kept, spendCount: 0, penalty: true };
  }
  // +1d6 per spoon spent
  const numDice = spendCount + 1; // 1 base die + extras
  const dice = roll(numDice);
  const kept = keepHigh(dice, keepK);
  return { dice, kept, spendCount, penalty: false };
}

// ── Encounter ─────────────────────────────────────────────────────────────

export function runEncounter(players, encounterIndex, dayIndex, config, strategies, log) {
  const { rules, numPlayers } = config;
  const n = players.length;

  // Rotate roles: Navigator, Driver, Helper cycle through players
  const navId   = encounterIndex % n;
  const driverId = (encounterIndex + 1) % n;
  const helperId = (encounterIndex + 2) % n;

  const navigator = players[navId];
  const driver    = players[driverId];
  const helper    = players[helperId];
  const activeIds = [driverId, helperId];

  // Ante: both active players spend 1 spoon
  spendSpoons(driver, rules.ante, 'ante', log);
  spendSpoons(helper, rules.ante, 'ante', log);

  // Each active player picks an upright archetype (random among upright)
  const pickArchetype = (p) => {
    const uprights = p.archetypes.filter(a => a.status === S.UPRIGHT);
    return uprights.length > 0 ? uprights[Math.floor(Math.random() * uprights.length)] : null;
  };
  const driverArch = pickArchetype(driver);
  const helperArch = pickArchetype(helper);

  // Strategy decides how many spoons to spend on the blind roll
  const driverStrat = strategies[driver.strategyName];
  const helperStrat = strategies[helper.strategyName];

  const driverSpend = driverStrat.decideSpend(driver, helper, players, 'encounter', config);
  const helperSpend = helperStrat.decideSpend(helper, driver, players, 'encounter', config);

  // Assemble pools (keep highest 1 for encounters)
  const driverPool = assemblePool(driverSpend, 1, 2, 1);
  const helperPool = assemblePool(helperSpend, 1, 2, 1);

  // Actually spend the spoons now
  if (driverSpend > 0) spendSpoons(driver, driverSpend, 'blind roll', log);
  if (helperSpend > 0) spendSpoons(helper, helperSpend, 'blind roll', log);

  // Sabotage: inactive players may sabotage (adds +1d6 to difficulty, lets them flip reversed arch)
  let sabotageCount = 0;
  const saboteurs = [];
  for (const p of players) {
    if (activeIds.includes(p.id)) continue;
    const strat = strategies[p.strategyName];
    const reversed = p.archetypes.filter(a => a.status === S.REVERSED);
    if (reversed.length > 0 && strat.decideSabotage(p, players, config)) {
      reversed[0].status = S.UPRIGHT; // flip it upright
      sabotageCount++;
      saboteurs.push(p.id);
      log.push({ type: 'sabotage', playerId: p.id, archetypeId: reversed[0].id });
    }
  }

  // Difficulty roll: 2d6 (+1d6 per saboteur, keep highest 2)
  const diffN = 2 + sabotageCount;
  const diffDice = roll(diffN);
  const diffKept = keepHigh(diffDice, 2);
  const difficulty = sum(diffKept);

  log.push({
    type: 'encounter_roll', encounterIndex, dayIndex,
    navId, driverId, helperId,
    driverPool, helperPool,
    diffDice, diffKept, difficulty,
  });

  let driverResult = sum(driverPool.kept);
  let helperResult = sum(helperPool.kept);

  // Push limit: if currently a downbeat, active players may push
  let pushed = false;
  if (driverResult + helperResult < difficulty) {
    for (const [p, pool] of [[driver, driverPool], [helper, helperPool]]) {
      const strat = strategies[p.strategyName];
      if (!p.exemplifiedToday && strat.decidePushLimit(p, players, config)) {
        const arch = pickArchetype(p);
        if (arch) {
          p.exemplifiedToday = true;
          arch.tilted = true;
          const extraDice = roll(1);
          const extraKept = extraDice; // just add the 1d6 result
          if (p === driver) driverResult += extraKept[0];
          else helperResult += extraKept[0];
          pushed = true;
          log.push({ type: 'push_limit', playerId: p.id, archetypeId: arch.id, extraDice });
        }
      }
    }
  }

  const totalRoll = driverResult + helperResult;
  const upbeat = totalRoll >= difficulty;

  log.push({ type: 'encounter_result', upbeat, totalRoll, difficulty, driverId, helperId });

  // If push limit was used and downbeat: reverse tilted archetypes
  if (!upbeat) {
    for (const p of [driver, helper]) {
      const tilted = p.archetypes.filter(a => a.tilted);
      for (const arch of tilted) {
        arch.status = S.REVERSED;
        arch.tilted = false;
        log.push({ type: 'arch_reversed', playerId: p.id, archetypeId: arch.id, reason: 'push_limit_downbeat' });
      }
    }
  }

  // Update strategy memory
  const drCooped = driverSpend > 0;
  const hlCooped = helperSpend > 0;
  strategies[driver.strategyName].recordAction?.(driver, helper.id, hlCooped ? 'cooperate' : 'defect', upbeat);
  strategies[helper.strategyName].recordAction?.(helper, driver.id, drCooped ? 'cooperate' : 'defect', upbeat);

  // Post-encounter: all players lose ante (rules say "all players lose 1 spoon")
  for (const p of players) {
    spendSpoons(p, rules.postEncounterLoss, 'post-encounter', log);
    checkCrisis(p, log);
  }

  // For each player with no upright archetypes, all others lose 1 spoon
  const noUp = players.filter(p => p.archetypes.every(a => a.status === S.REVERSED)).length;
  if (noUp > 0) {
    for (const p of players) {
      if (p.archetypes.some(a => a.status === S.UPRIGHT)) {
        spendSpoons(p, noUp, 'no-upright-penalty', log);
        checkCrisis(p, log);
      }
    }
  }

  return { upbeat, driverId, helperId, navId, totalRoll, difficulty };
}

// ── Memory of the dead ────────────────────────────────────────────────────

export function memoryOfDead(players, rules, log) {
  // One player chosen randomly to have the "not positive" memory (loses 1 spoon)
  // All others gain 1 spoon
  const negativeIdx = Math.floor(Math.random() * players.length);
  for (let i = 0; i < players.length; i++) {
    if (i === negativeIdx) {
      spendSpoons(players[i], 1, 'memory-negative', log);
      checkCrisis(players[i], log);
    } else {
      gainSpoons(players[i], 1, 'memory-positive', log);
    }
  }
  log.push({ type: 'memory_of_dead', negativePlayerId: players[negativeIdx].id });
}

// ── Evening: grief rolls ───────────────────────────────────────────────────

export function runEvening(players, day, config, strategies, log) {
  const { rules } = config;
  const n = players.length;
  const pairs = [];

  // Pair players: adjacent pairs, odd one out is solo
  for (let i = 0; i < n - 1; i += 2) {
    pairs.push([players[i], players[i + 1]]);
  }
  const soloPlayer = n % 2 === 1 ? players[n - 1] : null;

  // Process pairs
  for (const [p1, p2] of pairs) {
    runReachOut(p1, p2, strategies, config, log);
  }

  // Run grief for each player
  const allGriefPlayers = soloPlayer
    ? [...pairs.flat(), soloPlayer]
    : pairs.flat();

  for (const p of allGriefPlayers) {
    runGriefRoll(p, players, day, rules, strategies, log);
  }
}

function runReachOut(p1, p2, strategies, config, log) {
  const strat1 = strategies[p1.strategyName];
  const strat2 = strategies[p2.strategyName];

  // Only one player per pair may reach out
  const p1WantsOut = strat1.decideReachOut(p1, p2, config);
  const p2WantsOut = strat2.decideReachOut(p2, p1, config);

  // p1 goes first if both want to reach out
  const reacher = p1WantsOut && p1.spoons > 0 ? p1
    : p2WantsOut && p2.spoons > 0 ? p2
    : null;

  if (!reacher) return;
  const responder = reacher === p1 ? p2 : p1;

  spendSpoons(reacher, 1, 'reach-out', log);

  const responderStrat = strategies[responder.strategyName];
  const respondsPositively = responder.spoons > 0 &&
    responderStrat.decideReply(responder, reacher, config);

  if (respondsPositively) {
    spendSpoons(responder, 1, 'reach-out-reply', log);
    // Reacher restores a connection with responder
    const existingConn = reacher.connections.find(c => c.targetId === responder.id);
    if (existingConn) existingConn.restored = true;
    else reacher.connections.push({ targetId: responder.id, restored: true });
    log.push({ type: 'connection_restored', reacherId: reacher.id, responderId: responder.id });
  } else {
    // Reacher takes -1d6 penalty on grief roll (tracked via flag)
    reacher._griefPenalty = (reacher._griefPenalty || 0) + 1;
    log.push({ type: 'reach_out_failed', reacherId: reacher.id, responderId: responder.id });
  }
}

function runGriefRoll(player, allPlayers, day, rules, strategies, log) {
  const strat = strategies[player.strategyName];
  const spend = strat.decideSpend(player, null, allPlayers, 'grief', { rules });

  // Grief: keep TWO highest (or two lowest if 0 spent)
  let griefPool;
  const penalty = player._griefPenalty || 0;
  const effectiveSpend = Math.max(0, spend - penalty);
  player._griefPenalty = 0;

  if (effectiveSpend <= 0) {
    const dice = roll(3);
    const kept = keepLow(dice, 2);
    griefPool = { dice, kept, penalty: true };
  } else {
    const numDice = effectiveSpend + 1;
    const dice = roll(numDice);
    const kept = keepHigh(dice, 2);
    griefPool = { dice, kept, penalty: false };
  }

  if (effectiveSpend > 0) spendSpoons(player, effectiveSpend, 'grief roll', log);

  // Difficulty: 2d6
  const diffDice = roll(2);
  const diffValue = sum(diffDice);
  const griefRoll = sum(griefPool.kept);
  const upbeat = griefRoll >= diffValue;

  log.push({
    type: 'grief_roll', playerId: player.id, day,
    griefPool, diffDice, diffValue, griefRoll, upbeat,
  });

  checkCrisis(player, log);
}

// ── Full game ──────────────────────────────────────────────────────────────

export function simulateGame(config, strategies) {
  const log = [];
  const players = initPlayers(config);
  const { rules } = config;

  const stats = {
    spoonsByTimepoint: players.map(() => []),   // [player][timepoint]
    downBeatsByDay: [],
    encounterCountByDay: [],
    archReversalsByDay: [],
    connectionsFormedByDay: [],
    connectionsSpentByDay: [],
    crisisByPlayer: players.map(() => 0),
    cascadesByDay: [],
  };

  const NUM_DAYS = rules.numDays || 5;

  for (let day = 1; day <= NUM_DAYS; day++) {
    log.push({ type: 'day_start', day });

    recoverSpoons(players, day, rules, log);

    // Snapshot spoons after morning
    players.forEach((p, i) => stats.spoonsByTimepoint[i].push({ day, phase: 'morning', spoons: p.spoons }));

    // Encounters
    const baseEncounters = rules.encounterBase === 'numPlayers - 1'
      ? Math.max(1, players.length - 1)
      : rules.encounterBase;
    let numEncounters = Math.min(baseEncounters, rules.maxEncountersPerDay);
    let encountersDone = 0;
    let downbeats = 0;
    const dayConnsBefore = players.flatMap(p => p.connections.filter(c => c.restored)).length;

    // Memory of dead: happens at most once per day, with configurable probability
    let memoryUsedToday = false;

    while (encountersDone < numEncounters) {
      const prevCrises = players.map(p =>
        p.archetypes.filter(a => a.status === S.REVERSED).length
      );

      const enc = runEncounter(players, encountersDone, day - 1, config, strategies, log);
      encountersDone++;

      if (!enc.upbeat) {
        downbeats++;
        // Down beat adds one more encounter (up to max)
        if (rules.downbeatAddsEncounter && encountersDone < rules.maxEncountersPerDay) {
          numEncounters = Math.min(numEncounters + 1, rules.maxEncountersPerDay);
        }
      }

      // Track new crises
      players.forEach((p, i) => {
        const newReversed = p.archetypes.filter(a => a.status === S.REVERSED).length;
        if (newReversed > prevCrises[i]) {
          stats.crisisByPlayer[i] += (newReversed - prevCrises[i]);
        }
      });

      // Possibly share memory (once per day, after any encounter)
      if (!memoryUsedToday && Math.random() < rules.memoryProbability) {
        memoryUsedToday = true;
        memoryOfDead(players, rules, log);
      }
    }

    stats.downBeatsByDay.push(downbeats);
    stats.encounterCountByDay.push(encountersDone);
    stats.archReversalsByDay.push(
      players.reduce((t, p) => t + p.archetypes.filter(a => a.status === S.REVERSED).length, 0)
    );
    stats.cascadesByDay.push(encountersDone);

    // Evening
    runEvening(players, day, config, strategies, log);

    // Connection delta
    const dayConnsAfter = players.flatMap(p => p.connections.filter(c => c.restored)).length;
    stats.connectionsFormedByDay.push(Math.max(0, dayConnsAfter - dayConnsBefore));

    // Snapshot spoons after evening
    players.forEach((p, i) => stats.spoonsByTimepoint[i].push({ day, phase: 'evening', spoons: p.spoons }));

    log.push({ type: 'day_end', day, spoons: players.map(p => p.spoons) });
  }

  return { log, players, stats };
}

// ── Aggregate many simulations ─────────────────────────────────────────────

// Welford online mean/variance
function wUpdate(agg, x) {
  agg.n++;
  const delta = x - agg.mean;
  agg.mean += delta / agg.n;
  agg.M2 += delta * (x - agg.mean);
}

function wFinish(agg) {
  return {
    mean: agg.mean,
    std: agg.n > 1 ? Math.sqrt(agg.M2 / (agg.n - 1)) : 0,
    n: agg.n,
  };
}

function newAgg() { return { n: 0, mean: 0, M2: 0 }; }

export function runBatch(config, strategies, numSims, onProgress) {
  const NUM_DAYS = config.rules.numDays || 5;
  const np = config.numPlayers;

  // Timepoints: morning + evening per day
  const numTimepoints = NUM_DAYS * 2;

  const agg = {
    spoons: Array.from({ length: np }, () => Array.from({ length: numTimepoints }, newAgg)),
    downBeats: Array.from({ length: NUM_DAYS }, newAgg),
    encounterCount: Array.from({ length: NUM_DAYS }, newAgg),
    archReversals: Array.from({ length: NUM_DAYS }, newAgg),
    connsFormed: Array.from({ length: NUM_DAYS }, newAgg),
    crises: Array.from({ length: np }, newAgg),
    cascades: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  };

  const REPORT_EVERY = Math.max(1, Math.floor(numSims / 100));

  for (let sim = 0; sim < numSims; sim++) {
    const { stats } = simulateGame(config, strategies);

    for (let p = 0; p < np; p++) {
      for (let t = 0; t < numTimepoints; t++) {
        wUpdate(agg.spoons[p][t], stats.spoonsByTimepoint[p][t]?.spoons ?? 0);
      }
    }

    for (let d = 0; d < NUM_DAYS; d++) {
      wUpdate(agg.downBeats[d], stats.downBeatsByDay[d] ?? 0);
      wUpdate(agg.encounterCount[d], stats.encounterCountByDay[d] ?? 0);
      wUpdate(agg.archReversals[d], stats.archReversalsByDay[d] ?? 0);
      wUpdate(agg.connsFormed[d], stats.connectionsFormedByDay[d] ?? 0);
    }

    for (let p = 0; p < np; p++) {
      wUpdate(agg.crises[p], stats.crisisByPlayer[p]);
    }

    for (const c of stats.cascadesByDay) {
      agg.cascades[Math.min(5, Math.max(1, c))]++;
    }

    if (onProgress && (sim + 1) % REPORT_EVERY === 0) {
      onProgress((sim + 1) / numSims);
    }
  }

  // Finalise
  return {
    spoons: agg.spoons.map(player => player.map(wFinish)),
    downBeats: agg.downBeats.map(wFinish),
    encounterCount: agg.encounterCount.map(wFinish),
    archReversals: agg.archReversals.map(wFinish),
    connsFormed: agg.connsFormed.map(wFinish),
    crises: agg.crises.map(wFinish),
    cascades: agg.cascades,
    numSims,
    numPlayers: np,
    numDays: NUM_DAYS,
  };
}
