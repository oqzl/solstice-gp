// SOLSTICE GP — rival AI drivers.
// Each rival follows the spline with a personal line offset and aggression
// level, brakes for the precomputed target speeds, and steers around slower
// cars instead of ramming them. A soft rubber band (at most ±6% power,
// applied only when the gap is large) keeps the field together without any
// visible warping.

import { getCarSpec } from '../config/carSpecs.js';

export const RIVAL_PROFILES = [
  { name: 'V. KOVAC', carId: 'vortex-f09', aggression: 0.92, lineOffset: -1.2, skill: 0.99 },
  { name: 'M. OKAFOR', carId: 'obsidian-lmx', aggression: 0.8, lineOffset: 1.4, skill: 0.965 },
  { name: 'R. TANAKA', carId: 'aurelia-gt4', aggression: 0.86, lineOffset: 0.4, skill: 0.95 },
  { name: 'L. MOREAU', carId: 'kestrel-b86', aggression: 0.95, lineOffset: -2.0, skill: 0.935 },
  { name: 'J. LINDQVIST', carId: 'aurelia-gt4', aggression: 0.72, lineOffset: 2.1, skill: 0.915 },
];

export function createRivalDriver(profile) {
  return {
    name: profile.name,
    profile,
    spec: getCarSpec(profile.carId),
    avoidOffset: 0,
    reaction: 0,
  };
}

// Rubber band: only outside a 55 m gap, easing to ±6% at 160 m. Inside the
// gap the field races honestly, so a pass earned stays earned.
export function computeRubberBandFactor(driverDist, playerDist, spline) {
  const gap = spline.progressDelta(playerDist, driverDist); // >0: player ahead
  const abs = Math.abs(gap);
  if (abs < 55) return 1;
  const t = Math.min(1, (abs - 55) / 105);
  return gap > 0 ? 1 + 0.06 * t : 1 - 0.06 * t;
}

export function buildRivalInput(driver, state, spline, allStates, dt) {
  const spec = state.spec;
  const speed = Math.abs(state.speed);
  const lookahead = 7 + speed * 0.62;
  const targetDist = state.trackDist + lookahead;

  // Avoidance: a slower car close ahead pushes the line offset to its side.
  driver.reaction -= dt;
  let avoid = 0;
  const fx = Math.sin(state.heading);
  const fz = Math.cos(state.heading);
  for (const other of allStates) {
    if (other === state) continue;
    const dx = other.x - state.x;
    const dz = other.z - state.z;
    const ahead = dx * fx + dz * fz;
    const side = dx * fz - dz * fx;
    if (ahead > 2 && ahead < 15 && Math.abs(side) < 2.6 && other.speed < state.speed + 2) {
      avoid = side >= 0 ? -3.1 : 3.1;
      driver.reaction = 0.7;
    }
  }
  if (driver.reaction <= 0) driver.avoidOffset *= Math.exp(-dt * 2);
  else driver.avoidOffset += (avoid - driver.avoidOffset) * Math.min(1, dt * 5);

  const half = spline.spec.roadHalfWidth;
  const wantedLateral = clamp(driver.profile.lineOffset + driver.avoidOffset, -half + 1.6, half - 1.6);
  const frame = spline.frameAtDistance(targetDist);
  const tx = frame.x + (-frame.tz) * wantedLateral;
  const tz = frame.z + (frame.tx) * wantedLateral;

  const dx = tx - state.x;
  const dz = tz - state.z;
  const targetHeading = Math.atan2(dx, dz);
  let headingError = wrapAngle(targetHeading - state.heading);
  const steer = clamp(headingError * 2.1, -1, 1);

  // Speed control: aim at the corner speed a braking distance ahead, scaled
  // by driver skill, and lift early when a corner is approaching fast.
  const aheadFrame = spline.frameAtDistance(state.trackDist + speed * 1.15 + 10);
  const cornerSpeed = Math.min(frame.targetSpeed, aheadFrame.targetSpeed) * (0.9 + driver.profile.skill * 0.13);
  let throttle = 1;
  let brake = 0;
  if (speed > cornerSpeed + 1.2) {
    throttle = 0;
    brake = speed > cornerSpeed + 7 ? 0.95 : 0.45;
  } else if (speed > cornerSpeed - 3) {
    throttle = 0.55;
  }
  if (Math.abs(headingError) > 0.5 && speed > 16) { throttle = Math.min(throttle, 0.3); }

  const drifting = Math.abs(steer) > 0.82 && speed > 20 && brake > 0;
  return { throttle, brake, steer, drift: drifting, boost: state.boostCharge > 0.85 && Math.abs(headingError) < 0.08 && speed > 24 };
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
