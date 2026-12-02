// SOLSTICE GP — car meshes.
// Four silhouettes built from boxes and cylinders, distinct enough to name
// from a screenshot: GT coupe with a big wing, exposed open-wheeler, angular
// wedge hatch, low prototype with a shark fin. Wheels are separate meshes
// so they can spin and steer; brake lights brighten under braking.

import * as THREE from 'three';

function box(w, h, d, color, x, y, z, opts = {}) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshLambertMaterial({ color, transparent: Boolean(opts.opacity), opacity: opts.opacity ?? 1 }),
  );
  mesh.position.set(x, y, z);
  if (opts.ry) mesh.rotation.y = opts.ry;
  if (opts.rz) mesh.rotation.z = opts.rz;
  if (opts.rx) mesh.rotation.x = opts.rx;
  return mesh;
}

function makeWheel(radius, width) {
  const geo = new THREE.CylinderGeometry(radius, radius, width, 14);
  geo.rotateZ(Math.PI / 2);
  const wheel = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x141518 }));
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.45, radius * 0.45, width + 0.02, 10).rotateZ(Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0xb9bec8 }),
  );
  wheel.add(hub);
  return wheel;
}

// Returns { group, wheels:{fl,fr,rl,rr}, brakeLights, flame, setBrake }.
// Forward is +Z in car space; main.js aligns heading accordingly.
export function buildCarMesh(spec, opts = {}) {
  const group = new THREE.Group();
  const body = spec.bodyColor;
  const accent = spec.accentColor;
  const ghost = Boolean(opts.ghost);
  const opacity = ghost ? 0.38 : 1;
  const add = (mesh) => {
    if (ghost) {
      mesh.material = new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.35, depthWrite: false });
    }
    group.add(mesh);
    return mesh;
  };

  const wheels = {};
  const wheelPos = {
    fl: [-0.82, 0.34, 1.18], fr: [0.82, 0.34, 1.18],
    rl: [-0.82, 0.36, -1.22], rr: [0.82, 0.36, -1.22],
  };

  if (spec.silhouette === 'gt-coupe') {
    add(box(1.78, 0.42, 3.9, body, 0, 0.52, 0, { opacity }));
    add(box(1.62, 0.34, 1.7, body, 0, 0.86, -0.25, { opacity }));            // cabin
    add(box(1.5, 0.1, 0.7, 0x14161c, 0, 1.0, -0.3, { opacity }));            // glasshouse
    add(box(2.0, 0.09, 0.5, accent, 0, 1.06, -1.95, { opacity }));           // GT wing
    add(box(0.12, 0.34, 0.12, accent, -0.7, 0.86, -1.9, { opacity }));
    add(box(0.12, 0.34, 0.12, accent, 0.7, 0.86, -1.9, { opacity }));
    add(box(1.8, 0.2, 0.5, accent, 0, 0.34, 1.95, { opacity }));             // splitter
    add(box(0.16, 0.16, 0.3, 0xd8d8d8, -0.45, 0.42, -2.0, { opacity }));    // exhausts
    add(box(0.16, 0.16, 0.3, 0xd8d8d8, 0.45, 0.42, -2.0, { opacity }));
  } else if (spec.silhouette === 'open-wheel') {
    add(box(0.62, 0.3, 3.4, body, 0, 0.5, 0.1, { opacity }));               // narrow nose/body
    add(box(1.9, 0.08, 0.55, accent, 0, 0.34, 2.0, { opacity }));           // front wing
    add(box(1.7, 0.09, 0.5, accent, 0, 1.0, -1.95, { opacity }));           // rear wing
    add(box(0.1, 0.42, 0.1, accent, -0.6, 0.78, -1.9, { opacity }));
    add(box(0.1, 0.42, 0.1, accent, 0.6, 0.78, -1.9, { opacity }));
    add(box(0.7, 0.42, 1.0, body, 0, 0.78, -0.7, { opacity }));             // cockpit tub
    add(box(0.5, 0.22, 0.5, 0x14161c, 0, 1.02, -0.55, { opacity }));        // driver helmet area
    add(box(0.16, 0.5, 0.16, accent, 0, 1.0, -1.3, { opacity }));           // airbox
    wheelPos.fl = [-0.95, 0.38, 1.35]; wheelPos.fr = [0.95, 0.38, 1.35];
    wheelPos.rl = [-0.98, 0.44, -1.35]; wheelPos.rr = [0.98, 0.44, -1.35];
  } else if (spec.silhouette === 'wedge-hatch') {
    const wedge = box(1.72, 0.5, 3.7, body, 0, 0.55, 0, { opacity });
    wedge.rotation.x = -0.045;
    add(wedge);
    add(box(1.55, 0.3, 1.5, accent, 0, 0.9, -0.55, { opacity }));           // dark canopy
    add(box(0.7, 0.16, 0.8, accent, 0, 1.02, -0.1, { opacity }));           // roof scoop
    add(box(0.22, 0.14, 0.08, 0xfff2b0, -0.62, 0.52, 1.92, { opacity }));   // quad fog lamps
    add(box(0.22, 0.14, 0.08, 0xfff2b0, -0.2, 0.52, 1.94, { opacity }));
    add(box(0.22, 0.14, 0.08, 0xfff2b0, 0.2, 0.52, 1.94, { opacity }));
    add(box(0.22, 0.14, 0.08, 0xfff2b0, 0.62, 0.52, 1.92, { opacity }));
    add(box(1.74, 0.16, 0.3, accent, 0, 0.78, -1.88, { opacity }));         // rear louvre bar
  } else {
    // prototype
    add(box(1.84, 0.3, 4.2, body, 0, 0.42, 0, { opacity }));
    const canopyGeo = new THREE.SphereGeometry(0.78, 14, 10);
    const canopy = new THREE.Mesh(canopyGeo, new THREE.MeshLambertMaterial({ color: 0x14202a, transparent: ghost, opacity }));
    canopy.scale.set(0.95, 0.5, 1.7);
    canopy.position.set(0, 0.62, 0.25);
    if (ghost) canopy.material = new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.35, depthWrite: false });
    group.add(canopy);
    add(box(0.1, 0.62, 1.5, accent, 0, 0.86, -0.9, { opacity }));           // shark fin
    add(box(1.9, 0.08, 0.45, accent, 0, 0.82, -2.05, { opacity }));         // rear wing
    add(box(1.86, 0.22, 0.4, accent, 0, 0.26, -2.05, { opacity }));         // diffuser
    add(box(1.7, 0.1, 0.4, accent, 0, 0.3, 2.05, { opacity }));
  }

  // Headlights and brake lights shared by every silhouette.
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff6cf });
  for (const side of [-1, 1]) {
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.06), headMat);
    head.position.set(side * 0.58, 0.58, 2.02);
    group.add(head);
  }
  const brakeMat = new THREE.MeshBasicMaterial({ color: 0x5a0f0c });
  const brakeLights = [];
  for (const side of [-1, 1]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.06), brakeMat.clone());
    lamp.position.set(side * 0.55, 0.62, -2.03);
    group.add(lamp);
    brakeLights.push(lamp);
  }

  // Boost flame: a cone that main.js scales with boost state.
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.22, 1.3, 10),
    new THREE.MeshBasicMaterial({ color: 0x7fd8ff, transparent: true, opacity: 0.85 }),
  );
  flame.rotation.x = Math.PI / 2;
  flame.position.set(0, 0.42, -2.6);
  flame.visible = false;
  group.add(flame);

  const radius = spec.silhouette === 'open-wheel' ? 0.4 : 0.35;
  for (const [key, [x, y, z]] of Object.entries(wheelPos)) {
    const wheel = makeWheel(key.startsWith('r') ? radius + 0.03 : radius, 0.3);
    wheel.position.set(x, y, z);
    if (ghost) wheel.visible = false;
    group.add(wheel);
    wheels[key] = wheel;
  }

  return {
    group,
    wheels,
    brakeLights,
    flame,
    setBraking(on) {
      for (const lamp of brakeLights) lamp.material.color.setHex(on ? 0xff2418 : 0x5a0f0c);
    },
    setBoosting(on) {
      flame.visible = on;
    },
  };
}

export function poseCarMesh(carVisual, state) {
  const { group, wheels } = carVisual;
  group.position.set(state.x, state.y + 0.02, state.z);
  // Mesh forward is +Z; heading 0 faces +Z in world space too.
  group.rotation.y = state.heading;
  // Body roll into corners and a slight pitch under braking sell the
  // weight transfer the physics is computing.
  group.rotation.z = -state.steer * Math.min(1, Math.abs(state.speed) / 30) * 0.05 - state.driftAngle * 0.35;
  group.rotation.x = (state.frontLoad - 0.5) * 0.06;
  const spin = state.wheelSpin;
  for (const key of ['fl', 'fr', 'rl', 'rr']) {
    const wheel = wheels[key];
    if (!wheel) continue;
    wheel.rotation.x = spin;
    if (key === 'fl' || key === 'fr') wheel.rotation.y = state.steer * 0.42;
  }
}
