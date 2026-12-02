// SOLSTICE GP — race direction.
// Owns the race clock, lap counting with an anti-shortcut checkpoint, the
// start-light sequence with launch evaluation, live positions and the final
// classification. Rendering and physics report in; this file decides what
// counts.

export const RACE_PHASES = ['grid', 'lights', 'racing', 'finished'];

export function formatRaceTime(ms) {
  if (ms == null || !Number.isFinite(ms)) return '--:--.--';
  const total = Math.max(0, ms);
  const minutes = Math.floor(total / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const centis = Math.floor((total % 1000) / 10);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export function formatGap(ms) {
  if (ms == null || !Number.isFinite(ms)) return '';
  const sign = ms < 0 ? '-' : '+';
  return `${sign}${(Math.abs(ms) / 1000).toFixed(2)}s`;
}

export class RaceDirector {
  constructor(spline, totalLaps) {
    this.spline = spline;
    this.totalLaps = totalLaps;
    this.phase = 'grid';
    this.entries = new Map(); // state -> entry record
    this.raceTimeMs = 0;
    this.lightsLit = 0;
    this.lightsTimer = 0;
    this.holdMs = 0;
    this.goTimeMs = 0;
    this.launch = null; // {perfect, reactionMs}
  }

  register(state, name, isPlayer) {
    this.entries.set(state, {
      state,
      name,
      isPlayer,
      lap: 1,
      lapStartMs: 0,
      lastLapMs: null,
      bestLapMs: null,
      totalMs: null,
      finished: false,
      passedHalf: false,
      prevDist: state.trackDist,
      raceDist: 0, // unwrapped distance for position ranking
      lapDeltaMs: null,
      // The grid sits behind the finish line, so the first line crossing
      // starts lap 1's clock rather than completing a lap. lineOffset is
      // the forward distance from this car's grid slot to the line, and
      // nextBoundary walks forward one lap at a time from there.
      lineOffset: ((this.spline.length - state.trackDist) % this.spline.length + this.spline.length) % this.spline.length,
      crossedStart: false,
      nextBoundary: 0,
    });
    const entry = this.entries.get(state);
    entry.nextBoundary = entry.lineOffset;
  }

  entryOf(state) {
    return this.entries.get(state);
  }

  // Grid slots behind the finish line: two columns, player last on the
  // grid so every race starts with overtaking to do.
  gridSlot(index) {
    const back = 14 + Math.floor(index / 2) * 9;
    const lateral = index % 2 === 0 ? -2.6 : 2.6;
    const frame = this.spline.frameAtDistance(-back);
    return {
      x: frame.x + (-frame.tz) * lateral,
      z: frame.z + frame.tx * lateral,
      y: frame.y,
      heading: Math.atan2(frame.tx, frame.tz),
      dist: ((frame.dist % this.spline.length) + this.spline.length) % this.spline.length,
    };
  }

  beginLights(nowMs) {
    this.phase = 'lights';
    this.lightsLit = 0;
    this.lightsTimer = 0;
    this.holdMs = 650 + Math.random() * 900;
    this.raceTimeMs = 0;
    this.startClockMs = nowMs;
  }

  // Advance the light sequence. Returns an event string when something
  // changed ('lamp', 'go') so the caller can beep and flash the HUD.
  updateLights(dtMs, playerThrottle) {
    if (this.phase !== 'lights') return null;
    this.lightsTimer += dtMs;
    if (this.lightsLit < 5 && this.lightsTimer > (this.lightsLit + 1) * 520) {
      this.lightsLit += 1;
      if (this.lightsLit === 5) this.lightsTimer = 0;
      return 'lamp';
    }
    if (this.lightsLit === 5 && this.lightsTimer > this.holdMs) {
      this.phase = 'racing';
      this.goTimeMs = performance.now();
      this.launch = evaluateLaunchStart(playerThrottle, this.holdMs);
      return 'go';
    }
    return null;
  }

  update(dtMs, nowMs) {
    if (this.phase !== 'racing' && this.phase !== 'finished') return [];
    this.raceTimeMs += dtMs;
    const events = [];
    const half = this.spline.length / 2;
    for (const entry of this.entries.values()) {
      const state = entry.state;
      const delta = this.spline.progressDelta(state.trackDist, entry.prevDist);
      entry.prevDist = state.trackDist;
      if (!entry.finished) entry.raceDist += delta;
      if (Math.abs(this.spline.progressDelta(state.trackDist, half)) < 60) entry.passedHalf = true;
      // Lap counts only after the half-way checkpoint: no shortcut laps.
      if (!entry.finished && entry.raceDist >= entry.nextBoundary) {
        if (!entry.crossedStart) {
          // First crossing of the line from the grid: lap 1 timing starts.
          entry.crossedStart = true;
          entry.lapStartMs = this.raceTimeMs;
          entry.nextBoundary += this.spline.length;
        } else if (entry.passedHalf) {
          entry.passedHalf = false;
          entry.nextBoundary += this.spline.length;
          const lapMs = this.raceTimeMs - entry.lapStartMs;
          entry.lastLapMs = lapMs;
          entry.lapDeltaMs = entry.bestLapMs != null ? lapMs - entry.bestLapMs : null;
          if (entry.bestLapMs == null || lapMs < entry.bestLapMs) entry.bestLapMs = lapMs;
          entry.lapStartMs = this.raceTimeMs;
          entry.lap += 1;
          events.push({ type: 'lap', entry, lapMs });
          if (entry.lap > this.totalLaps) {
            entry.finished = true;
            entry.totalMs = this.raceTimeMs;
            events.push({ type: 'finish', entry });
            if (entry.isPlayer) this.phase = 'finished';
          }
        }
      }
    }
    return events;
  }

  standings() {
    return [...this.entries.values()].sort((a, b) => {
      if (a.finished && b.finished) return a.totalMs - b.totalMs;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.raceDist - a.raceDist;
    });
  }

  playerPosition(playerState) {
    return this.standings().indexOf(this.entries.get(playerState)) + 1;
  }

  gapToLeaderMs(playerState) {
    const standings = this.standings();
    const leader = standings[0];
    const player = this.entries.get(playerState);
    if (!leader || leader === player) return null;
    const distGap = leader.raceDist - player.raceDist;
    const speed = Math.max(8, Math.abs(playerState.speed));
    return (distGap / speed) * 1000;
  }

  results() {
    return this.standings().map((entry, i) => ({
      position: i + 1,
      name: entry.name,
      isPlayer: entry.isPlayer,
      totalMs: entry.totalMs,
      bestLapMs: entry.bestLapMs,
      finished: entry.finished,
    }));
  }
}

// A perfect start: throttle held inside the green zone (55-85%) through the
// hold, released cleanly at lights-out. Jump the start and the boost is
// replaced by a bogged-down launch.
export function evaluateLaunchStart(throttleAtGo, holdMs) {
  if (throttleAtGo >= 0.55 && throttleAtGo <= 0.88) {
    return { perfect: true, bogged: false, message: 'PERFECT START!' };
  }
  if (throttleAtGo > 0.95) {
    return { perfect: false, bogged: true, message: 'BOGGED DOWN' };
  }
  void holdMs;
  return { perfect: false, bogged: false, message: '' };
}
