// SOLSTICE GP — circuit spline.
// A closed Catmull-Rom loop through the track's control points, sampled
// densely once at load. Everything else (physics surface checks, AI target
// speeds, mesh building, minimap) reads these samples, so the road the
// player sees is exactly the road the physics drives on.

export const SAMPLES_PER_SEGMENT = 36;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

export class TrackSpline {
  constructor(spec) {
    this.spec = spec;
    this.samples = buildSamples(spec);
    this.length = this.samples[this.samples.length - 1].dist;
    computeCurvatureAndTargetSpeeds(this.samples, this.length);
  }

  // Frame at arc-length distance s (wraps around the loop).
  frameAtDistance(s) {
    const n = this.samples.length;
    let d = s % this.length;
    if (d < 0) d += this.length;
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.samples[mid].dist <= d) lo = mid + 1; else hi = mid;
    }
    const i1 = lo % n;
    const i0 = (i1 - 1 + n) % n;
    const a = this.samples[i0];
    const b = this.samples[i1];
    const segLen = Math.max(0.001, (b.dist - a.dist + this.length) % this.length);
    const f = segLen > 0 ? ((d - a.dist + this.length) % this.length) / segLen : 0;
    return {
      x: a.x + (b.x - a.x) * f,
      y: a.y + (b.y - a.y) * f,
      z: a.z + (b.z - a.z) * f,
      tx: a.tx + (b.tx - a.tx) * f,
      tz: a.tz + (b.tz - a.tz) * f,
      curvature: a.curvature + (b.curvature - a.curvature) * f,
      targetSpeed: a.targetSpeed + (b.targetSpeed - a.targetSpeed) * f,
      dist: d,
    };
  }

  frameAtU(u) {
    return this.frameAtDistance(u * this.length);
  }

  // Nearest sample to a world position. Pass the caller's last index as a
  // hint: the search then walks a window around it (cars move continuously,
  // so the nearest point is always a few samples ahead of the last one).
  nearest(x, z, hintIndex = -1) {
    const n = this.samples.length;
    let best = -1;
    let bestSq = Infinity;
    const consider = (i) => {
      const s = this.samples[i];
      const dx = x - s.x;
      const dz = z - s.z;
      const sq = dx * dx + dz * dz;
      if (sq < bestSq) { bestSq = sq; best = i; }
    };
    if (hintIndex >= 0) {
      for (let k = -14; k <= 42; k++) consider(((hintIndex + k) % n + n) % n);
      if (bestSq > 60 * 60) { best = -1; bestSq = Infinity; }
    }
    if (best < 0) for (let i = 0; i < n; i++) consider(i);
    const s = this.samples[best];
    const dx = x - s.x;
    const dz = z - s.z;
    // Left normal is (-tz, tx); lateral sign: positive = left of travel.
    const lateral = dx * -s.tz + dz * s.tx;
    return { index: best, dist: s.dist, lateral, frame: s, distanceSq: bestSq };
  }

  // Signed progress difference a - b along the loop, in (-length/2, length/2].
  progressDelta(aDist, bDist) {
    let d = (aDist - bDist) % this.length;
    if (d > this.length / 2) d -= this.length;
    if (d < -this.length / 2) d += this.length;
    return d;
  }
}

function buildSamples(spec) {
  const pts = spec.controlPoints;
  const n = pts.length;
  const raw = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let j = 0; j < SAMPLES_PER_SEGMENT; j++) {
      const t = j / SAMPLES_PER_SEGMENT;
      raw.push({
        x: catmullRom(p0[0], p1[0], p2[0], p3[0], t),
        y: catmullRom(p0[1], p1[1], p2[1], p3[1], t),
        z: catmullRom(p0[2], p1[2], p2[2], p3[2], t),
      });
    }
  }
  const count = raw.length;
  const samples = [];
  let dist = 0;
  for (let i = 0; i < count; i++) {
    const cur = raw[i];
    const next = raw[(i + 1) % count];
    const prev = raw[(i - 1 + count) % count];
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    tx /= len; tz /= len;
    if (i > 0) dist += Math.hypot(cur.x - raw[i - 1].x, cur.z - raw[i - 1].z);
    samples.push({ x: cur.x, y: cur.y, z: cur.z, tx, tz, dist, curvature: 0, targetSpeed: 70 });
  }
  return samples;
}

function computeCurvatureAndTargetSpeeds(samples, totalLength) {
  const n = samples.length;
  // Curvature from the heading change between neighbouring samples.
  for (let i = 0; i < n; i++) {
    const a = samples[(i - 1 + n) % n];
    const b = samples[(i + 1) % n];
    const cross = a.tx * b.tz - a.tz * b.tx;
    const dot = a.tx * b.tx + a.tz * b.tz;
    const angle = Math.atan2(cross, dot);
    const span = Math.max(1, (b.dist - a.dist + totalLength) % totalLength);
    samples[i].curvature = Math.abs(angle) / span;
  }
  // Smooth curvature over a short window so target speeds do not jitter.
  const smoothed = samples.map((s) => s.curvature);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let w = 0;
    for (let k = -4; k <= 4; k++) {
      const weight = 1 - Math.abs(k) / 6;
      sum += samples[(i + k + n) % n].curvature * weight;
      w += weight;
    }
    smoothed[i] = sum / w;
  }
  const LATERAL_ACCEL = 88; // m/s^2 the reference car can hold in a corner
  for (let i = 0; i < n; i++) {
    samples[i].curvature = smoothed[i];
    const c = smoothed[i];
    samples[i].targetSpeed = c < 0.0015 ? 70 : Math.min(70, Math.max(13, Math.sqrt(LATERAL_ACCEL / c)));
  }
  // Braking pass: walking backwards, no point may demand a speed the car
  // cannot reach by braking from the point before it (24 m/s^2 decel).
  for (let lap = 0; lap < 2; lap++) {
    for (let i = n - 1; i >= 0; i--) {
      const cur = samples[i];
      const next = samples[(i + 1) % n];
      const seg = Math.max(0.5, (next.dist - cur.dist + totalLength) % totalLength);
      const reachable = Math.sqrt(next.targetSpeed * next.targetSpeed + 2 * 24 * seg);
      if (cur.targetSpeed > reachable) cur.targetSpeed = reachable;
    }
  }
}

// Corners worth a braking board: local target-speed minima under 34 m/s,
// at least 90 m apart, returned in track order with their entry distance.
export function findSignificantCorners(spline) {
  const samples = spline.samples;
  const n = samples.length;
  const corners = [];
  let lastDist = -200;
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    if (s.targetSpeed > 34) continue;
    const prev = samples[(i - 6 + n) % n];
    const next = samples[(i + 6) % n];
    if (s.targetSpeed <= prev.targetSpeed && s.targetSpeed <= next.targetSpeed && s.dist - lastDist > 90) {
      corners.push({ dist: s.dist, targetSpeed: s.targetSpeed, index: i });
      lastDist = s.dist;
    }
  }
  return corners;
}
