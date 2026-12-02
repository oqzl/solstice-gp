// SOLSTICE GP — Three.js scene: lighting, ground, themed scenery and the
// chase camera rig. Scenery is placed relative to the spline so each of the
// three circuits gets its own landmark set (lighthouse and red bridge on the
// coast, tunnel and rock faces on the pass, containers and cranes at the
// docks) without hand-placed coordinates per track.

import * as THREE from 'three';
import {
  buildCheckeredFinishArch,
  buildCheckeredFinishLine,
  buildRoadMeshes,
  buildStartLightGantry,
  placeBrakingBoards,
} from '../track/trackMeshBuilder.js';
import { cameraShakeOffset, computeSpeedFov } from './visualEffects.js';

export class RaceScene {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 900);
    this.cameraMode = 0; // 0 far chase, 1 close chase, 2 bonnet
    this.smoothedFov = 62;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  loadTrack(spline, spec) {
    // Dispose the previous circuit completely: a track switch must not leak
    // geometries or leave the old scenery standing.
    while (this.scene.children.length > 0) {
      const child = this.scene.children.pop();
      child.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material && obj.material.map) obj.material.map.dispose();
        if (obj.material) obj.material.dispose();
      });
      this.scene.remove(child);
    }
    this.spline = spline;
    this.spec = spec;
    this.scene.background = new THREE.Color(spec.skyColor);
    this.scene.fog = new THREE.Fog(spec.fogColor, 120, 520);

    const sun = new THREE.DirectionalLight(spec.sunColor, spec.sunIntensity);
    sun.position.set(80, 120, 40);
    this.scene.add(sun);
    this.scene.add(new THREE.AmbientLight(0xffffff, spec.ambient));
    if (spec.theme === 'docks') {
      const moon = new THREE.DirectionalLight(0x8fb8ff, 0.35);
      moon.position.set(-60, 90, -30);
      this.scene.add(moon);
    }

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(900, 900),
      new THREE.MeshLambertMaterial({ color: spec.groundColor }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(140, -0.35, 80);
    this.scene.add(ground);

    const { group, racingLine } = buildRoadMeshes(spline, spec);
    this.scene.add(group);
    this.racingLine = racingLine;
    this.scene.add(buildCheckeredFinishLine(spline, spec));
    this.scene.add(buildCheckeredFinishArch(spline, spec));
    this.scene.add(buildStartLightGantry(spline, spec));
    this.scene.add(placeBrakingBoards(spline, spec));
    buildTrackScenery(this.scene, spline, spec);
    return this;
  }

  addToScene(object) {
    this.scene.add(object);
  }

  removeFromScene(object) {
    this.scene.remove(object);
  }

  setRacingLineVisible(visible) {
    if (this.racingLine) this.racingLine.visible = visible;
  }

  cycleCamera() {
    this.cameraMode = (this.cameraMode + 1) % 3;
    return this.cameraMode;
  }

  // Chase rig: the camera trails behind the velocity direction (not just
  // the nose) so a drifting car visibly slides inside the frame.
  updateCamera(state, effects, dt, timeMs) {
    const speed = Math.abs(state.speed);
    const fx = Math.sin(state.heading);
    const fz = Math.cos(state.heading);
    const vx = state.vx || fx * state.speed;
    const vz = state.vz || fz * state.speed;
    const vLen = Math.hypot(vx, vz);
    const dirX = vLen > 3 ? vx / vLen : fx;
    const dirZ = vLen > 3 ? vz / vLen : fz;
    let back = 10.5;
    let height = 4.4;
    let lookAhead = 13;
    if (this.cameraMode === 1) { back = 7; height = 2.9; lookAhead = 11; }
    if (this.cameraMode === 2) { back = -0.4; height = 1.25; lookAhead = 22; }
    const targetX = state.x - dirX * back;
    const targetZ = state.z - dirZ * back;
    const targetY = state.y + height;
    const stiffness = this.cameraMode === 2 ? 1 : Math.min(1, dt * (3.2 + speed * 0.02));
    this.camera.position.x += (targetX - this.camera.position.x) * stiffness;
    this.camera.position.y += (targetY - this.camera.position.y) * Math.min(1, dt * 5);
    this.camera.position.z += (targetZ - this.camera.position.z) * stiffness;
    const shake = effects ? cameraShakeOffset(effects.shake, timeMs) : { x: 0, y: 0 };
    this.camera.position.x += shake.x;
    this.camera.position.y += shake.y;
    this.camera.lookAt(
      state.x + dirX * lookAhead,
      state.y + 1.1,
      state.z + dirZ * lookAhead,
    );
    const targetFov = computeSpeedFov(state);
    this.smoothedFov += (targetFov - this.smoothedFov) * Math.min(1, dt * 4);
    if (Math.abs(this.smoothedFov - this.camera.fov) > 0.05) {
      this.camera.fov = this.smoothedFov;
      this.camera.updateProjectionMatrix();
    }
  }

  // Fixed cinematic pose used by the screenshot staging modes.
  poseCamera(x, y, z, lookX, lookY, lookZ, fov = 62) {
    this.camera.position.set(x, y, z);
    this.camera.lookAt(lookX, lookY, lookZ);
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}

// Landmarks per theme, placed at fractions of the lap so they always sit
// somewhere sensible whatever the circuit shape.
export function buildTrackScenery(scene, spline, spec) {
  const group = new THREE.Group();
  const add = (mesh, u, lateral, y = 0) => {
    const frame = spline.frameAtDistance(u * spline.length);
    mesh.position.set(frame.x + (-frame.tz) * lateral, frame.y + y, frame.z + frame.tx * lateral);
    mesh.rotation.y = Math.atan2(frame.tx, frame.tz);
    group.add(mesh);
    return mesh;
  };
  const boxAt = (w, h, d, color) => new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshLambertMaterial({ color }),
  );

  // Grandstand + flag poles by the finish line on every circuit.
  const stand = boxAt(26, 5, 4, 0xd8d4cc);
  add(stand, 0.012, spec.roadHalfWidth + 13, 2.2);
  const roof = boxAt(27, 0.5, 5.5, 0xc8352a);
  add(roof, 0.012, spec.roadHalfWidth + 13, 5.2);
  for (let i = 0; i < 5; i++) {
    const flag = boxAt(1.6, 1.0, 0.08, [0xc8352a, 0xf2b21a, 0x2456d8, 0x0f8a5f, 0xf2f2ee][i]);
    add(flag, 0.004 + i * 0.004, spec.roadHalfWidth + 8.5, 6.4);
  }

  if (spec.theme === 'coast') {
    // Sea plane on the outside of the first half of the lap.
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(360, 320), new THREE.MeshLambertMaterial({ color: spec.seaColor }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(490, -0.2, 90);
    group.add(sea);
    // Lighthouse: white tower, red bands, lamp room — the signature corner.
    const lighthouse = new THREE.Group();
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.0, 15, 12), new THREE.MeshLambertMaterial({ color: 0xf2f0ea }));
    tower.position.y = 7.5;
    lighthouse.add(tower);
    for (const bandY of [4.5, 9.5]) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(2.55, 2.7, 2.2, 12), new THREE.MeshLambertMaterial({ color: 0xc8352a }));
      band.position.y = bandY;
      lighthouse.add(band);
    }
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 2.2, 10), new THREE.MeshBasicMaterial({ color: 0xffe9a0 }));
    lamp.position.y = 16;
    lighthouse.add(lamp);
    add(lighthouse, 0.36, -(spec.roadHalfWidth + 17));
    // Red suspension bridge the road passes near on the back straight.
    const bridge = new THREE.Group();
    for (const side of [-14, 14]) {
      const towerB = boxAt(1.6, 17, 1.6, 0xb83024);
      towerB.position.set(side, 8.5, 0);
      bridge.add(towerB);
    }
    const deck = boxAt(34, 1.0, 5, 0xb83024);
    deck.position.y = 10.5;
    bridge.add(deck);
    add(bridge, 0.62, spec.roadHalfWidth + 26);
    // Cliff rocks along the S-curves.
    for (let i = 0; i < 9; i++) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(2 + (i % 3)), new THREE.MeshLambertMaterial({ color: 0x8a8578 }));
      add(rock, 0.45 + i * 0.055, (i % 2 === 0 ? -1 : 1) * (spec.roadHalfWidth + 12 + (i % 4)), 0.8);
    }
  } else if (spec.theme === 'pass') {
    // Rock faces and a short tunnel on the climb.
    for (let i = 0; i < 12; i++) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(3 + (i % 4) * 1.4), new THREE.MeshLambertMaterial({ color: 0x7a6a58 }));
      add(rock, 0.06 + i * 0.07, (i % 2 === 0 ? -1 : 1) * (spec.roadHalfWidth + 13), 1.2);
    }
    const tunnel = new THREE.Group();
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 9.5, 34, 14, 1, true, 0, Math.PI), new THREE.MeshLambertMaterial({ color: 0x4a423a, side: THREE.DoubleSide }));
    shell.rotation.z = Math.PI / 2;
    shell.rotation.y = Math.PI / 2;
    tunnel.add(shell);
    add(tunnel, 0.24, 0, 0);
    // Valley arch bridge far below the descent.
    const archBridge = boxAt(40, 2, 6, 0x9a8f80);
    add(archBridge, 0.72, spec.roadHalfWidth + 42, -7);
    // Pine trees on the slopes.
    for (let i = 0; i < 16; i++) {
      const tree = makeTree(0x2e5a34, 0x5a4632);
      add(tree, 0.05 + i * 0.058, (i % 2 === 0 ? -1 : 1) * (spec.roadHalfWidth + 10 + (i % 5) * 2), 0);
    }
  } else {
    // Docks: container stacks, cranes, warehouse, harbour water.
    const containerColors = [0xc8502a, 0x2456a8, 0x2a8a5f, 0xc8a022, 0x7a3a8a];
    for (let i = 0; i < 14; i++) {
      const stack = boxAt(6, 2.6 + (i % 3) * 1.3, 2.6, containerColors[i % containerColors.length]);
      add(stack, 0.05 + i * 0.066, (i % 2 === 0 ? -1 : 1) * (spec.roadHalfWidth + 11 + (i % 3) * 3), 1.4);
    }
    for (const u of [0.3, 0.78]) {
      const crane = new THREE.Group();
      const legL = boxAt(0.8, 17, 0.8, 0xd8a022); legL.position.set(-5, 8.5, 0); crane.add(legL);
      const legR = boxAt(0.8, 17, 0.8, 0xd8a022); legR.position.set(5, 8.5, 0); crane.add(legR);
      const jib = boxAt(20, 1.0, 1.0, 0xd8a022); jib.position.y = 17; crane.add(jib);
      add(crane, u, 0, 0);
    }
    const warehouse = boxAt(30, 9, 12, 0x3a4152);
    add(warehouse, 0.55, -(spec.roadHalfWidth + 20), 4.5);
    const harbour = new THREE.Mesh(new THREE.PlaneGeometry(320, 260), new THREE.MeshLambertMaterial({ color: spec.seaColor }));
    harbour.rotation.x = -Math.PI / 2;
    harbour.position.set(540, -0.2, 60);
    group.add(harbour);
    // Lamp posts with glowing heads ring the night circuit.
    for (let i = 0; i < 18; i++) {
      const lampPost = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 5.6, 6), new THREE.MeshLambertMaterial({ color: 0x30343c }));
      pole.position.y = 2.8;
      lampPost.add(pole);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), new THREE.MeshBasicMaterial({ color: i % 3 === 0 ? 0xff7fd0 : 0x7fe8ff }));
      head.position.y = 5.7;
      lampPost.add(head);
      add(lampPost, i / 18, (i % 2 === 0 ? -1 : 1) * (spec.roadHalfWidth + 1.8), 0);
    }
  }
  scene.add(group);
  return group;
}

function makeTree(foliageColor, trunkColor) {
  const tree = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 1.6, 6), new THREE.MeshLambertMaterial({ color: trunkColor }));
  trunk.position.y = 0.8;
  tree.add(trunk);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(1.9, 4.6, 8), new THREE.MeshLambertMaterial({ color: foliageColor }));
  cone.position.y = 3.8;
  tree.add(cone);
  return tree;
}
