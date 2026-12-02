// SOLSTICE GP — track catalogue.
// Three original circuits. Each is a closed loop of control points (x, z on
// the ground plane, y = elevation) that trackSpline.js smooths into a
// Catmull-Rom circuit. Point spacing and direction changes are deliberate:
// every circuit has one signature corner the screenshots are built around.

export const TRACK_SPECS = [
  {
    id: 'azure-cliff',
    name: 'Azure Cliff Circuit',
    shortName: 'AZURE CLIFF',
    theme: 'coast',
    laps: 3,
    roadHalfWidth: 6.2,
    skyColor: 0x79b5e8,
    fogColor: 0xa8cdea,
    groundColor: 0x4d8a4f,
    seaColor: 0x1d6fb8,
    sunColor: 0xfff2d8,
    sunIntensity: 1.25,
    ambient: 0.75,
    signatureCorner: 'Lighthouse Hairpin',
    controlPoints: [
      [0, 0, 0], [70, 0, -6], [138, 0, 4], [188, 0, 34], [206, 0, 84],
      [186, 4, 128], [142, 6, 138], [128, 6, 104], [148, 4, 66],
      [196, 2, 40], [248, 0, 58], [272, 0, 108], [258, 0, 162],
      [206, 0, 188], [146, 0, 172], [104, 0, 196], [52, 0, 182],
      [16, 0, 138], [-14, 0, 84], [-16, 0, 38],
    ],
  },
  {
    id: 'crimson-pass',
    name: 'Crimson Pass',
    shortName: 'CRIMSON PASS',
    theme: 'pass',
    laps: 3,
    roadHalfWidth: 5.8,
    skyColor: 0xe8905a,
    fogColor: 0xe8a878,
    groundColor: 0x6b5a48,
    seaColor: 0x3a6a8a,
    sunColor: 0xffc890,
    sunIntensity: 1.05,
    ambient: 0.55,
    signatureCorner: 'Triple Switchback',
    controlPoints: [
      [0, 0, 0], [64, 6, -14], [118, 16, -6], [152, 26, 28], [138, 34, 66],
      [96, 30, 78], [88, 20, 116], [124, 12, 148], [176, 10, 140],
      [208, 16, 104], [196, 24, 58], [228, 20, 18], [262, 10, 44],
      [268, 2, 98], [232, 0, 146], [176, -2, 168], [118, -2, 158],
      [66, -1, 178], [20, 0, 148], [-12, 0, 96], [-18, 0, 44],
    ],
  },
  {
    id: 'neon-docks',
    name: 'Neon Docks Speedway',
    shortName: 'NEON DOCKS',
    theme: 'docks',
    laps: 3,
    roadHalfWidth: 6.4,
    skyColor: 0x0c1226,
    fogColor: 0x141c38,
    groundColor: 0x23262e,
    seaColor: 0x0a2e4a,
    sunColor: 0xbfd4ff,
    sunIntensity: 0.5,
    ambient: 0.38,
    signatureCorner: 'Container Chicane',
    controlPoints: [
      [0, 0, 0], [72, 0, 0], [128, 0, 10], [150, 0, 48], [128, 0, 84],
      [152, 0, 118], [204, 0, 112], [232, 0, 76], [224, 0, 28],
      [262, 0, -6], [306, 0, 14], [318, 0, 62], [288, 0, 106],
      [232, 0, 118], [188, 0, 150], [132, 0, 142], [92, 0, 168],
      [40, 0, 156], [4, 0, 112], [-16, 0, 58],
    ],
  },
];

export function getTrackSpec(id) {
  return TRACK_SPECS.find((track) => track.id === id) ?? TRACK_SPECS[0];
}

// Surface grip multipliers, shared by physics (player + AI) and effects
// (gravel throws dust, curbs rumble). Asphalt is the reference surface.
export const SURFACE_GRIP = {
  asphalt: 1.0,
  curb: 0.95,
  gravel: 0.65,
  grass: 0.55,
};

export const RACE_LAPS_DEFAULT = 3;
export const GRID_SIZE = 6;
