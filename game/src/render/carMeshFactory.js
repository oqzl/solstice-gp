// SOLSTICE GP — car mesh factory.
// Four silhouettes built from primitives, distinct enough to read at a
// glance in a screenshot: GT coupe with a big wing, open-wheel formula
// car, wedge hatch, and a low endurance prototype with a shark fin.

import * as THREE from 'three';

function mat(color, roughness = 0.42, metalness = 0.25) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function box(w, h, d, color, x, y, z, roughness) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, roughness));
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

function wheel(radius, width, x, y, z) {
  // Three nested levels, one job each: the outer group steers
  // (rotation.y), the middle group spins (rotation.x), and the
  // cylinder itself is laid sideways (rotation.z). Setting spin and
  // steer on the same mesh that carries the sideways rotation mixes
  // the axes and the wheel tumbles instead of rolling.
  const steer = new THREE.Group();
  steer.position.set(x, y, z);
  const spin = new THREE.Group();
  const geo = new THREE.CylinderGeometry(radius, radius, width, 14);
  const mesh = new THREE.Mesh(geo, mat(0x121316, 0.9, 0));
  mesh.rotation.z = Math.PI / 2;
  mesh.castShadow = true;
  spin.add(mesh);
  steer.add(spin);
  steer.userData.spin = spin;
  return steer;
}

const TRIM = 0x2b2d33; // cockpit interior trim (lit enough to read as a surface)
const SEAT = 0x33363d; // seat shell

// Interior pieces sit in the body's own shadow, where the
// standard material drops to black no matter the albedo. A
// small emissive lift keeps them reading as dark surfaces.
function tub(w, h, d, x, y, z) {
  const mesh = box(w, h, d, TRIM, x, y, z, 0.9);
  mesh.material.emissive = new THREE.Color(0x141519);
  return mesh;
}

function buildGtCoupe(spec, paint, accent) {
  const g = new THREE.Group();
  g.add(box(1.86, 0.34, 4.3, paint, 0, 0.42, 0)); // lower body
  // The cabin deck is built AROUND a cockpit opening (x ±0.45,
  // z -0.85..0.62) instead of as one solid slab: from the
  // driver's seat the old slab filled the whole lower frame and
  // buried the steering wheel. Inside the opening: floor, seat
  // and a dashboard panel.
  g.add(box(0.4, 0.3, 2.1, paint, -0.65, 0.72, -0.25)); // deck sides
  g.add(box(0.4, 0.3, 2.1, paint, 0.65, 0.72, -0.25));
  g.add(box(0.9, 0.3, 0.18, paint, 0, 0.72, 0.71)); // dash block
  g.add(box(0.9, 0.3, 0.45, paint, 0, 0.72, -1.075)); // rear deck
  // The dash face is a sloped panel, not a vertical wall: a
  // vertical face turned away from the sun renders as a black
  // void, a sloped one catches the sky.
  const gtDash = tub(0.88, 0.3, 0.03, 0, 0.75, 0.6);
  gtDash.rotation.x = -0.5;
  g.add(gtDash);
  g.add(tub(0.9, 0.03, 1.47, 0, 0.6, -0.115)); // cockpit floor
  g.add(box(0.52, 0.1, 0.5, SEAT, 0, 0.66, -0.45)); // seat cushion
  const seatBack = box(0.52, 0.34, 0.1, SEAT, 0, 0.85, -0.7);
  seatBack.rotation.x = -0.12;
  g.add(seatBack);
  const glasshouse = box(1.5, 0.26, 1.15, accent, 0, 0.92, -0.3, 0.2);
  glasshouse.userData.roofPart = true; // hidden in driver view: the camera sits under it
  g.add(glasshouse);
  g.add(box(1.98, 0.1, 0.5, accent, 0, 0.5, 2.05)); // front splitter lip
  g.add(box(2.0, 0.08, 0.42, accent, 0, 1.06, -2.02)); // GT wing blade
  g.add(box(0.09, 0.34, 0.3, accent, -0.8, 0.86, -2.0));
  g.add(box(0.09, 0.34, 0.3, accent, 0.8, 0.86, -2.0));
  g.add(box(0.16, 0.12, 0.3, 0x888d94, -0.45, 0.34, -2.18, 0.3)); // twin exhausts
  g.add(box(0.16, 0.12, 0.3, 0x888d94, 0.45, 0.34, -2.18, 0.3));
  return g;
}

function buildOpenWheel(spec, paint, accent) {
  const g = new THREE.Group();
  g.add(box(0.62, 0.3, 3.6, paint, 0, 0.44, 0.2)); // slim nose/body spine
  g.add(box(0.28, 0.16, 1.5, paint, 0, 0.4, 2.2)); // nose cone
  g.add(box(1.9, 0.07, 0.5, accent, 0, 0.28, 2.55)); // front wing
  g.add(box(1.35, 0.07, 0.45, accent, 0, 0.98, -1.95)); // rear wing
  g.add(box(0.08, 0.4, 0.3, accent, -0.55, 0.74, -1.95));
  g.add(box(0.08, 0.4, 0.3, accent, 0.55, 0.74, -1.95));
  g.add(box(0.9, 0.42, 1.5, paint, 0, 0.62, -0.9)); // sidepod mass
  g.add(box(0.7, 0.3, 0.7, accent, 0, 0.86, -0.35, 0.2)); // cockpit rim
  // The driver, visible in every outside view: torso in the
  // cockpit and a helmet above the rim line.
  g.add(box(0.44, 0.42, 0.24, TRIM, 0, 0.95, -0.55)); // torso
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10), mat(0xf2f4f6, 0.35, 0.1));
  helmet.position.set(0, 1.24, -0.55);
  helmet.castShadow = true;
  g.add(helmet);
  g.add(box(0.24, 0.05, 0.02, 0x17181c, 0, 1.24, -0.4)); // visor
  return g;
}

function buildWedgeHatch(spec, paint, accent) {
  const g = new THREE.Group();
  // The body slab is built in sections around a cockpit opening
  // (x ±0.44, z -0.85..0.65) — as one solid slab it filled the
  // driver's whole lower frame. Floor, seat and dash inside.
  g.add(box(1.8, 0.52, 1.35, paint, 0, 0.5, 1.325)); // front section
  g.add(box(1.8, 0.52, 1.15, paint, 0, 0.5, -1.425)); // rear section
  g.add(box(0.46, 0.52, 1.5, paint, -0.67, 0.5, -0.1)); // sides
  g.add(box(0.46, 0.52, 1.5, paint, 0.67, 0.5, -0.1));
  g.add(tub(0.88, 0.03, 1.5, 0, 0.765, -0.1)); // cockpit floor
  const wedgeDash = tub(0.88, 0.2, 0.03, 0, 0.8, 0.6);
  wedgeDash.rotation.x = -0.5; // sloped, catches the sky (see GT)
  g.add(wedgeDash);
  g.add(box(0.52, 0.1, 0.5, SEAT, 0, 0.83, -0.45)); // seat cushion
  g.add(box(0.52, 0.22, 0.1, SEAT, 0, 0.89, -0.72)); // seat back
  const nose = box(1.78, 0.24, 1.1, paint, 0, 0.34, 1.85);
  nose.rotation.x = 0.16;
  g.add(nose);
  const glassWedge = box(1.55, 0.3, 1.5, accent, 0, 0.86, -0.55, 0.2);
  glassWedge.userData.roofPart = true;
  g.add(glassWedge);
  const scoop = box(0.8, 0.16, 0.6, accent, 0, 1.06, 0.45);
  scoop.userData.roofPart = true;
  g.add(scoop);
  g.add(box(1.84, 0.07, 0.34, accent, 0, 0.94, -2.0)); // hatch spoiler
  for (let i = 0; i < 4; i += 1) {
    const fog = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.09, 0.06, 10),
      new THREE.MeshBasicMaterial({ color: 0xfff3b0 }),
    );
    fog.rotation.x = Math.PI / 2;
    fog.position.set(-0.54 + (i % 2) * 0.36 + Math.floor(i / 2) * 0.72 - 0.36, 0.42, 2.32);
    g.add(fog);
  }
  return g;
}

function buildLmPrototype(spec, paint, accent) {
  const g = new THREE.Group();
  // The low slab is built in sections around a cockpit opening
  // (x ±0.46, z -0.70..0.75) under the canopy, with floor, seat
  // and a low dash inside — as one solid slab it was a tabletop
  // under the driver's eyes.
  g.add(box(1.9, 0.3, 1.5, paint, 0, 0.36, 1.5)); // front section
  g.add(box(1.9, 0.3, 1.55, paint, 0, 0.36, -1.475)); // rear section
  g.add(box(0.49, 0.3, 1.45, paint, -0.705, 0.36, 0.025)); // sides
  g.add(box(0.49, 0.3, 1.45, paint, 0.705, 0.36, 0.025));
  g.add(tub(0.92, 0.03, 1.45, 0, 0.515, 0.025)); // cockpit floor
  const lmDash = tub(0.92, 0.16, 0.03, 0, 0.6, 0.7);
  lmDash.rotation.x = -0.5; // sloped, catches the sky (see GT)
  g.add(lmDash);
  g.add(box(0.54, 0.09, 0.48, SEAT, 0, 0.575, -0.38)); // seat cushion
  g.add(box(0.54, 0.2, 0.1, SEAT, 0, 0.66, -0.62)); // seat back
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.78, 16, 12), mat(accent, 0.15, 0.4));
  canopy.scale.set(0.95, 0.5, 1.7);
  canopy.position.set(0, 0.58, 0.35);
  canopy.castShadow = true;
  canopy.userData.roofPart = true; // the dome is the ceiling from the driver's seat
  g.add(canopy);
  const fin = box(0.07, 0.55, 1.5, accent, 0, 0.82, -1.15);
  g.add(fin); // shark fin
  g.add(box(1.96, 0.08, 0.5, accent, 0, 0.24, -2.2)); // diffuser
  g.add(box(1.7, 0.06, 0.4, paint, 0, 0.9, -2.05)); // rear wing
  g.add(box(0.08, 0.3, 0.3, accent, -0.7, 0.68, -2.05));
  g.add(box(0.08, 0.3, 0.3, accent, 0.7, 0.68, -2.05));
  return g;
}

const BUILDERS = {
  gt: buildGtCoupe,
  open: buildOpenWheel,
  wedge: buildWedgeHatch,
  lm: buildLmPrototype,
};

export function buildCarMesh(spec) {
  const group = new THREE.Group();
  const paint = spec.color;
  const accent = spec.accent;
  const body = BUILDERS[spec.silhouette](spec, paint, accent);
  group.add(body);
  group.userData.roofParts = body.children.filter((c) => c.userData.roofPart);

  // Wheels: exposed on the formula car, tucked on the others — in both
  // cases separate meshes so they can spin and the fronts can steer.
  const open = spec.silhouette === 'open';
  const wheelY = spec.wheelRadius;
  const spreadX = open ? 0.98 : 0.86;
  const wheels = [];
  const positions = [
    [-spreadX, wheelY, 1.42, true], [spreadX, wheelY, 1.42, true],
    [-spreadX, wheelY, -1.42, false], [spreadX, wheelY, -1.42, false],
  ];
  for (const [x, y, z, front] of positions) {
    const w = wheel(spec.wheelRadius, open ? 0.34 : 0.3, x, y, z);
    w.userData.front = front;
    group.add(w);
    wheels.push(w);
  }

  // Brake lights: two emissive bars that flare under braking.
  const brakeMat = new THREE.MeshBasicMaterial({ color: 0x550f0a });
  const brakeLights = [];
  for (const side of [-0.55, 0.55]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.05), brakeMat.clone());
    lamp.position.set(side, 0.56, -2.16);
    group.add(lamp);
    brakeLights.push(lamp);
  }
  // Headlights for the night circuit.
  const headMat = new THREE.MeshBasicMaterial({ color: 0x444433 });
  for (const side of [-0.55, 0.55]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.09, 0.05), headMat.clone());
    lamp.position.set(side, 0.5, 2.16);
    group.add(lamp);
  }

  // Boost flame: a cone that appears at the exhaust while boosting.
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.17, 1.15, 10),
    new THREE.MeshBasicMaterial({
      color: 0x7ec8ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false,
    }),
  );
  flame.rotation.x = -Math.PI / 2;
  flame.position.set(0, 0.36, -2.6);
  flame.visible = false;
  group.add(flame);

  // Livery: number roundels drawn on a canvas — the number comes
  // from the model name (GT-4 wears 4, F-09 wears 9, B-86 wears 86,
  // LM-X wears 10, X being ten) — on both doors and the roof, a
  // rear-wing roundel on the formula car, and nose stripes where a
  // silhouette has a flat deck to carry them. Anchors per silhouette.
  const numberCanvas = document.createElement('canvas');
  numberCanvas.width = 256;
  numberCanvas.height = 256;
  const nctx = numberCanvas.getContext('2d');
  nctx.beginPath();
  nctx.arc(128, 128, 122, 0, Math.PI * 2);
  nctx.fillStyle = '#f4f1e8';
  nctx.fill();
  nctx.lineWidth = 10;
  nctx.strokeStyle = '#1c1e24';
  nctx.stroke();
  nctx.fillStyle = '#1c1e24';
  nctx.font = `900 ${spec.number >= 10 ? 128 : 158}px system-ui, sans-serif`;
  nctx.textAlign = 'center';
  nctx.textBaseline = 'middle';
  nctx.fillText(String(spec.number), 128, 136);
  const numberTex = new THREE.CanvasTexture(numberCanvas);
  numberTex.anisotropy = 4;
  const roundel = (r) => new THREE.Mesh(
    new THREE.CircleGeometry(r, 28),
    new THREE.MeshBasicMaterial({ map: numberTex, transparent: true }),
  );
  const DECO = {
    gt: { door: [0.94, 0.45, 0.2, 0.3], roof: [1.06, -0.3, 0.34], stripes: [0.6, 1.45, 1.3, 0.11] },
    open: { door: [0.47, 0.62, -0.9, 0.26], wing: true, spine: true },
    wedge: { door: [0.91, 0.5, 0.1, 0.3], roof: [1.02, -0.55, 0.3] },
    lm: { door: [0.96, 0.36, 0.3, 0.3], roof: [0.52, 1.5, 0.34], stripes: [0.52, 1.5, 1.2, 0.45] },
  };
  const deco = DECO[spec.silhouette];
  if (deco) {
    for (const side of [-1, 1]) {
      const disc = roundel(deco.door[3]);
      disc.position.set(side * deco.door[0], deco.door[1], deco.door[2]);
      disc.rotation.y = side * Math.PI / 2;
      group.add(disc);
    }
    if (deco.roof) {
      const disc = roundel(deco.roof[2]);
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(0, deco.roof[0], deco.roof[1]);
      // The LM disc sits on the nose, in plain sight from the seat;
      // the others sit on the roof and hide with it in driver view.
      if (spec.silhouette !== 'lm') group.userData.roofParts.push(disc);
      group.add(disc);
    }
    if (deco.wing) {
      const disc = roundel(0.3);
      disc.position.set(0, 0.98, -2.19);
      disc.rotation.y = Math.PI;
      group.add(disc);
    }
    if (deco.stripes) {
      const [sy, sz, len, gap] = deco.stripes;
      for (const side of [-1, 1]) {
        group.add(box(0.15, 0.016, len, 0xf4f1e8, side * gap, sy, sz, 0.5));
      }
    }
    if (deco.spine) {
      group.add(box(0.2, 0.016, 3.2, 0xf4f1e8, 0, 0.6, 0.2, 0.5));
    }
  }

  // Steering wheel for the driver's view: a tilted rim on a short
  // column, placed so only its top half rises into the frame from
  // the cockpit camera. Hidden in every other view — it is posed
  // (turning with the steering) but only the player car's is ever
  // switched on, by the main loop when the driver camera is active.
  // The hub sits ahead of the dashboard in this silhouette's
  // cockpit, a fixed drop below the driver's eye line, so the
  // rim's top arc stays under the sight line and the column
  // lands on the dash.
  // The wheel sits LOW — its hub a long drop under the eye
  // line, top arc near the dash line — and forward with the
  // driver's forward viewpoint, on a long column to the dash.
  const WHEEL = {
    gt: { y: 0.72, z: 1.18 },
    open: { y: 0.64, z: 1.26 },
    wedge: { y: 0.78, z: 1.15 },
    lm: { y: 0.66, z: 1.1 },
  }[spec.silhouette] ?? { y: spec.eyeY - 0.32, z: 1.26 };
  const wheelTilt = new THREE.Group();
  wheelTilt.position.set(0, WHEEL.y, WHEEL.z);
  wheelTilt.rotation.x = -0.3;
  const wheelSpin = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.024, 10, 24), mat(0x17181c, 0.85, 0.05));
  rim.castShadow = true;
  wheelSpin.add(rim);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.05, 12), mat(0x23252b, 0.7, 0.1));
  hub.rotation.x = Math.PI / 2;
  wheelSpin.add(hub);
  // T-spokes: one bar across, one short bar dropping to the rim.
  const spokeH = box(0.27, 0.035, 0.028, 0x23252b, 0, 0, 0, 0.7);
  wheelSpin.add(spokeH);
  const spokeV = box(0.035, 0.14, 0.028, 0x23252b, 0, -0.065, 0, 0.7);
  wheelSpin.add(spokeV);
  wheelTilt.add(wheelSpin);
  // The column runs from the hub down-forward and lands on the
  // front deck, so the wheel is carried by the car.
  // The column runs from the hub FORWARD and down to the
  // bulkhead. Centred behind the hub it points at the driver
  // and renders as a thick post under the wheel.
  const column = box(0.045, 0.045, 0.44, 0x17181c, 0, WHEEL.y - 0.1, WHEEL.z + 0.1, 0.8);
  column.rotation.x = 0.42;
  column.castShadow = false; // its shadow reads as a black fin on pale bodywork
  // Side mirrors for the driver's view: a housing on a stalk at
  // each side of the cockpit, with a live mirror face. The faces
  // are plain planes here — the scene swaps in render-target
  // textures fed by real reflected cameras (see RaceScene), so
  // what they show is the world behind, geometrically true.
  const mirrorFaces = [];
  const mirrorGroups = [];
  // Mirrors sit on stalks at the front corners of the bodywork,
  // ahead of the cockpit: at the dash corners they fall outside
  // the camera's field of view entirely, ahead they stay in
  // frame at the edges (fender mirrors, like classic racers).
  const mirrorZ = { gt: 1.4, open: 1.47, wedge: 1.35, lm: 1.4 }[spec.silhouette] ?? 1.47;
  for (const side of [-1, 1]) {
    const mirrorGroup = new THREE.Group();
    mirrorGroup.position.set(side * 0.66, spec.eyeY - 0.04, mirrorZ);
    mirrorGroup.rotation.y = side * -0.32;
    const stalk = box(0.2, 0.03, 0.03, 0x17181c, side * -0.09, -0.1, -0.01, 0.7);
    stalk.rotation.z = side * -0.7;
    mirrorGroup.add(stalk);
    const housing = box(0.23, 0.115, 0.03, 0x17181c, 0, 0, 0, 0.85);
    mirrorGroup.add(housing);
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(0.205, 0.09),
      new THREE.MeshBasicMaterial({ color: 0x39434e }),
    );
    face.position.z = -0.021;
    face.rotation.y = Math.PI;
    mirrorGroup.add(face);
    mirrorFaces.push({ side, face });
    mirrorGroups.push(mirrorGroup);
  }

  // Wheel and column live under one assembly so the whole thing
  // hides outside the driver's view (a column floating on the nose
  // would show in the chase views).
  const wheelAssembly = new THREE.Group();
  wheelAssembly.add(wheelTilt);
  wheelAssembly.add(column);
  for (const mirrorGroup of mirrorGroups) wheelAssembly.add(mirrorGroup);
  wheelAssembly.visible = false;
  group.add(wheelAssembly);

  group.userData.wheels = wheels;
  group.userData.brakeLights = brakeLights;
  group.userData.flame = flame;
  group.userData.steeringWheel = wheelAssembly;
  group.userData.steeringWheelSpin = wheelSpin;
  group.userData.mirrors = mirrorFaces;
  return group;
}

// Place a car mesh from its physics state: position, heading (with the
// drift angle blended into the visual yaw), wheel spin and steer.
export function poseCarMesh(group, state) {
  group.position.set(state.x, state.y + 0.02, state.z);
  group.rotation.set(0, state.heading - state.driftAngle * 0.55, 0);
  const { wheels, brakeLights, flame } = group.userData;
  for (const w of wheels) {
    w.userData.spin.rotation.x = state.wheelSpin;
    if (w.userData.front) w.rotation.y = state.steerVisual * 0.42;
  }
  // The steering wheel turns with the same input, amplified to a
  // readable angle: counter-clockwise (from the driver's seat) when
  // the car turns left, matching the front wheels.
  if (group.userData.steeringWheelSpin) {
    group.userData.steeringWheelSpin.rotation.z = -state.steerVisual * 2.0;
  }
  const braking = state.lastInput && state.lastInput.brake > 0.08;
  for (const lamp of brakeLights) {
    lamp.material.color.setHex(braking ? 0xff2418 : 0x550f0a);
  }
  flame.visible = state.boosting > 0;
  if (flame.visible) {
    const flicker = 0.85 + Math.random() * 0.4;
    flame.scale.set(flicker, flicker, flicker);
  }
}
