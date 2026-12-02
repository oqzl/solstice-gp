// SOLSTICE GP — arcade-sim vehicle physics.
// Velocity lives in world space and is split into forward / lateral parts
// every step. The lateral part is damped by tyre grip; that single split is
// what makes braking weight transfer, understeer, drift and gravel all fall
// out of the same model instead of being separate special cases.

import { computeGearAndRpm, torqueCurve } from '../config/carSpecs.js';
import { SURFACE_GRIP } from '../config/trackSpecs.js';

export function createVehicleState(spec, x, z, heading, y = 0) {
  return {
    spec,
    x, y, z,
    heading,
    vx: 0, vz: 0,
    speed: 0,           // signed forward speed, m/s
    lateralSpeed: 0,
    steer: 0,
    drifting: false,
    driftAngle: 0,
    boostCharge: 0.35,
    boosting: false,
    slipstream: false,
    frontLoad: 0.5,      // 0..1 share of weight over the front axle
    surface: 'asphalt',
    gear: 1,
    rpm: 1100,
    wheelSpin: 0,
    hitBarrier: false,
    contact: false,
    nearestIndex: -1,
    trackDist: 0,
    lateral: 0,
  };
}

// Braking pitches the car forward: front load rises towards 0.72 under full
// braking and falls towards 0.42 under full throttle. Front load is what
// sharpens (or, past the grip limit, ruins) steering response.
export function computeBrakingWeightTransfer(state, input, dt) {
  const target = 0.5 + input.brake * 0.22 - input.throttle * 0.08;
  const rate = input.brake > 0 ? 5.5 : 2.2;
  state.frontLoad += (target - state.frontLoad) * Math.min(1, rate * dt);
  return state.frontLoad;
}

export function surfaceAt(spline, state) {
  const near = spline.nearest(state.x, state.z, state.nearestIndex);
  state.nearestIndex = near.index;
  state.trackDist = near.dist;
  state.lateral = near.lateral;
  const half = spline.spec.roadHalfWidth;
  const aLat = Math.abs(near.lateral);
  let surface = 'asphalt';
  if (aLat > half + 0.9) surface = 'gravel';
  else if (aLat > half - 0.55) surface = 'curb';
  return { near, surface };
}

export function updateVehiclePhysics(state, input, spline, dt, extras = {}) {
  const spec = state.spec;
  const { near, surface } = surfaceAt(spline, state);
  state.surface = surface;
  state.hitBarrier = false;
  computeBrakingWeightTransfer(state, input, dt);

  const fx = Math.sin(state.heading);
  const fz = Math.cos(state.heading);
  const lx = fz;   // left vector
  const lz = -fx;
  let vf = state.vx * fx + state.vz * fz;
  let vl = state.vx * lx + state.vz * lz;

  const gripBase = SURFACE_GRIP[surface] ?? 1;
  const speedKmh = Math.abs(vf) * 3.6;

  // --- steering, weight transfer and understeer ---
  // Lateral acceleration the front tyres are being asked for.
  const steerInput = input.steer;
  state.steer += (steerInput - state.steer) * Math.min(1, dt * 9);
  const speedSteerFactor = 1 / (1 + Math.abs(vf) * 0.028);
  let turnRate = state.steer * spec.turnRate * speedSteerFactor;
  const frontGripLimit = 10.5 * gripBase * (0.72 + state.frontLoad * 0.55);
  const demanded = Math.abs(turnRate * vf);
  let understeer = 1;
  if (demanded > frontGripLimit && vf > 4) {
    // Asked for more than the loaded front tyres can give: the nose pushes
    // wide. Early braking (high front load, lower speed) is what avoids it.
    understeer = Math.max(0.38, frontGripLimit / demanded);
  }
  const wantDrift = input.drift && vf > 9 && Math.abs(state.steer) > 0.25;
  state.drifting = wantDrift || (state.drifting && vf > 7 && Math.abs(vl) > 2.2 && input.drift);
  if (state.drifting) turnRate *= 1.32;
  if (vf >= 0.5 || state.steer !== 0) state.heading += turnRate * understeer * dt * (vf < 0 ? -1 : 1);

  // Recompute axes after the heading change, then re-split velocity.
  const nfx = Math.sin(state.heading);
  const nfz = Math.cos(state.heading);
  const nlx = nfz;
  const nlz = -nfx;
  const worldVx = fx * vf + lx * vl;
  const worldVz = fz * vf + lz * vl;
  vf = worldVx * nfx + worldVz * nfz;
  vl = worldVx * nlx + worldVz * nlz;

  // --- longitudinal forces ---
  const { rpm } = computeGearAndRpm(vf, spec);
  const throttleForce = input.throttle * spec.engineForce * torqueCurve(rpm) * (extras.powerScale ?? 1);
  let topSpeed = spec.topSpeedMs * (state.slipstream ? 1.05 : 1);
  state.boosting = Boolean(input.boost) && state.boostCharge > 0.02 && vf > 6;
  if (state.boosting) {
    topSpeed *= 1.12;
    state.boostCharge = Math.max(0, state.boostCharge - dt * 0.42);
  }
  let accel = throttleForce * (state.boosting ? 1.18 : 1);
  if (vf > topSpeed) accel -= (vf - topSpeed) * 1.6;
  accel -= input.brake * spec.brakeForce * (vf > 0.4 ? 1 : 0);
  if (input.brake > 0 && vf <= 0.4 && vf > -6) accel -= input.brake * 7; // reverse out of trouble
  accel -= vf * vf * spec.drag * Math.sign(vf);
  accel -= vf * 0.12;
  if (surface === 'gravel') accel -= vf * 0.85;
  if (surface === 'grass') accel -= vf * 1.1;
  if (state.drifting) accel -= vf * 0.22;
  vf += accel * dt;
  if (!input.throttle && !input.brake && Math.abs(vf) < 0.25) vf = 0;

  // --- lateral grip / drift ---
  const lateralGrip = state.drifting ? spec.driftGrip : spec.grip * gripBase * (0.8 + state.frontLoad * 0.4);
  vl *= Math.exp(-lateralGrip * dt);
  state.driftAngle = Math.atan2(vl, Math.max(6, Math.abs(vf))) * Math.sign(vf >= 0 ? 1 : -1);

  // Drift charge: holding a healthy slide angle (about 12-35 degrees) fills
  // the boost gauge fast; wild angles fill it slowly.
  const driftDeg = Math.abs(state.driftAngle) * 180 / Math.PI;
  if (state.drifting && vf > 10) {
    const sweet = driftDeg >= 10 && driftDeg <= 38 ? 1 : 0.35;
    state.boostCharge = Math.min(1, state.boostCharge + dt * spec.driftChargeRate * sweet);
  }

  state.vx = nfx * vf + nlx * vl;
  state.vz = nfz * vf + nlz * vl;
  state.x += state.vx * dt;
  state.z += state.vz * dt;
  state.y = near.frame.y;
  state.speed = vf;
  state.lateralSpeed = vl;
  const gearInfo = computeGearAndRpm(vf, spec);
  state.gear = gearInfo.gear;
  state.rpm = gearInfo.rpm;
  state.wheelSpin += vf * dt / 0.34;

  // --- barrier: the gravel run-off ends at a rail ---
  const half = spline.spec.roadHalfWidth;
  const limit = half + 9;
  if (Math.abs(state.lateral) > limit) {
    const frame = near.frame;
    const sign = Math.sign(state.lateral);
    state.x = frame.x + (-frame.tz) * sign * limit;
    state.z = frame.z + (frame.tx) * sign * limit;
    // Kill the outward velocity component, keep half the forward speed.
    const outX = -frame.tz * sign;
    const outZ = frame.tx * sign;
    const outward = state.vx * outX + state.vz * outZ;
    if (outward > 0) { state.vx -= outX * outward; state.vz -= outZ * outward; }
    state.vx *= 0.72;
    state.vz *= 0.72;
    state.hitBarrier = true;
  }
  return state;
}

// Slipstream: directly behind another car (4-26 m back, within 2.2 m
// sideways) the air is thin — white streaks, +5% top speed, +8% push.
export function detectSlipstream(state, others) {
  const fx = Math.sin(state.heading);
  const fz = Math.cos(state.heading);
  for (const other of others) {
    if (other === state) continue;
    const dx = other.x - state.x;
    const dz = other.z - state.z;
    const ahead = dx * fx + dz * fz;
    const side = dx * fz - dz * fx;
    if (ahead > 4 && ahead < 26 && Math.abs(side) < 2.2 && state.speed > 18) return other;
  }
  return null;
}

// Soft circle collision between cars: separate overlaps and trade a little
// momentum. Returns true when this pair touched this step (for sparks).
export function resolveCarCollision(a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const distSq = dx * dx + dz * dz;
  const minDist = 2.35;
  if (distSq >= minDist * minDist || distSq === 0) return false;
  const dist = Math.sqrt(distSq);
  const nx = dx / dist;
  const nz = dz / dist;
  const push = (minDist - dist) / 2;
  a.x -= nx * push; a.z -= nz * push;
  b.x += nx * push; b.z += nz * push;
  const relVx = b.vx - a.vx;
  const relVz = b.vz - a.vz;
  const relN = relVx * nx + relVz * nz;
  if (relN < 0) {
    const impulse = -relN * 0.62;
    a.vx -= nx * impulse; a.vz -= nz * impulse;
    b.vx += nx * impulse; b.vz += nz * impulse;
  }
  a.contact = true;
  b.contact = true;
  return true;
}

export function speedKmh(state) {
  return Math.abs(state.speed) * 3.6;
}

// Recovery for a car wedged against the barrier or beached in the gravel:
// put it back on the centre line at its current track distance, pointing
// along the road at a rolling speed. Arcade-standard and invisible in
// normal play — it only fires after a car has been near-stationary for
// seconds (see the stuck timers in main.js).
export function resetCarToTrack(state, spline, rollingSpeed = 9) {
  const frame = spline.frameAtDistance(state.trackDist);
  state.x = frame.x;
  state.z = frame.z;
  state.y = frame.y;
  state.heading = Math.atan2(frame.tx, frame.tz);
  state.vx = frame.tx * rollingSpeed;
  state.vz = frame.tz * rollingSpeed;
  state.speed = rollingSpeed;
  state.lateralSpeed = 0;
  state.drifting = false;
  state.boosting = false;
  state.nearestIndex = -1;
  surfaceAt(spline, state);
  return state;
}
