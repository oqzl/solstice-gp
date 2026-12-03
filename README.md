# SOLSTICE GP

[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/oqzl/solstice-gp/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/oqzl/solstice-gp/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

A solstice-day arcade racer built from scratch for the make.fun "Make the best racing game" bounty. Four machines, three circuits, five rival drivers, and a showcase autopilot that drives the racing line properly — out-in-out, hairpin drifts, boost on the exits — with every input lit live on the on-screen controls.

## Play it

**[Play SOLSTICE GP in your browser](https://oqzl.github.io/solstice-gp/game/)** — no install, no build step.

Or serve the repository statically and open `game/index.html`:

```
python3 -m http.server
# then open http://localhost:8000/game/
```

## How to play

- **SINGLE RACE** — 3 laps against 5 rivals. **TIME TRIAL** — 3 laps against your own ghost.
- **▶ DEMO RACE / ▶ DEMO TIME TRIAL** — the autopilot drives your car with real inputs through the real physics; the buttons it presses light up as it drives. Touch anything to take the wheel back.
- Keyboard: arrows or WASD to drive, Space to drift, Shift to boost, R to reset to the track, P or Esc to pause.
- Touch: on-screen steering and pedals appear on touch devices; brake + steer together drifts.
- Drifting charges the boost meter. Slipstreaming a car ahead charges it faster.

## The game

- **Machines** — Aurelia GT-4 (balanced GT), Vortex F-09 (open-wheel), Kestrel B-86 (80s wedge hatch), Obsidian LM-X (low prototype), each with its own physics spec.
- **Circuits** — Azure Cliff Circuit (cliffs and a lighthouse hairpin), Crimson Pass (alpine tunnel at dusk), Neon Docks Speedway (night port chicane).
- **Driving model** — world-space velocity physics with load-sensitive grip, surface zones (asphalt, curb, gravel, grass), guardrail slide-along, drift/boost economy and slipstream.
- **Presentation** — three.js rendering in the visual language of Japan's Digital Agency Design System (DADS), synthesized Web Audio engine and effects, minimap, and a garage with live 3D car previews.

Static files only: everything under `game/` is plain ES modules plus a vendored three.js build. `main.ts` at the root assembles the make.fun dossier.
