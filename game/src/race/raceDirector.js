// SOLSTICE GP — race direction.
// Owns the start-light sequence, launch evaluation, lap counting with a
// half-way checkpoint (so a car cannot farm laps by rocking over the
// line), live standings and the final results table.

export function formatRaceTime(ms) {
  if (ms == null || !Number.isFinite(ms)) return '--:--.--';
  const total = Math.max(0, ms);
  const minutes = Math.floor(total / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const hundredths = Math.floor((total % 1000) / 10);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export function formatGap(seconds) {
  if (seconds == null || !Number.isFinite(seconds)) return '';
  const sign = seconds > 0 ? '+' : '';
  return `${sign}${seconds.toFixed(2)}s`;
}

// A launch is "perfect" when the driver held the revs inside the green
// band (55–78% of the rev range) for most of the light sequence and
// released the throttle brake cleanly on green.
export function evaluateLaunchStart(revSamples) {
  if (!revSamples.length) return false;
  const inBand = revSamples.filter((r) => r > 0.55 && r < 0.78).length;
  return inBand / revSamples.length >= 0.6;
}

const LIGHT_INTERVAL = 0.62;

export class RaceDirector {
  constructor({ mode, totalLaps, spline }) {
    this.mode = mode; // 'race' | 'timetrial'
    this.totalLaps = totalLaps;
    this.spline = spline;
    this.phase = 'lights'; // lights -> racing -> finished
    this.lightsLit = 0;
    this.lightTimer = 0;
    this.holdTime = 0.35 + Math.random() * 0.7;
    this.greenAt = null;
    this.clockMs = 0;
    this.entries = new Map();
    this.finishOrder = [];
    this.playerRevSamples = [];
    this.perfectStart = false;
    this.finalLapAnnounced = false;
  }

  register(id, isPlayer) {
    // The grid parks behind the finish line, so the first crossing of
    // the line starts lap 1's clock instead of completing a lap.
    this.entries.set(id, {
      id,
      isPlayer,
      crossedStart: false,
      passedHalf: false,
      lap: 0,
      lapStartMs: null,
      lastLapMs: null,
      bestLapMs: null,
      lapTimes: [],
      totalMs: null,
      finished: false,
      dist: 0,
      raceDist: 0,
    });
  }

  entry(id) {
    return this.entries.get(id);
  }

  // Feed one car's spline progress each frame; handles lap boundaries.
  updateCar(id, splineDistance, nowMs) {
    const e = this.entries.get(id);
    if (!e || e.finished) return null;
    const L = this.spline.length;
    const wrapped = this.spline.wrapDistance(splineDistance);
    e.dist = wrapped;
    // Before the first line crossing the car is still behind the line,
    // so its race distance is negative; afterwards lap 1 counts from 0.
    e.raceDist = e.crossedStart ? (e.lap - 1) * L + wrapped : wrapped - L;
    if (wrapped > L * 0.45 && wrapped < L * 0.6) e.passedHalf = true;
    let event = null;
    if (!e.crossedStart) {
      // Still approaching the line from the grid slot behind it.
      if (wrapped < L * 0.25) {
        e.crossedStart = true;
        e.lap = 1;
        e.lapStartMs = nowMs;
        event = { type: 'lapStart', lap: 1 };
      }
      return event;
    }
    if (e.passedHalf && wrapped < L * 0.2) {
      // Crossed the line with the checkpoint armed: a lap is complete.
      const lapMs = nowMs - e.lapStartMs;
      e.lastLapMs = lapMs;
      e.lapTimes.push(lapMs);
      if (e.bestLapMs == null || lapMs < e.bestLapMs) e.bestLapMs = lapMs;
      e.passedHalf = false;
      if (e.lap >= this.totalLaps) {
        e.finished = true;
        e.totalMs = nowMs - this.greenAt;
        this.finishOrder.push(id);
        event = { type: 'finish', lapMs };
        if (this.mode === 'timetrial' || this.entries.get(id).isPlayer) {
          this.phase = 'finished';
        }
      } else {
        e.lap += 1;
        e.lapStartMs = nowMs;
        event = { type: 'lap', lap: e.lap, lapMs };
        if (e.lap === this.totalLaps && e.isPlayer) {
          this.finalLapAnnounced = true;
          event.finalLap = true;
        }
      }
    }
    return event;
  }

  // Advance the start sequence. Returns light events for audio/HUD.
  updateLights(dt, playerRevRatio) {
    if (this.phase !== 'lights') return null;
    this.lightTimer += dt;
    if (this.lightsLit < 5) {
      if (this.lightTimer >= LIGHT_INTERVAL) {
        this.lightTimer = 0;
        this.lightsLit += 1;
        return { type: 'light', count: this.lightsLit };
      }
      if (this.lightsLit >= 2 && playerRevRatio != null) {
        this.playerRevSamples.push(playerRevRatio);
      }
      return null;
    }
    if (this.lightTimer >= this.holdTime) {
      this.phase = 'racing';
      this.greenAt = this.clockMs;
      this.perfectStart = evaluateLaunchStart(this.playerRevSamples);
      return { type: 'green', perfectStart: this.perfectStart };
    }
    return null;
  }

  update(dt) {
    if (this.phase === 'racing' || this.phase === 'finished') {
      this.clockMs += dt * 1000;
    }
  }

  standings() {
    const rows = [...this.entries.values()];
    rows.sort((a, b) => {
      if (a.finished && b.finished) return a.totalMs - b.totalMs;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.raceDist - a.raceDist;
    });
    return rows;
  }

  playerStanding() {
    const rows = this.standings();
    const idx = rows.findIndex((r) => r.isPlayer);
    return { position: idx + 1, of: rows.length, rows };
  }

  gapToLeaderSeconds(playerSpeed) {
    const rows = this.standings();
    const leader = rows[0];
    const player = rows.find((r) => r.isPlayer);
    if (!leader || !player || leader === player) return 0;
    const meters = leader.raceDist - player.raceDist;
    return meters / Math.max(12, playerSpeed || 20);
  }

  results() {
    return this.standings().map((e, i) => ({
      position: i + 1,
      id: e.id,
      isPlayer: e.isPlayer,
      totalMs: e.totalMs,
      bestLapMs: e.bestLapMs,
      finished: e.finished,
    }));
  }

  allFinished() {
    return [...this.entries.values()].every((e) => e.finished);
  }
}
