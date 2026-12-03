// SOLSTICE GP — circuit catalogue.
// Each track is a closed loop of control points (x, z) with a height per
// point. The spline module turns these into a smooth drivable ribbon.
// Themes carry every colour/lighting decision so the scene builder never
// hard-codes a palette.

export const SURFACE_GRIP = {
  asphalt: 1.0,
  curb: 0.95,
  gravel: 0.65,
  grass: 0.55,
};

export const TRACK_SPECS = [
  {
    id: 'azure-cliff',
    name: 'Azure Cliff Circuit',
    subtitle: 'Cliffs · lighthouse hairpin',
    theme: 'coast',
    roadHalfWidth: 7.5,
    points: [
      [0, -160], [70, -158], [130, -140], [168, -96], [172, -40],
      [140, 6], [96, 20], [88, 66], [118, 104], [104, 148],
      [52, 164], [-6, 150], [-38, 108], [-30, 58], [-66, 22],
      [-118, 30], [-152, -6], [-156, -66], [-120, -118], [-62, -146],
    ],
    heights: [
      0, 0, 1, 3, 5, 7, 8, 8, 6, 4,
      2, 1, 2, 4, 6, 7, 6, 4, 2, 0,
    ],
    sky: { top: 0x2f6fd0, horizon: 0xbfe3f2, fog: 0xcfe8f4, sun: 0xfff2d8 },
    sunAngle: [-0.45, 0.8, 0.35],
    scenery: 'coast',
  },
  {
    id: 'crimson-pass',
    name: 'Crimson Pass',
    subtitle: 'Alpine pass · tunnel · dusk',
    theme: 'pass',
    roadHalfWidth: 6.8,
    points: [
      [0, -150], [64, -138], [104, -104], [108, -56], [76, -22],
      [84, 26], [122, 54], [110, 102], [62, 118], [30, 84],
      [34, 36], [2, 6], [-38, 26], [-74, 8], [-72, -40],
      [-108, -70], [-140, -104], [-104, -140], [-52, -152],
    ],
    heights: [
      6, 9, 13, 17, 20, 22, 21, 17, 12, 9,
      10, 12, 11, 13, 15, 13, 10, 7, 6,
    ],
    sky: { top: 0x3a3f6e, horizon: 0xf2a65e, fog: 0xe8a06a, sun: 0xffb36b },
    sunAngle: [-0.85, 0.32, -0.4],
    scenery: 'pass',
  },
  {
    id: 'neon-docks',
    name: 'Neon Docks Speedway',
    subtitle: 'Night port · container chicane',
    theme: 'docks',
    roadHalfWidth: 7.2,
    points: [
      [0, -150], [72, -146], [128, -118], [142, -64], [110, -22],
      [118, 30], [150, 74], [128, 122], [76, 142], [30, 108],
      [-8, 128], [-58, 142], [-108, 118], [-128, 66], [-96, 26],
      [-104, -28], [-140, -70], [-128, -118], [-70, -142],
    ],
    heights: [
      0, 0, 1, 1, 0, 0, 1, 1, 0, 0,
      0, 1, 1, 0, 0, 0, 1, 1, 0,
    ],
    sky: { top: 0x060a1c, horizon: 0x14324a, fog: 0x0a1626, sun: 0xbfd8ff },
    sunAngle: [0.3, 0.55, -0.6],
    scenery: 'docks',
  },
  {
    id: 'amber-canyon',
    name: 'Amber Canyon',
    subtitle: 'Desert canyon · sunset run',
    theme: 'canyon',
    roadHalfWidth: 7.4,
    points: [
      [0, -165], [75, -160], [135, -128], [158, -72], [128, -30],
      [138, 28], [105, 72], [120, 116], [66, 152], [8, 138],
      [-30, 158], [-78, 132], [-88, 84], [-126, 54], [-168, 70],
      [-176, 22], [-146, -30], [-158, -84], [-112, -128], [-55, -152],
    ],
    heights: [
      2, 2, 3, 4, 5, 4, 3, 2, 3, 4,
      5, 6, 5, 4, 3, 2, 2, 3, 3, 2,
    ],
    sky: { top: 0x4a2a6e, horizon: 0xff9a3c, fog: 0xe89058, sun: 0xffc98a },
    sunAngle: [-0.7, 0.28, 0.45],
    scenery: 'canyon',
  },
];

export function trackSpecById(id) {
  return TRACK_SPECS.find((spec) => spec.id === id) || TRACK_SPECS[0];
}
