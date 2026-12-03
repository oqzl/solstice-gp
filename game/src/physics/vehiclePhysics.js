// SOLSTICE GP — arcade-sim vehicle physics.
// Each car carries a world position and heading; its velocity is split
// into forward and lateral parts relative to the nose. Grip bleeds the
// lateral part away, braking shifts load onto the front axle (sharper
// steering, up to a limit), and past that limit the car understeers
// wide — which is why braking early pays.

import { SURFACE_GRIP } from '../config/trackSpecs.js';
import { bestGearForSpeed, engineRpmForSpeed } from '../config/carSpecs.js';
import { TUNING } from '../config/tuning.js';

export function createVehicleState(spec, spline, startDistance, lateralOffset) {
  const frame = spline.frameAtDistance(startDistance);
  const state = {
    spec,
    x: frame.pos.x + frame.left.x * lateralOffset,
    y: frame.pos.y,
    z: frame.pos.z + frame.left.z * lateralOffset,
    heading: Math.atan2(frame.tangent.x, frame.tangent.z),
    velForward: 0,
    velLateral: 0,
    rpm: spec.idleRpm,
    gear: 0,
    dist: startDistance,
    lateral: lateralOffset,
    surface: 'asphalt',
    drifting: false,
    driftAngle: 0,
    boostCharge: 0.25,
    boosting: 0,
    slipstream: false,
    weightFront: 0.5,
    steerVisual: 0,
    wheelSpin: 0,
    offRoad: false,
    stuckTime: 0,
    lastInput: { throttle: 0, brake: 0, steer: 0 },
  };
  return state;
}

// Longitudinal load transfer: braking dives the nose onto the front
// tyres, acceleration squats it back. Returns the front load fraction.
export function computeBrakingWeightTransfer(state, input) {
  const target = 0.5 + input.brake * 0.16 - input.throttle * 0.07;
  state.weightFront += (target - state.weightFront) * 0.12;
  return state.weightFront;
}

function surfaceAt(spline, state) {
  const half = spline.spec.roadHalfWidth;
  const a = Math.abs(state.lateral);
  if (a <= half) return 'asphalt';
  if (a <= half + 1.1) return 'curb';
  if (a <= half + 4.2) return 'gravel';
  return 'grass';
}

export function stepVehicle(state, input, dt, spline) {
  const spec = state.spec;
  state.lastInput = input;
  const frontLoad = computeBrakingWeightTransfer(state, input);

  // --- engine, gears, longitudinal force -------------------------------
  state.gear = bestGearForSpeed(spec, Math.abs(state.velForward));
  const rpmFromRoad = engineRpmForSpeed(spec, state.gear, Math.abs(state.velForward));
  const throttleLift = input.throttle > 0.05 ? 1 : 0.82;
  state.rpm += ((spec.idleRpm + rpmFromRoad * throttleLift) - state.rpm) * Math.min(1, dt * 7);
  state.rpm = Math.min(state.rpm, spec.maxRpm * 1.02);

  const torque = spec.torqueAt(state.rpm) / spec.torqueAt(spec.maxRpm * 0.62);
  // The brake pedal wins over the throttle: holding both (easy to do
  // on touch pedals) must still brake and reverse, never fight.
  let accel = (input.brake > 0 ? 0 : input.throttle) * (spec.engineForce / spec.mass) * Math.min(1.15, torque);
  if (state.boosting > 0) {
    accel *= 1.18;
    state.boosting = Math.max(0, state.boosting - dt);
  }
  const dragForce = spec.drag * state.velForward * Math.abs(state.velForward) * 0.0042;
  accel -= dragForce;
  accel -= state.velForward * 0.025; // rolling resistance
  // Reverse rolls to a stop on its own: without this, letting go of
  // the brake mid-reverse left the car rolling backwards for good.
  // Proportional drag alone tails off too slowly, so a constant
  // friction term joins in whenever the brake pedal is released.
  if (state.velForward < 0) {
    accel -= state.velForward * 0.55;
    if (input.brake === 0) accel += 1.5;
  }
  // Off-road drag: gravel bogs the car down, grass (the green beyond
  // the gravel) bogs it far more — but it always keeps crawling, so
  // leaving the road is a time loss, never a dead stop.
  const earlySurface = surfaceAt(spline, state);
  if (earlySurface === 'gravel') accel -= state.velForward * 0.3;
  if (earlySurface === 'grass') accel -= state.velForward * 0.7;

  if (input.brake > 0) {
    if (state.velForward > 0.4) {
      // A handbrake drift slides more than it stops: full brake
      // force while drifting anchored the car to a standstill.
      accel -= input.brake * spec.brakeDecel * (state.drifting ? 0.45 : 1);
    } else {
      accel -= input.brake * 4.6; // reverse crawl
      if (state.velForward < -6) accel += 4.6;
    }
  }
  state.velForward += accel * dt;
  const topSpeed = spec.topSpeed * (state.slipstream ? 1.045 : 1) * (state.boosting > 0 ? 1.1 : 1);
  if (state.velForward > topSpeed) state.velForward = topSpeed;

  // --- steering, understeer, drift -------------------------------------
  // The velocity is carried in world space across the heading change,
  // so rotating the nose faster than the velocity can follow is what
  // creates slide; grip then bleeds the lateral part away.
  const speed = Math.abs(state.velForward);
  const surface = surfaceAt(spline, state);
  state.surface = surface;
  const gripBase = SURFACE_GRIP[surface] * spec.cornerGrip;
  // Load helps until the front tyres saturate; too much speed for the
  // demanded turn bleeds into understeer.
  const loadGrip = 0.82 + frontLoad * 0.5;
  const wantDrift = input.drift && speed > 9 && input.steer !== 0;
  if (wantDrift && !state.drifting) state.drifting = true;
  if (state.drifting && (!input.drift || speed < 6)) state.drifting = false;

  const worldVx = Math.sin(state.heading) * state.velForward + Math.cos(state.heading) * state.velLateral;
  const worldVz = Math.cos(state.heading) * state.velForward - Math.sin(state.heading) * state.velLateral;

  const turnRadius = 11 + speed * 0.52;
  let yawRate = input.steer * (speed / turnRadius) * (state.drifting ? 1.3 : 1);
  const lateralAccel = Math.abs(yawRate) * speed;
  const lateralCapacity = 15.0 * gripBase * loadGrip * (state.drifting ? 0.94 : 1);
  const understeer = lateralAccel > lateralCapacity
    ? Math.max(0.3, lateralCapacity / lateralAccel)
    : 1;
  state.understeer = understeer;
  yawRate *= understeer;
  state.heading += yawRate * dt * Math.sign(state.velForward || 1);
  state.steerVisual += (input.steer - state.steerVisual) * Math.min(1, dt * 10);

  const sinH2 = Math.sin(state.heading);
  const cosH2 = Math.cos(state.heading);
  state.velForward = sinH2 * worldVx + cosH2 * worldVz;
  state.velLateral = cosH2 * worldVx - sinH2 * worldVz;

  // Grip kills lateral velocity; drifting and gravel kill it slower.
  const lateralBleed = state.drifting
    ? 2.1 * gripBase
    : 8.5 * gripBase * loadGrip;
  state.velLateral -= state.velLateral * Math.min(1, lateralBleed * dt);
  if (state.drifting) {
    state.velLateral += -input.steer * speed * 0.34 * dt * 3.2;
    state.driftAngle = Math.atan2(state.velLateral, Math.max(4, speed));
  } else {
    state.driftAngle *= Math.max(0, 1 - dt * 6);
  }

  // --- drift charge / boost --------------------------------------------
  const driftDeg = Math.abs(state.driftAngle) * (180 / Math.PI);
  if (state.drifting && driftDeg > 10 && driftDeg < 38 && speed > 12) {
    state.boostCharge = Math.min(1, state.boostCharge + dt * 0.34 * spec.driftEase);
  }
  if (input.boost && state.boostCharge > 0.35 && speed > 8) {
    state.boosting = 1.15;
    state.boostCharge = Math.max(0, state.boostCharge - 0.55);
  }

  // --- integrate in world space -----------------------------------------
  const sinH = Math.sin(state.heading);
  const cosH = Math.cos(state.heading);
  const vx = sinH * state.velForward + cosH * state.velLateral;
  const vz = cosH * state.velForward - sinH * state.velLateral;
  state.x += vx * dt;
  state.z += vz * dt;
  state.wheelSpin += (state.velForward / spec.wheelRadius) * dt;

  // --- spline progress, surface, barrier --------------------------------
  const near = spline.nearest(state.x, state.z, state.dist);
  const unwrapped = spline.wrapDistance(near.distance);
  let delta = unwrapped - spline.wrapDistance(state.dist);
  if (delta > spline.length / 2) delta -= spline.length;
  if (delta < -spline.length / 2) delta += spline.length;
  state.dist += delta;
  state.lateral = near.lateral;
  state.y = near.frame.pos.y;
  state.offRoad = surface !== 'asphalt';

  const barrier = spline.spec.roadHalfWidth + 9;
  if (Math.abs(state.lateral) > barrier) {
    // Guardrail: push back onto the gravel edge and scrub speed.
    const frame = near.frame;
    const excess = Math.abs(state.lateral) - barrier;
    const sign = Math.sign(state.lateral);
    state.x -= frame.left.x * excess * sign;
    state.z -= frame.left.z * excess * sign;
    // Bounce off and push away from the rail so a wedged car does not
    // sit grinding against it frame after frame. Reversing away from
    // the rail stays free, or a wedged car can never back out.
    state.velLateral = -sign * (Math.abs(state.velLateral) * 0.25 + 0.9);
    // Ease the nose toward the direction of travel along the rail,
    // so a car that hits the wall slides along it and lines up again
    // instead of staying wedged at an angle. Speed bleeds off (at a
    // time-based rate) only while the nose still points into the
    // rail; once lined up, the car slides along at speed.
    const tangentHeading = Math.atan2(frame.tangent.x, frame.tangent.z)
      + (state.velForward < -0.5 ? Math.PI : 0);
    let headingGap = tangentHeading - state.heading;
    while (headingGap > Math.PI) headingGap -= Math.PI * 2;
    while (headingGap < -Math.PI) headingGap += Math.PI * 2;
    state.heading += headingGap * (1 - Math.exp(-dt * 2.2));
    if (state.velForward > 0 && Math.abs(headingGap) > 0.35) {
      state.velForward *= Math.exp(-dt * 1.4);
    }
    state.railHit = 1;
  } else {
    state.railHit = Math.max(0, (state.railHit || 0) - dt * 3);
  }

  // Stuck detection for the recovery assist: barely moving while a
  // pedal is down. The window is generous because a car nosed into
  // the rail keeps twitching over a strict speed threshold.
  if (Math.abs(state.velForward) < 1.1 && (input.throttle > 0.3 || input.brake > 0)) {
    state.stuckTime += dt;
  } else {
    state.stuckTime = 0;
  }
  return state;
}

// Slipstream: sitting in the pocket 4–26 m behind another car inside a
// 2.2 m corridor cuts drag and adds a gentle tow.
export function detectSlipstream(state, others) {
  state.slipstream = false;
  const sinH = Math.sin(state.heading);
  const cosH = Math.cos(state.heading);
  for (const other of others) {
    if (other === state) continue;
    const dx = other.x - state.x;
    const dz = other.z - state.z;
    const ahead = dx * sinH + dz * cosH;
    if (ahead < 4 || ahead > 26) continue;
    const side = dx * cosH - dz * sinH;
    if (Math.abs(side) > 2.2) continue;
    state.slipstream = true;
    state.velForward += 2.4 * 0.016;
    return true;
  }
  return false;
}

// Soft circle collision between two cars: separate along the contact
// normal and trade a little forward speed for a spark-worthy jolt.
// Strictness is a taste call, so the numbers live in config/tuning.js.
export function resolveCarCollision(a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const distSq = dx * dx + dz * dz;
  const minDist = TUNING.contactDistance;
  if (distSq > minDist * minDist || distSq === 0) return false;
  const dist = Math.sqrt(distSq);
  const nx = dx / dist;
  const nz = dz / dist;
  const push = (minDist - dist) / 2;
  a.x -= nx * push;
  a.z -= nz * push;
  b.x += nx * push;
  b.z += nz * push;
  // Shove both cars apart along the world-space normal, converting
  // through each car's own frame so the lateral axis stays honest.
  for (const [car, sign] of [[a, -1], [b, 1]]) {
    const sinH = Math.sin(car.heading);
    const cosH = Math.cos(car.heading);
    let vx = sinH * car.velForward + cosH * car.velLateral + nx * sign * TUNING.contactShove;
    let vz = cosH * car.velForward - sinH * car.velLateral + nz * sign * TUNING.contactShove;
    car.velForward = sinH * vx + cosH * vz;
    car.velLateral = cosH * vx - sinH * vz;
    car.velForward *= TUNING.contactSpeedKeep;
  }
  a.contactHit = 1;
  b.contactHit = 1;
  return true;
}

// Recovery assist: place the car back on the racing surface, pointing
// along the track, at a crawl. Used after the stuck timer expires.
export function resetCarToTrack(state, spline) {
  const frame = spline.frameAtDistance(state.dist);
  state.x = frame.pos.x;
  state.z = frame.pos.z;
  state.y = frame.pos.y;
  state.heading = Math.atan2(frame.tangent.x, frame.tangent.z);
  state.velForward = 4;
  state.velLateral = 0;
  state.drifting = false;
  state.driftAngle = 0;
  state.stuckTime = 0;
  state.lateral = 0;
}
