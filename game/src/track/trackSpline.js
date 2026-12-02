// SOLSTICE GP — closed-loop track spline.
// Builds a Catmull-Rom loop through the track's control points, samples
// it densely, and precomputes everything the game needs per metre of
// track: position, tangent, curvature, and a braking-feasible target
// speed profile (so AI drivers and the racing line agree on corners).

const SAMPLES_PER_SEGMENT = 36;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
    z: 0.5 * ((2 * p1.z) + (-p0.z + p2.z) * t + (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 + (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3),
  };
}

export class TrackSpline {
  constructor(trackSpec) {
    this.spec = trackSpec;
    const control = trackSpec.points.map(([x, z], i) => ({
      x, y: trackSpec.heights[i] || 0, z,
    }));
    const n = control.length;
    this.samples = [];
    for (let i = 0; i < n; i += 1) {
      const p0 = control[(i - 1 + n) % n];
      const p1 = control[i];
      const p2 = control[(i + 1) % n];
      const p3 = control[(i + 2) % n];
      for (let j = 0; j < SAMPLES_PER_SEGMENT; j += 1) {
        this.samples.push(catmullRom(p0, p1, p2, p3, j / SAMPLES_PER_SEGMENT));
      }
    }
    this.buildArcTable();
    this.buildFrames();
    this.buildTargetSpeeds();
  }

  buildArcTable() {
    const m = this.samples.length;
    this.cumulative = new Float64Array(m + 1);
    for (let i = 0; i < m; i += 1) {
      const a = this.samples[i];
      const b = this.samples[(i + 1) % m];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      this.cumulative[i + 1] = this.cumulative[i] + Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    this.length = this.cumulative[m];
    this.sampleSpacing = this.length / m;
  }

  buildFrames() {
    const m = this.samples.length;
    this.tangents = new Float32Array(m * 3);
    this.curvature = new Float32Array(m);
    for (let i = 0; i < m; i += 1) {
      const prev = this.samples[(i - 1 + m) % m];
      const next = this.samples[(i + 1) % m];
      let tx = next.x - prev.x;
      let ty = next.y - prev.y;
      let tz = next.z - prev.z;
      const len = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
      tx /= len; ty /= len; tz /= len;
      this.tangents[i * 3] = tx;
      this.tangents[i * 3 + 1] = ty;
      this.tangents[i * 3 + 2] = tz;
    }
    // Curvature from the angle between successive tangents.
    for (let i = 0; i < m; i += 1) {
      const j = (i + 1) % m;
      const dot = Math.min(1, Math.max(-1,
        this.tangents[i * 3] * this.tangents[j * 3]
        + this.tangents[i * 3 + 1] * this.tangents[j * 3 + 1]
        + this.tangents[i * 3 + 2] * this.tangents[j * 3 + 2]));
      const angle = Math.acos(dot);
      this.curvature[i] = angle / this.sampleSpacing;
    }
    // Smooth curvature so single-sample noise cannot spike target speed.
    const smoothed = new Float32Array(m);
    for (let i = 0; i < m; i += 1) {
      let sum = 0;
      for (let k = -3; k <= 3; k += 1) sum += this.curvature[(i + k + m) % m];
      smoothed[i] = sum / 7;
    }
    this.curvature = smoothed;
  }

  buildTargetSpeeds() {
    const m = this.samples.length;
    const lateralLimit = 11.5; // m/s^2 of lateral grip the profile assumes
    const brakeDecel = 9.5;
    const accel = 6.5;
    this.targetSpeed = new Float32Array(m);
    for (let i = 0; i < m; i += 1) {
      const k = this.curvature[i];
      this.targetSpeed[i] = k < 0.0005 ? 90 : Math.sqrt(lateralLimit / k);
    }
    // Backward pass: never enter a slow sample faster than braking allows.
    for (let pass = 0; pass < 2; pass += 1) {
      for (let i = m - 1; i >= 0; i -= 1) {
        const j = (i + 1) % m;
        const reachable = Math.sqrt(this.targetSpeed[j] ** 2 + 2 * brakeDecel * this.sampleSpacing);
        if (this.targetSpeed[i] > reachable) this.targetSpeed[i] = reachable;
      }
      // Forward pass: never promise more than acceleration can deliver.
      for (let i = 0; i < m; i += 1) {
        const j = (i + 1) % m;
        const reachable = Math.sqrt(this.targetSpeed[i] ** 2 + 2 * accel * this.sampleSpacing);
        if (this.targetSpeed[j] > reachable) this.targetSpeed[j] = reachable;
      }
    }
  }

  wrapDistance(d) {
    const L = this.length;
    return ((d % L) + L) % L;
  }

  indexAtDistance(d) {
    const wrapped = this.wrapDistance(d);
    let lo = 0;
    let hi = this.samples.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.cumulative[mid + 1] < wrapped) lo = mid + 1;
      else hi = mid;
    }
    return lo % this.samples.length;
  }

  // Full frame at an arc distance: centre point, unit tangent, the
  // horizontal left vector, signed curvature and target speed.
  frameAtDistance(d) {
    const i = this.indexAtDistance(d);
    const p = this.samples[i];
    const tx = this.tangents[i * 3];
    const ty = this.tangents[i * 3 + 1];
    const tz = this.tangents[i * 3 + 2];
    // Left = up x tangent, kept horizontal for road building.
    let lx = -tz;
    let lz = tx;
    const llen = Math.sqrt(lx * lx + lz * lz) || 1;
    lx /= llen; lz /= llen;
    return {
      index: i,
      pos: { x: p.x, y: p.y, z: p.z },
      tangent: { x: tx, y: ty, z: tz },
      left: { x: lx, y: 0, z: lz },
      curvature: this.curvature[i],
      targetSpeed: this.targetSpeed[i],
    };
  }

  targetSpeedAt(d) {
    return this.targetSpeed[this.indexAtDistance(d)];
  }

  // Windowed nearest-point search around a hint distance. Cars move
  // continuously, so the closest sample is always near the last one;
  // searching a window keeps this O(1) per car per frame. Where the
  // windowed answer is implausibly far (switchbacks fold the track
  // back on itself), fall back to a coarse global scan and refine.
  nearest(x, z, hintDistance, windowMeters = 60) {
    const m = this.samples.length;
    const centre = this.indexAtDistance(hintDistance);
    const span = Math.max(4, Math.round(windowMeters / this.sampleSpacing));
    let bestIndex = centre;
    let bestSq = Infinity;
    for (let k = -span; k <= span; k += 1) {
      const i = (centre + k + m) % m;
      const p = this.samples[i];
      const dx = p.x - x;
      const dz = p.z - z;
      const sq = dx * dx + dz * dz;
      if (sq < bestSq) {
        bestSq = sq;
        bestIndex = i;
      }
    }
    if (bestSq > 24 * 24) {
      for (let i = 0; i < m; i += 6) {
        const p = this.samples[i];
        const dx = p.x - x;
        const dz = p.z - z;
        const sq = dx * dx + dz * dz;
        if (sq < bestSq) {
          bestSq = sq;
          bestIndex = i;
        }
      }
      for (let k = -8; k <= 8; k += 1) {
        const i = (bestIndex + k + m) % m;
        const p = this.samples[i];
        const dx = p.x - x;
        const dz = p.z - z;
        const sq = dx * dx + dz * dz;
        if (sq < bestSq) {
          bestSq = sq;
          bestIndex = i;
        }
      }
    }
    const frame = this.frameAtDistance(this.cumulative[bestIndex]);
    const relX = x - frame.pos.x;
    const relZ = z - frame.pos.z;
    const lateral = relX * frame.left.x + relZ * frame.left.z;
    return {
      distance: this.cumulative[bestIndex],
      lateral,
      frame,
    };
  }

  // Corners worth a braking board: local minima of target speed that
  // follow a fast section. Returns [{distance, targetSpeed}].
  findSignificantCorners(minSpeed = 34, minDrop = 7) {
    const m = this.samples.length;
    const corners = [];
    const step = Math.max(1, Math.round(6 / this.sampleSpacing));
    const lookBack = Math.round(150 / this.sampleSpacing);
    for (let i = 0; i < m; i += step) {
      const v = this.targetSpeed[i];
      if (v > minSpeed) continue;
      let isMin = true;
      for (let k = -16; k <= 16; k += 1) {
        if (this.targetSpeed[(i + k + m) % m] < v - 1.5) { isMin = false; break; }
      }
      if (!isMin) continue;
      // The approach counts as fast if anything in the 150 m before
      // the apex runs much quicker than the apex itself.
      let approach = 0;
      for (let k = 10; k < lookBack; k += 4) {
        approach = Math.max(approach, this.targetSpeed[(i - k + m * 3) % m]);
      }
      if (approach - v < minDrop) continue;
      const dist = this.cumulative[i];
      if (corners.length && dist - corners[corners.length - 1].distance < 100) continue;
      corners.push({ distance: dist, targetSpeed: v });
    }
    return corners;
  }
}
