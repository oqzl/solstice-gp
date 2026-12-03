// SOLSTICE GP — the 3D scene.
// Owns the renderer, sky, lights and per-theme scenery, and the chase
// cameras. Scenery is placed relative to the spline so each circuit
// keeps its landmark: the lighthouse and red bridge on the coast, the
// rock tunnel and pines on the pass, containers and cranes at the docks.

import * as THREE from 'three';
import { computeSpeedFov, computeCameraShake } from './visualEffects.js';

function gradientSky(topColor, horizonColor) {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, `#${topColor.toString(16).padStart(6, '0')}`);
  grad.addColorStop(1, `#${horizonColor.toString(16).padStart(6, '0')}`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(canvas);
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(900, 16, 12),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false }),
  );
  return sky;
}

function box(w, h, d, color, x, y, z, ry = 0) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color, roughness: 0.9 }),
  );
  mesh.position.set(x, y, z);
  mesh.rotation.y = ry;
  mesh.castShadow = true;
  return mesh;
}

function pointOnLap(spline, ratio, lateral, lift = 0) {
  const frame = spline.frameAtDistance(ratio * spline.length);
  return {
    x: frame.pos.x + frame.left.x * lateral,
    y: frame.pos.y + lift,
    z: frame.pos.z + frame.left.z * lateral,
    yaw: Math.atan2(frame.tangent.x, frame.tangent.z),
    frame,
  };
}

function buildCoastScenery(scene, spline) {
  // The sea: a broad plane off the cliff side of the lap.
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(700, 1500),
    new THREE.MeshStandardMaterial({ color: 0x1d6fb8, roughness: 0.35, metalness: 0.1 }),
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(-580, -6.5, 0);
  scene.add(sea);
  // Lighthouse near the hairpin (about 30% around the lap).
  const lh = pointOnLap(spline, 0.3, -26);
  const tower = new THREE.Mesh(
    new THREE.CylinderGeometry(2.2, 3, 15, 12),
    new THREE.MeshStandardMaterial({ color: 0xf2ede2, roughness: 0.8 }),
  );
  tower.position.set(lh.x, lh.y + 7.5, lh.z);
  scene.add(tower);
  const band = new THREE.Mesh(
    new THREE.CylinderGeometry(2.35, 2.5, 3.4, 12),
    new THREE.MeshStandardMaterial({ color: 0xc22f24, roughness: 0.8 }),
  );
  band.position.set(lh.x, lh.y + 9.5, lh.z);
  scene.add(band);
  const lampRoom = new THREE.Mesh(
    new THREE.CylinderGeometry(1.5, 1.5, 2.2, 10),
    new THREE.MeshBasicMaterial({ color: 0xffe9a8 }),
  );
  lampRoom.position.set(lh.x, lh.y + 16, lh.z);
  scene.add(lampRoom);
  // Red bridge across the straight at ~62% of the lap.
  const br = pointOnLap(spline, 0.62, 0);
  const deck = box(46, 1.4, 5, 0xb03024, br.x, br.y + 10.5, br.z, br.yaw);
  scene.add(deck);
  for (const side of [-20, 20]) {
    const pylon = box(1.6, 15, 1.6, 0xb03024,
      br.x + Math.cos(br.yaw) * side, br.y + 7, br.z - Math.sin(br.yaw) * side);
    scene.add(pylon);
  }
  // Grandstand by the finish line.
  const gs = pointOnLap(spline, 0.02, 24);
  const stand = box(30, 6, 5, 0xd8dde2, gs.x, gs.y + 3, gs.z, gs.yaw);
  scene.add(stand);
  const roof = box(32, 0.5, 7, 0x2456c8, gs.x, gs.y + 6.6, gs.z, gs.yaw);
  scene.add(roof);
}

function buildPassScenery(scene, spline) {
  // Rock tunnel: an arch of stone boxes over the road at ~18%.
  const tun = pointOnLap(spline, 0.18, 0);
  for (let i = 0; i < 5; i += 1) {
    const seg = pointOnLap(spline, 0.18 + i * 0.008, 0);
    const arch = box(20, 9, 4.6, 0x6b6259, seg.x, seg.y + 4.4, seg.z, seg.yaw);
    scene.add(arch);
    const mouth = box(15.5, 6.4, 0.4, 0x14100c, seg.x, seg.y + 3.1, seg.z, seg.yaw);
    scene.add(mouth);
  }
  // Valley arch bridge at ~55%.
  const br = pointOnLap(spline, 0.55, 0);
  scene.add(box(40, 1.2, 6, 0x8d8578, br.x, br.y - 1.2, br.z, br.yaw));
  // Scattered rocks and pines around the whole lap.
  for (let i = 0; i < 42; i += 1) {
    const ratio = (i * 0.618) % 1;
    const side = i % 2 === 0 ? 1 : -1;
    const p = pointOnLap(spline, ratio, side * (17 + (i % 5) * 4));
    if (i % 3 === 0) {
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(1.6 + (i % 4)),
        new THREE.MeshStandardMaterial({ color: 0x77705f, roughness: 1 }),
      );
      rock.position.set(p.x, p.y + 1, p.z);
      scene.add(rock);
    } else {
      const trunk = box(0.4, 2.4, 0.4, 0x4a3826, p.x, p.y + 1.2, p.z);
      scene.add(trunk);
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(2.1, 5.4, 8),
        new THREE.MeshStandardMaterial({ color: 0x2c5a34, roughness: 1 }),
      );
      cone.position.set(p.x, p.y + 4.6, p.z);
      scene.add(cone);
    }
  }
  void tun;
}

function buildDocksScenery(scene, spline) {
  const containerColors = [0xc2502e, 0x2456c8, 0x0f7a5c, 0xd8a018, 0x7a3a8c, 0xb03050];
  for (let i = 0; i < 30; i += 1) {
    const ratio = (i * 0.377 + 0.05) % 1;
    const side = i % 2 === 0 ? 1 : -1;
    const p = pointOnLap(spline, ratio, side * (20 + (i % 4) * 6));
    const color = containerColors[i % containerColors.length];
    const stack = 1 + (i % 3);
    for (let s = 0; s < stack; s += 1) {
      scene.add(box(9, 2.8, 3.6, color, p.x, p.y + 1.4 + s * 2.85, p.z, p.yaw + (i % 2) * 0.06));
    }
  }
  // Two harbour cranes over the bay straight.
  for (const ratio of [0.42, 0.5]) {
    const p = pointOnLap(spline, ratio, -24);
    scene.add(box(1.8, 22, 1.8, 0xd86a18, p.x, p.y + 11, p.z));
    const jib = box(26, 1.4, 1.4, 0xd86a18, p.x + 9, p.y + 21.4, p.z, 0.4);
    scene.add(jib);
  }
  // The harbour itself, glittering off the far side.
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(800, 1400),
    new THREE.MeshStandardMaterial({ color: 0x0d2f4a, roughness: 0.2, metalness: 0.35 }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(640, -3.5, 0);
  scene.add(water);
  // Lamp posts with cyan/magenta heads around the lap.
  for (let i = 0; i < 16; i += 1) {
    const p = pointOnLap(spline, i / 16, i % 2 === 0 ? 11.5 : -11.5);
    scene.add(box(0.22, 5.6, 0.22, 0x2c3138, p.x, p.y + 2.8, p.z));
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.34, 8, 8),
      new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x54e0ff : 0xff5ad2 }),
    );
    head.position.set(p.x, p.y + 5.8, p.z);
    scene.add(head);
  }
}

function buildCanyonScenery(scene, spline) {
  // The landmark: a natural rock arch straddling the road at ~45%,
  // two sandstone pillars and a lintel the lap dives under.
  const archBase = pointOnLap(spline, 0.45, 0);
  for (const side of [-1, 1]) {
    const p = pointOnLap(spline, 0.45, side * 11.5);
    const pillar = box(4.2, 11, 4.2, 0x9a5f38, p.x, p.y + 5.5, p.z, p.yaw);
    scene.add(pillar);
  }
  const lintel = box(27, 3.4, 5, 0x8a5636, archBase.x, archBase.y + 12.2, archBase.z, archBase.yaw);
  scene.add(lintel);
  // Mesas on the horizon: flat-topped, banded sandstone.
  for (let i = 0; i < 7; i += 1) {
    const ratio = (i * 0.29 + 0.08) % 1;
    const side = i % 2 === 0 ? 1 : -1;
    const p = pointOnLap(spline, ratio, side * (85 + (i % 3) * 45));
    const mesa = new THREE.Mesh(
      new THREE.CylinderGeometry(16 + (i % 3) * 7, 24 + (i % 3) * 9, 17 + (i % 4) * 5, 9),
      new THREE.MeshStandardMaterial({ color: i % 2 ? 0xa0663a : 0x96603a, roughness: 1 }),
    );
    mesa.position.set(p.x, p.y + 6, p.z);
    scene.add(mesa);
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(17 + (i % 3) * 7, 17 + (i % 3) * 7, 2.4, 9),
      new THREE.MeshStandardMaterial({ color: 0xb57a44, roughness: 1 }),
    );
    cap.position.set(p.x, p.y + 15.5 + (i % 4) * 2.5, p.z);
    scene.add(cap);
  }
  // Scattered rocks and saguaro cacti around the lap.
  for (let i = 0; i < 40; i += 1) {
    const ratio = (i * 0.618 + 0.13) % 1;
    const side = i % 2 === 0 ? 1 : -1;
    const p = pointOnLap(spline, ratio, side * (16 + (i % 5) * 4.5));
    if (i % 3 === 0) {
      const cactus = box(0.7, 3.6 + (i % 3), 0.7, 0x3e6e35, p.x, p.y + 2, p.z);
      scene.add(cactus);
      const arm = box(0.5, 1.6, 0.5, 0x3e6e35, p.x + 0.75, p.y + 2.6, p.z);
      scene.add(arm);
      const armTop = box(1.1, 0.5, 0.5, 0x3e6e35, p.x + 0.45, p.y + 3.3, p.z);
      scene.add(armTop);
    } else {
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(1.4 + (i % 4) * 0.8),
        new THREE.MeshStandardMaterial({ color: i % 2 ? 0xa5713f : 0x8f5c33, roughness: 1 }),
      );
      rock.position.set(p.x, p.y + 0.9, p.z);
      rock.rotation.y = i * 1.3;
      scene.add(rock);
    }
  }
  // Grandstand by the finish line, sandstone to match.
  const gs = pointOnLap(spline, 0.02, 24);
  scene.add(box(30, 6, 5, 0xd8c2a0, gs.x, gs.y + 3, gs.z, gs.yaw));
  scene.add(box(32, 0.5, 7, 0xb03024, gs.x, gs.y + 6.6, gs.z, gs.yaw));
}

const SCENERY_BUILDERS = {
  coast: buildCoastScenery,
  pass: buildPassScenery,
  docks: buildDocksScenery,
  canyon: buildCanyonScenery,
};

export class RaceScene {
  constructor(container, trackSpec, spline) {
    this.spec = trackSpec;
    this.spline = spline;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Shadow maps refresh once per frame on the main pass; the
    // mirror passes reuse them (see render()).
    this.renderer.shadowMap.autoUpdate = false;
    container.appendChild(this.renderer.domElement);
    this.mirrorRig = null;
    this.driveState = null;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(trackSpec.sky.fog, 190, 780);
    this.scene.add(gradientSky(trackSpec.sky.top, trackSpec.sky.horizon));

    this.camera = new THREE.PerspectiveCamera(62, container.clientWidth / container.clientHeight, 0.1, 1600);
    this.cameraMode = 0; // 0 far chase, 1 close chase, 2 bonnet
    this.cameraPos = new THREE.Vector3(0, 6, -12);
    this.shakeTime = 0;

    const sunDir = new THREE.Vector3(...trackSpec.sunAngle).normalize();
    const sun = new THREE.DirectionalLight(trackSpec.sky.sun, trackSpec.theme === 'docks' ? 0.85 : 1.6);
    sun.position.copy(sunDir).multiplyScalar(180);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -160;
    sun.shadow.camera.right = 160;
    sun.shadow.camera.top = 160;
    sun.shadow.camera.bottom = -160;
    sun.shadow.camera.far = 480;
    this.scene.add(sun);
    this.sun = sun;
    this.scene.add(new THREE.AmbientLight(0xffffff, trackSpec.theme === 'docks' ? 0.5 : 0.75));

    // Ground far below the ribbon edges so gaps never show the void.
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(1700, 1700),
      new THREE.MeshStandardMaterial({
        color: trackSpec.theme === 'coast' ? 0x77a75a : trackSpec.theme === 'pass' ? 0x5d6e46 : trackSpec.theme === 'canyon' ? 0xbf8752 : 0x232830,
        roughness: 1,
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -7.5;
    ground.receiveShadow = true;
    this.scene.add(ground);

    SCENERY_BUILDERS[trackSpec.scenery](this.scene, spline);
  }

  cycleCamera() {
    this.cameraMode = (this.cameraMode + 1) % 3;
    return this.cameraMode;
  }

  // Chase camera with speed-sensitive FOV and impact shake. During the
  // finish celebration the camera orbits the car instead.
  updateCamera(state, dt, orbiting = false, spline = null) {
    const speedRatio = Math.abs(state.velForward) / state.spec.topSpeed;
    let targetFov = computeSpeedFov(speedRatio, state.boosting > 0);
    // Portrait phones squeeze the horizontal field of view until
    // the wheel fills the screen and the mirrors leave the frame.
    // In driver view the lens opens up to compensate.
    if (this.cameraMode === 3 && this.camera.aspect < 1) targetFov += 16;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 5);
      this.camera.updateProjectionMatrix();
    }
    const sinH = Math.sin(state.heading);
    const cosH = Math.cos(state.heading);
    let desired;
    let look;
    if (orbiting) {
      this.shakeTime += dt * 0.7;
      const r = 8.5;
      desired = new THREE.Vector3(
        state.x + Math.sin(this.shakeTime) * r,
        state.y + 3.2,
        state.z + Math.cos(this.shakeTime) * r,
      );
      look = new THREE.Vector3(state.x, state.y + 0.7, state.z);
      this.cameraPos.lerp(desired, Math.min(1, dt * 2.4));
    } else if (this.cameraMode === 2) {
      desired = new THREE.Vector3(
        state.x + sinH * 1.7,
        state.y + 1.05,
        state.z + cosH * 1.7,
      );
      look = new THREE.Vector3(state.x + sinH * 30, state.y + 0.7, state.z + cosH * 30);
      this.cameraPos.copy(desired);
    } else if (this.cameraMode === 3) {
      // Driver's view: at the driver's head, the nose of the car
      // dropping away below and the top half of the steering wheel
      // in the bottom of the frame. Near-rigid so the wheel feels
      // direct, with just enough smoothing to take the edge off.
      // The eye point is per car (spec.eyeY) and always BELOW the
      // roof line — the driver looks out from under the ceiling,
      // never down at it. The head sits well forward, over the
      // dash: from further back the long flat deck passes under
      // the lens and fills the frame like a tabletop, and the
      // view feels like the back seat. Portrait raises the eye a
      // touch (still under the roof) and opens the lens (above).
      const portrait = this.camera.aspect < 1;
      const back = portrait ? 0.38 : 0.62;
      const eyeY = (state.spec.eyeY ?? 1.16) + (portrait ? 0.03 : 0);
      desired = new THREE.Vector3(
        state.x + sinH * back,
        state.y + eyeY,
        state.z + cosH * back,
      );
      // The gaze follows the road's height 30 m ahead, not the
      // car's current height: on a descent a level gaze loses
      // the road to a thin strip under a wall of sky.
      const aheadY = spline ? spline.frameAtDistance(state.dist + 30).pos.y : state.y;
      look = new THREE.Vector3(state.x + sinH * 30, aheadY + 0.3, state.z + cosH * 30);
      this.cameraPos.lerp(desired, Math.min(1, dt * 22));
    } else {
      // Chase views sit a little lower and closer as speed builds,
      // so the ground rushes faster past the edges of the frame.
      const speedPull = Math.min(1, Math.abs(state.velForward) / state.spec.topSpeed);
      const back = (this.cameraMode === 0 ? 9.6 : 6.4) - speedPull * 0.7;
      const up = (this.cameraMode === 0 ? 3.6 : 2.3) - speedPull * 0.4;
      desired = new THREE.Vector3(
        state.x - sinH * back,
        state.y + up,
        state.z - cosH * back,
      );
      look = new THREE.Vector3(state.x + sinH * 9, state.y + 0.8, state.z + cosH * 9);
      this.cameraPos.lerp(desired, Math.min(1, dt * (this.cameraMode === 0 ? 5.2 : 7.5)));
    }
    const shake = computeCameraShake(state.railHit || 0, state.contactHit || 0, state.offRoad, Math.abs(state.velForward));
    const jitter = shake * (Math.random() - 0.5);
    this.camera.position.copy(this.cameraPos);
    this.camera.position.y += jitter;
    this.camera.lookAt(look);
    this.driveState = state;
    // Keep the shadow frustum centred near the player.
    this.sun.position.set(state.x + 120, state.y + 150, state.z + 60);
    this.sun.target.position.set(state.x, state.y, state.z);
    this.sun.target.updateMatrixWorld();
  }

  // Live side mirrors for the driver's view. Each mirror face is
  // fed by its own small render target, and the camera for it sits
  // at the mirror and looks along the true reflection of the
  // driver's view direction — real geometry, not a faked feed.
  // The texture is flipped horizontally because a mirror reverses
  // left and right.
  setMirrors(mirrorFaces) {
    if (!mirrorFaces || !mirrorFaces.length) return;
    this.mirrorRig = mirrorFaces.map(({ face }) => {
      const target = new THREE.WebGLRenderTarget(224, 112);
      target.texture.wrapS = THREE.RepeatWrapping;
      target.texture.repeat.x = -1;
      face.material = new THREE.MeshBasicMaterial({ map: target.texture, color: 0xe8f0f4 });
      return { face, target, camera: new THREE.PerspectiveCamera(46, 2, 0.1, 500) };
    });
  }

  renderMirrors() {
    const eye = this.cameraPos;
    for (const m of this.mirrorRig) m.face.visible = false;
    for (const m of this.mirrorRig) {
      const worldPos = new THREE.Vector3();
      m.face.getWorldPosition(worldPos);
      const normal = new THREE.Vector3();
      m.face.getWorldDirection(normal);
      const viewDir = worldPos.clone().sub(eye).normalize();
      const reflected = viewDir.sub(normal.multiplyScalar(2 * viewDir.dot(normal)));
      m.camera.position.copy(worldPos);
      m.camera.lookAt(worldPos.clone().add(reflected));
      this.renderer.setRenderTarget(m.target);
      this.renderer.render(this.scene, m.camera);
    }
    this.renderer.setRenderTarget(null);
    for (const m of this.mirrorRig) m.face.visible = true;
  }

  render() {
    if (this.mirrorRig && this.cameraMode === 3 && this.driveState) this.renderMirrors();
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.render(this.scene, this.camera);
  }

  resize(container) {
    const w = container.clientWidth;
    const h = container.clientHeight;
    this.camera.aspect = w / h;
    this.renderer.setSize(w, h);
  }
}
