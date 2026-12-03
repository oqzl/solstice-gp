// SOLSTICE GP — machine catalogue.
// Four original cars with distinct silhouettes and driving characters.
// Performance is expressed in physical units (m/s, m/s^2, kg) plus a
// per-gear ratio table and a simple torque curve, so the physics module
// can stay data-driven.

export const GEAR_COUNT = 6;

function torqueCurve(peakTorque, peakRpm, maxRpm) {
  // Returns a function rpm -> torque multiplier in [0, 1].
  return (rpm) => {
    const t = Math.min(Math.max(rpm / maxRpm, 0), 1);
    const peak = peakRpm / maxRpm;
    const base = t < peak
      ? 0.55 + 0.45 * (t / peak)
      : 1 - 0.35 * ((t - peak) / (1 - peak));
    return Math.max(0.25, base) * peakTorque;
  };
}

export const CAR_SPECS = [
  {
    id: 'aurelia-gt4',
    name: 'Aurelia GT-4',
    number: 4,
    silhouette: 'gt',
    eyeY: 0.98, // driver's eye height: below the glasshouse top (1.05)
    tagline: 'Balanced GT coupe, happiest sideways.',
    color: 0xd8402a,
    accent: 0x1c1e24,
    mass: 1240,
    topSpeed: 68, // m/s  (~245 km/h)
    engineForce: 9800,
    brakeDecel: 8.6,
    cornerGrip: 1.02,
    driftEase: 1.25,
    drag: 0.32,
    idleRpm: 1100,
    maxRpm: 7600,
    shiftRpm: 7100,
    gearRatios: [3.1, 2.25, 1.72, 1.38, 1.14, 0.95],
    finalDrive: 3.6,
    wheelRadius: 0.34,
    torqueAt: torqueCurve(430, 4200, 7600),
    ratings: { speed: 4, accel: 4, corner: 4, drift: 5 },
  },
  {
    eyeY: 0.98, // open cockpit: eye just under the cockpit rim line (1.01)
    id: 'vortex-f09',
    name: 'Vortex F-09',
    number: 9,
    silhouette: 'open',
    tagline: 'Open-wheel. Brakes, fast corners.',
    color: 0x2456c8,
    accent: 0xf2f4f6,
    mass: 690,
    topSpeed: 66,
    engineForce: 7600,
    brakeDecel: 10.2,
    cornerGrip: 1.22,
    driftEase: 0.8,
    drag: 0.38,
    idleRpm: 2400,
    maxRpm: 11800,
    shiftRpm: 11200,
    gearRatios: [2.9, 2.2, 1.75, 1.45, 1.22, 1.04],
    finalDrive: 4.1,
    wheelRadius: 0.33,
    torqueAt: torqueCurve(290, 8200, 11800),
    ratings: { speed: 4, accel: 4, corner: 5, drift: 3 },
  },
  {
    eyeY: 0.94, // below the glass wedge top (1.01)
    id: 'kestrel-b86',
    name: 'Kestrel B-86',
    number: 86,
    silhouette: 'wedge',
    tagline: '80s wedge hatch. Violent launch.',
    color: 0xf2b41c,
    accent: 0x2a2c30,
    mass: 980,
    topSpeed: 61,
    engineForce: 8900,
    brakeDecel: 9.2,
    cornerGrip: 1.1,
    driftEase: 1.3,
    drag: 0.34,
    idleRpm: 1200,
    maxRpm: 8200,
    shiftRpm: 7700,
    gearRatios: [3.3, 2.4, 1.85, 1.5, 1.24, 1.03],
    finalDrive: 3.9,
    wheelRadius: 0.32,
    torqueAt: torqueCurve(380, 4600, 8200),
    ratings: { speed: 3, accel: 5, corner: 4, drift: 5 },
  },
  {
    eyeY: 0.9, // below the canopy dome top (0.97)
    id: 'obsidian-lmx',
    name: 'Obsidian LM-X',
    number: 10,
    silhouette: 'lm',
    tagline: 'Low prototype. Slipstream king.',
    color: 0xe8e6df,
    accent: 0x0f7a5c,
    mass: 890,
    topSpeed: 74,
    engineForce: 8400,
    brakeDecel: 8.9,
    cornerGrip: 1.08,
    driftEase: 0.85,
    drag: 0.26,
    idleRpm: 1500,
    maxRpm: 9400,
    shiftRpm: 8900,
    gearRatios: [2.95, 2.2, 1.7, 1.38, 1.15, 0.97],
    finalDrive: 3.4,
    wheelRadius: 0.35,
    torqueAt: torqueCurve(410, 5600, 9400),
    ratings: { speed: 5, accel: 3, corner: 4, drift: 3 },
  },
];

export function carSpecById(id) {
  return CAR_SPECS.find((spec) => spec.id === id) || CAR_SPECS[0];
}

// Wheel rpm for a ground speed, and the engine rpm that follows from it
// in a given gear. Used by the physics step to place the engine note.
export function engineRpmForSpeed(spec, gearIndex, speed) {
  const wheelRpm = (speed / spec.wheelRadius) * (60 / (2 * Math.PI));
  const ratio = spec.gearRatios[gearIndex] * spec.finalDrive;
  return wheelRpm * ratio;
}

// The gear whose ratio keeps the engine closest to its power band.
export function bestGearForSpeed(spec, speed) {
  let best = 0;
  let bestScore = Infinity;
  for (let g = 0; g < GEAR_COUNT; g += 1) {
    const rpm = engineRpmForSpeed(spec, g, Math.max(speed, 0.01));
    const score = Math.abs(rpm - spec.shiftRpm * 0.82) + (rpm > spec.maxRpm ? 100000 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = g;
    }
  }
  return best;
}
