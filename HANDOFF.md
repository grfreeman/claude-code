# Handoff — See You Down the Road Economy Simulator
_Session: 2026-07-02_

## What this is
A browser-based Monte Carlo simulation tool for the tabletop RPG "See You Down the Road" (working title). It models the in-game Spoon economy so the designer can test how different rule parameters and player-strategy combinations affect resource levels over a 5-day game arc.

## Live URL
`https://grfreeman.github.io/claude-code/`
(GitHub Pages, serving from `main` branch — may need ~60s after first enable)

## Branches
| Branch | Purpose |
|--------|---------|
| `main` | GitHub Pages source — always-deployable |
| `claude/sydr-economy-simulator-qxcjbf` | Active development branch |

To deploy: push to `main`. Pages auto-deploys in ~60s.

## Architecture
```
index.html          App shell, 3-tab layout, CDN Chart.js
src/
  engine.js         Full game simulation — recovery, encounters, grief, connections
  strategies.js     8 cooperation strategies + 5 indulge strategies
  worker.js         Web Worker for non-blocking batch simulation
  charts.js         Chart.js wrappers for 6 stat charts
  ui.js             UI controller — config, single-game walkthrough, batch runner
  styles.css        Dark-theme, iPad-first responsive layout
```
Requires an HTTP server (ES modules + Web Worker can't run from `file://`).
Dev: `python3 -m http.server 8080` in repo root.
Windows/PowerShell: run `.\start.ps1` from the repo root — it finds Python on
PATH, starts the same server, and opens the page in your default browser.

## What's implemented
- **Simulation engine**: spoon recovery (day 1 vs subsequent days), encounter loop with cascade (down beat → extra encounter, capped at 5), archetype reversal/crisis, grief rolls, reach-out/connection mechanic, memory of the dead
- **8 cooperation strategies**: Naive Optimist, Cheater, Copycat (Tit-for-Tat), Grudger, Copykitten, Detective, Simpleton (Pavlov), Random — adapted from Nicky Case's Evolution of Trust for multi-player context
- **5 indulge strategies**: Never, Last Resort, Two-Crisis Rule, Relative Scarcity, Aggressive — *defined but not yet wired into roll resolution (see Known Gaps)*
- **Batch simulation**: Web Worker, Welford online mean/variance, up to 1M sims
- **6 charts**: Spoon levels over time (with ±1σ bands), down beats/day, encounter counts/day (with cascade baseline), reversed archetypes/day, crisis frequency per player, encounter cascade distribution
- **Single-game walkthrough**: per-roll step-through with keyboard nav (←/→), dice visualized as pips, color-coded by outcome
- **Configurable rules**: spoon max, ante, post-encounter loss, memory probability, base encounters/day, max encounters/day, trip length, down beat → cascade toggle

## Known gaps (next session priorities)

### 1. Indulge/Act Out not wired in (most impactful gap)
`INDULGE_STRATEGIES` in `strategies.js` are fully defined but `runEncounter` and `runGriefRoll` in `engine.js` never call them. Currently all players cap spending at their available spoons. To fix:
- In `engine.js`, after `decideSpend()` returns, check if spend > player.spoons
- Look up the player's `indulgeStrategyName` in `INDULGE_STRATEGIES`
- Call `shouldIndulge(player, allPlayers)` — if true, allow overdraft (goes to `player.debtSpoons`); if false, cap at `Math.max(0, player.spoons)`
- `INDULGE_STRATEGIES` needs `allPlayers` passed to it (already in signature for `leastSpoons`)
- Need to pass `INDULGE_STRATEGIES` map into engine functions (avoid circular import — pass as parameter from `ui.js`/`worker.js`)

### 2. Act Out (steal from another player) not implemented
Rule: during blind rolls or grief, a player may steal 1 spoon from another player (roommate only in evening). This is a distinct mechanism from indulging. No current hook for it.

### 3. Helper selection is mechanical, not strategic
`runEncounter` always assigns helper as `(encounterIndex + 2) % numPlayers`. In real play, the Driver picks their helper. Could add a `pickHelper(player, candidates, gameState)` method to strategies.

### 4. Push limit only handles the free "exemplify" die
The exemplify die (+1d6, once per day, risks reversing archetype on down beat) IS implemented. The additional "push" option (spend 2 spoons per extra die) is NOT. Low priority.

### 5. No custom strategies via UI
Adding strategies requires editing `strategies.js`. A "custom strategy builder" UI would be useful eventually but is low priority.

### 6. Standalone HTML not built
A single-file version (everything bundled inline, Worker replaced with chunked setTimeout) would allow offline use and sharing as an email attachment. Not yet built.

## Key design decisions (already made, FYI)
- **Starting connections**: 1 per player, to the next player clockwise
- **"Cooperate" = spend 2 spoons; "Defect" = spend 0** — the `COOP_SPEND = 2` constant in `strategies.js`
- **Strategy memory** stored on `player.memory[partnerId]`, not on strategy objects — so strategies can be shared singletons across all sims without state bleed
- **Grief roll**: keep 2 highest (vs encounters: keep 1 highest); 0-spoon fallback: 3d6 keep 2 lowest
- **Debt**: tracked as `player.debtSpoons`; cleared on morning recovery by reducing recovered amount
- **Tilted archetype**: transient within a single encounter; cleared at start of next day in `recoverSpoons`

## Open design questions (for the game designer)
- Is the 5-encounter cascade cap the right number? What alternatives are worth testing?
- When should simulated players use "act out" (steal from roommate)?
- Should the connection economy track specific player pairs (directional) or just a pool?
- Archetype reversal on crisis: currently always reverses `archetypes[0]` (first upright). Should it be random? Player's choice? Lowest-numbered?

## Rules source
`d4c30943-Funeral_Roadtrip_Game___Rules_for_MarApr_2026_Playtest.md` — uploaded at session start. Key rules summary is embedded in engine comments.
