// SOLSTICE GP — time-trial ghost recording.
// The player's best run per track is sampled ten times a second as spline
// distance + lateral offset + heading, kept in localStorage, and replayed
// as a translucent ghost car. Recording positions on the spline (instead of
// raw world coordinates) keeps a ghost valid even if scenery changes.

const STORAGE_PREFIX = 'solstice-gp-ghost-';
const SAMPLE_MS = 100;

export class GhostRecorder {
  constructor(trackId) {
    this.trackId = trackId;
    this.samples = [];
    this.elapsedMs = 0;
    this.sinceSampleMs = 0;
    this.recording = false;
  }

  start() {
    this.samples = [];
    this.elapsedMs = 0;
    this.sinceSampleMs = 0;
    this.recording = true;
  }

  record(dtMs, state) {
    if (!this.recording) return;
    this.elapsedMs += dtMs;
    this.sinceSampleMs += dtMs;
    if (this.sinceSampleMs >= SAMPLE_MS) {
      this.sinceSampleMs = 0;
      this.samples.push({
        t: Math.round(this.elapsedMs),
        d: Math.round(state.trackDist * 10) / 10,
        l: Math.round(state.lateral * 10) / 10,
        h: Math.round(state.heading * 1000) / 1000,
      });
    }
  }

  // Keep the run only if it beats the stored best for this track.
  finishAndStore(totalMs) {
    this.recording = false;
    if (!totalMs || this.samples.length < 20) return false;
    const existing = loadGhost(this.trackId);
    if (existing && existing.totalMs <= totalMs) return false;
    try {
      localStorage.setItem(
        STORAGE_PREFIX + this.trackId,
        JSON.stringify({ totalMs, samples: this.samples }),
      );
      return true;
    } catch {
      return false;
    }
  }

  stop() {
    this.recording = false;
  }
}

export function loadGhost(trackId) {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + trackId);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.samples) || parsed.samples.length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

// Interpolated ghost pose at a race time, resolved through the spline so
// the ghost sits on the road surface.
export function ghostPoseAt(ghost, spline, elapsedMs) {
  const samples = ghost.samples;
  if (elapsedMs <= samples[0].t) return resolvePose(samples[0], spline);
  const last = samples[samples.length - 1];
  if (elapsedMs >= last.t) return resolvePose(last, spline);
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= elapsedMs) lo = mid + 1; else hi = mid;
  }
  const b = samples[lo];
  const a = samples[lo - 1];
  const span = Math.max(1, b.t - a.t);
  const f = (elapsedMs - a.t) / span;
  let dDelta = b.d - a.d;
  if (dDelta < -spline.length / 2) dDelta += spline.length;
  const d = a.d + dDelta * f;
  return resolvePose({ d, l: a.l + (b.l - a.l) * f, h: a.h + (b.h - a.h) * f }, spline);
}

function resolvePose(sample, spline) {
  const frame = spline.frameAtDistance(sample.d);
  return {
    x: frame.x + (-frame.tz) * sample.l,
    y: frame.y,
    z: frame.z + frame.tx * sample.l,
    heading: sample.h,
  };
}
