// SOLSTICE GP — car catalogue.
// Four original machines, each with a silhouette the player can recognise
// from across the track and a distinct handling personality. Ratings in the
// design sheet (top speed / acceleration / cornering / drift, out of 5) are
// translated here into physical numbers the physics step consumes.

export const CAR_SPECS = [
  {
    id: 'aurelia-gt4',
    name: 'Aurelia GT-4',
    silhouette: 'gt-coupe',
    bodyColor: 0xd8402a,
    accentColor: 0x1c1e24,
    ratings: { topSpeed: 4, acceleration: 4, cornering: 4, drift: 5 },
    topSpeedMs: 63,
    engineForce: 15.5,
    brakeForce: 26,
    grip: 9.2,
    driftGrip: 3.4,
    driftChargeRate: 0.62,
    turnRate: 1.62,
    drag: 0.0038,
    engineTone: 1.0,
    description: 'Balanced GT coupe. Wide fenders, big rear wing, forgiving drift.',
  },
  {
    id: 'vortex-f09',
    name: 'Vortex F-09',
    silhouette: 'open-wheel',
    bodyColor: 0x2456d8,
    accentColor: 0xf2f4f8,
    ratings: { topSpeed: 4, acceleration: 4, cornering: 5, drift: 3 },
    topSpeedMs: 64,
    engineForce: 15.0,
    brakeForce: 30,
    grip: 11.4,
    driftGrip: 4.6,
    driftChargeRate: 0.4,
    turnRate: 1.86,
    drag: 0.0042,
    engineTone: 1.35,
    description: 'Exposed open wheels and the strongest brakes on the grid.',
  },
  {
    id: 'kestrel-b86',
    name: 'Kestrel B-86',
    silhouette: 'wedge-hatch',
    bodyColor: 0xf2b21a,
    accentColor: 0x2a2c30,
    ratings: { topSpeed: 3, acceleration: 5, cornering: 4, drift: 5 },
    topSpeedMs: 58,
    engineForce: 18.5,
    brakeForce: 25,
    grip: 9.8,
    driftGrip: 3.1,
    driftChargeRate: 0.7,
    turnRate: 1.78,
    drag: 0.0046,
    engineTone: 1.12,
    description: 'Angular eighties wedge hatch. Violent launch, loves hairpins.',
  },
  {
    id: 'obsidian-lmx',
    name: 'Obsidian LM-X',
    silhouette: 'prototype',
    bodyColor: 0xe9e6df,
    accentColor: 0x0f8a5f,
    ratings: { topSpeed: 5, acceleration: 3, cornering: 4, drift: 3 },
    topSpeedMs: 69,
    engineForce: 13.8,
    brakeForce: 24,
    grip: 10.2,
    driftGrip: 4.2,
    driftChargeRate: 0.36,
    turnRate: 1.58,
    drag: 0.0031,
    engineTone: 0.88,
    description: 'Low prototype with a shark fin. Built for slipstream top speed.',
  },
];

export function getCarSpec(id) {
  return CAR_SPECS.find((car) => car.id === id) ?? CAR_SPECS[0];
}

// Six automatic gears. Each gear owns an rpm band; the physics step reports
// speed and this table turns it into rpm, gear number and shift events.
export const GEAR_RATIOS = [0, 3.4, 2.5, 1.95, 1.58, 1.3, 1.08];
export const REDLINE_RPM = 8200;
export const IDLE_RPM = 1100;

export function computeGearAndRpm(speedMs, spec) {
  const kmh = Math.abs(speedMs) * 3.6;
  const gearTopKmh = [0, 62, 96, 132, 168, 208, 262];
  let gear = 1;
  while (gear < 6 && kmh > gearTopKmh[gear]) gear += 1;
  const floor = gear === 1 ? 0 : gearTopKmh[gear - 1];
  const span = Math.max(1, gearTopKmh[gear] - floor);
  const frac = Math.min(1, Math.max(0, (kmh - floor) / span));
  const rpm = IDLE_RPM + frac * (REDLINE_RPM - IDLE_RPM) * (spec ? 0.96 + spec.engineTone * 0.04 : 1);
  return { gear, rpm: Math.round(rpm), frac };
}

export function torqueCurve(rpm) {
  // Bell-shaped torque: weak at idle, strongest mid-range, fading at redline.
  const x = (rpm - IDLE_RPM) / (REDLINE_RPM - IDLE_RPM);
  return 0.45 + 0.75 * Math.sin(Math.min(1, Math.max(0, x)) * Math.PI * 0.82);
}
