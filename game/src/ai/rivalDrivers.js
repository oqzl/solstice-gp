// SOLSTICE GP — rival AI drivers.
// Each rival follows the spline's precomputed target-speed profile with
// a personal line offset and aggression, lifts or changes line to pass
// slower cars, and is kept honest by a soft rubber band that only leans
// on cars that have drifted far from the player.

import { createVehicleState, stepVehicle } from '../physics/vehiclePhysics.js';

export const RIVAL_PROFILES = [
  { name: 'Vera Kade', carId: 'vortex-f09', aggression: 0.96, lineOffset: -1.2, skill: 0.99 },
  { name: 'Marco Reyes', carId: 'aurelia-gt4', aggression: 0.9, lineOffset: 1.4, skill: 0.96 },
  { name: 'June Park', carId: 'kestrel-b86', aggression: 0.93, lineOffset: 0.4, skill: 0.97 },
  { name: 'Otto Lindqvist', carId: 'obsidian-lmx', aggression: 0.86, lineOffset: -0.5, skill: 0.94 },
  { name: 'Sable Moreau', carId: 'aurelia-gt4', aggression: 0.99, lineOffset: 2.0, skill: 1.0 },
];

// Rubber band: beyond a 55 m gap the trailing car gains up to +6% and
// the leading car sheds up to -6%, eased in so it never feels scripted.
export function computeRubberBandFactor(playerRaceDist, rivalRaceDist) {
  const gap = playerRaceDist - rivalRaceDist; // >0: rival behind player
  const beyond = Math.abs(gap) - 55;
  if (beyond <= 0) return 1;
  const lean = Math.min(0.06, (beyond / 220) * 0.06);
  return gap > 0 ? 1 + lean : 1 - lean;
}

export function createRival(profile, carSpec, spline, startDistance, lateralOffset) {
  const state = createVehicleState(carSpec, spline, startDistance, lateralOffset);
  return {
    profile,
    state,
    avoidSide: 0,
    avoidTimer: 0,
    paceFactor: 1,
  };
}

// Produce one frame of driver inputs for a rival and step its physics.
export function updateRival(rival, dt, spline, allStates, playerRaceDist, rivalRaceDist) {
  const { state, profile } = rival;
  const speed = Math.abs(state.velForward);

  // Look ahead by speed so braking points arrive on time; in tight
  // curvature the look-ahead shrinks so the aim point cannot jump
  // across a hairpin to the road on the other side.
  const hereFrame = spline.frameAtDistance(state.dist);
  const lookAhead = (6 + speed * 0.55) / (1 + hereFrame.curvature * 7);
  const aheadFrame = spline.frameAtDistance(state.dist + lookAhead);
  const band = computeRubberBandFactor(playerRaceDist, rivalRaceDist);
  rival.paceFactor += (band - rival.paceFactor) * Math.min(1, dt * 0.5);
  let targetSpeed = Math.min(
    aheadFrame.targetSpeed * profile.aggression * profile.skill * rival.paceFactor,
    state.spec.topSpeed,
  );
  // Off the asphalt the only goal is to rejoin: aim central, cap speed.
  const offRoad = Math.abs(state.lateral) > spline.spec.roadHalfWidth + 0.4;
  if (offRoad) targetSpeed = Math.min(targetSpeed, 15);

  // Desired lateral: personal line, plus an avoidance offset when a
  // slower car blocks the corridor ahead.
  let desiredLateral = profile.lineOffset;
  rival.avoidTimer -= dt;
  let blocked = false;
  for (const other of allStates) {
    if (other === state) continue;
    let gap = other.dist - state.dist;
    if (gap < -spline.length / 2) gap += spline.length;
    if (gap > spline.length / 2) gap -= spline.length;
    if (gap > 2 && gap < 16 && Math.abs(other.lateral - state.lateral) < 2.4) {
      blocked = true;
      if (rival.avoidTimer <= 0) {
        rival.avoidSide = other.lateral > state.lateral ? -1 : 1;
        rival.avoidTimer = 1.1;
      }
    }
  }
  if (rival.avoidTimer > 0) desiredLateral += rival.avoidSide * 3.4;
  if (offRoad) desiredLateral *= 0.25;
  const halfRoad = spline.spec.roadHalfWidth - 1.6;
  desiredLateral = Math.max(-halfRoad, Math.min(halfRoad, desiredLateral));

  // Aim at a point on the desired line a little further up the road.
  // Deep in the run-off, forget the line: aim at the centre of the
  // road ahead and rejoin before anything else.
  const deepOff = Math.abs(state.lateral) > spline.spec.roadHalfWidth + 2;
  const aimFrame = spline.frameAtDistance(state.dist + lookAhead + 4);
  const aimLateral = deepOff ? 0 : desiredLateral;
  if (deepOff) targetSpeed = Math.min(targetSpeed, 12);
  const aimX = aimFrame.pos.x + aimFrame.left.x * aimLateral;
  const aimZ = aimFrame.pos.z + aimFrame.left.z * aimLateral;
  const dx = aimX - state.x;
  const dz = aimZ - state.z;
  let targetHeading = Math.atan2(dx, dz);
  // If the aim point sits more than ~70 degrees off the nose, it is on
  // the far side of a fold in the track: trust the spline tangent
  // under the car instead of steering at it.
  const tangentHeading = Math.atan2(hereFrame.tangent.x, hereFrame.tangent.z);
  let aimError = targetHeading - state.heading;
  while (aimError > Math.PI) aimError -= Math.PI * 2;
  while (aimError < -Math.PI) aimError += Math.PI * 2;
  if (Math.abs(aimError) > 1.25) targetHeading = tangentHeading;
  let headingError = targetHeading - state.heading;
  while (headingError > Math.PI) headingError -= Math.PI * 2;
  while (headingError < -Math.PI) headingError += Math.PI * 2;
  const steer = Math.max(-1, Math.min(1, headingError * 2.4));

  // Throttle/brake from the speed error, with a lift when blocked.
  let throttle = 0;
  let brake = 0;
  const error = targetSpeed - speed;
  if (error > 0.6) throttle = Math.min(1, error / 6);
  else if (error < -1.2) brake = Math.min(1, -error / 9);
  if (blocked && speed > 14) {
    throttle *= 0.55;
    if (error < 2) brake = Math.max(brake, 0.25);
  }

  const input = { throttle, brake, steer, drift: false, boost: false };
  stepVehicle(state, input, dt, spline);
  return input;
}
