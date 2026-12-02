// SOLSTICE GP — time-trial ghost recording.
// Samples the player's spline position ten times a second and keeps the
// best run per track+car in localStorage, so a returning player races
// their own translucent ghost.

const STORAGE_KEY = 'solstice-gp-ghosts-v1';
const SAMPLE_MS = 100;

function loadStore() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveStore(store) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Storage may be unavailable (private mode); ghosts are a bonus.
  }
}

export class GhostRecorder {
  constructor() {
    this.recording = false;
    this.samples = [];
    this.elapsed = 0;
    this.sinceSample = 0;
    this.key = null;
  }

  start(trackId, carId) {
    this.key = `${trackId}:${carId}`;
    this.samples = [];
    this.elapsed = 0;
    this.sinceSample = 0;
    this.recording = true;
  }

  sample(dt, state) {
    if (!this.recording) return;
    this.elapsed += dt;
    this.sinceSample += dt;
    if (this.sinceSample < SAMPLE_MS / 1000) return;
    this.sinceSample = 0;
    this.samples.push([
      Math.round(this.elapsed * 1000),
      Math.round(state.dist * 10) / 10,
      Math.round(state.lateral * 100) / 100,
      Math.round(state.heading * 1000) / 1000,
    ]);
  }

  // Save only when the run beats the stored best total for this pairing.
  stopAndSave(totalMs) {
    this.recording = false;
    if (!this.key || !this.samples.length) return false;
    const store = loadStore();
    const existing = store[this.key];
    if (existing && existing.totalMs <= totalMs) return false;
    store[this.key] = { totalMs, samples: this.samples };
    saveStore(store);
    return true;
  }

  load(trackId, carId) {
    const store = loadStore();
    return store[`${trackId}:${carId}`] || null;
  }
}

// Playback cursor over a stored ghost: interpolates lateral offset and
// heading between the two samples bracketing the race clock.
export class GhostPlayback {
  constructor(record) {
    this.record = record;
    this.samples = record ? record.samples : [];
  }

  poseAt(elapsedMs, spline) {
    const s = this.samples;
    if (!s.length) return null;
    let lo = 0;
    let hi = s.length - 1;
    if (elapsedMs <= s[0][0]) lo = 0;
    else if (elapsedMs >= s[hi][0]) lo = hi;
    else {
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (s[mid][0] <= elapsedMs) lo = mid;
        else hi = mid;
      }
    }
    const a = s[lo];
    const b = s[Math.min(lo + 1, s.length - 1)];
    const span = Math.max(1, b[0] - a[0]);
    const t = Math.min(1, Math.max(0, (elapsedMs - a[0]) / span));
    const dist = a[1] + (b[1] - a[1]) * t;
    const lateral = a[2] + (b[2] - a[2]) * t;
    const frame = spline.frameAtDistance(dist);
    return {
      x: frame.pos.x + frame.left.x * lateral,
      y: frame.pos.y,
      z: frame.pos.z + frame.left.z * lateral,
      heading: a[3] + (b[3] - a[3]) * t,
    };
  }
}
