// SOLSTICE GP — feel tuning knobs.
// The numbers a driver argues about live here, in one place, so a
// taste call ("contacts could be a touch stricter") is a one-line
// edit instead of a hunt through the physics.

export const TUNING = {
  // Car-to-car contact: two cars count as touching when their
  // centres come within this distance (metres). Cars are ~1.9 m
  // wide and ~4.5 m long, so a circle is always a compromise:
  // 2.1 was the forgiving original, 2.6 is the stricter current
  // setting. Lower it for arcade forgiveness, raise it towards
  // 3.0 for near-solid bodywork.
  contactDistance: 2.6,
  // How hard a contact shoves each car apart (m/s along the
  // contact normal), and how much forward speed survives it.
  contactShove: 1.1,
  contactSpeedKeep: 0.97,
};
