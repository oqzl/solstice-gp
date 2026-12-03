// SOLSTICE GP — track geometry.
// Builds every ribbon and prop that belongs to the circuit itself: the
// asphalt, red-white curbs, gravel run-off, the dynamic racing line,
// the chequered finish line and arch, braking boards and the start
// gantry that carries the five-light signal.

import * as THREE from 'three';

const STEP = 3; // metres between ribbon cross-sections

function ribbonGeometry(spline, innerOffset, outerOffset, y) {
  const positions = [];
  const indices = [];
  const steps = Math.floor(spline.length / STEP);
  for (let i = 0; i <= steps; i += 1) {
    const frame = spline.frameAtDistance(i * STEP);
    positions.push(
      frame.pos.x + frame.left.x * innerOffset, frame.pos.y + y, frame.pos.z + frame.left.z * innerOffset,
      frame.pos.x + frame.left.x * outerOffset, frame.pos.y + y, frame.pos.z + frame.left.z * outerOffset,
    );
    if (i < steps) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function flatMaterial(color, roughness = 0.95) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 });
}

export function buildRoadSurfaces(spline) {
  const group = new THREE.Group();
  const half = spline.spec.roadHalfWidth;
  const gravel = new THREE.Mesh(ribbonGeometry(spline, -half - 9, half + 9, -0.06), flatMaterial(0x8a7a5c));
  gravel.receiveShadow = true;
  group.add(gravel);
  const road = new THREE.Mesh(ribbonGeometry(spline, -half, half, 0), flatMaterial(0x33373d));
  road.receiveShadow = true;
  group.add(road);
  // Curbs: alternating red/white segments built as short ribbons.
  const curbMatA = flatMaterial(0xd8d8d8);
  const curbMatB = flatMaterial(0xc22f24);
  const segLen = 6;
  const segs = Math.floor(spline.length / segLen);
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < segs; i += 1) {
      const frame = spline.frameAtDistance(i * segLen + segLen / 2);
      const curb = new THREE.Mesh(
        new THREE.BoxGeometry(1.15, 0.07, segLen),
        i % 2 === 0 ? curbMatA : curbMatB,
      );
      const off = side * (half + 0.55);
      curb.position.set(
        frame.pos.x + frame.left.x * off,
        frame.pos.y + 0.02,
        frame.pos.z + frame.left.z * off,
      );
      curb.rotation.y = Math.atan2(frame.tangent.x, frame.tangent.z);
      group.add(curb);
    }
  }
  return group;
}

// Guardrails at the physics barrier line (roadHalfWidth + 9), so the
// limit of the world reads as a wall instead of an invisible stop.
// A low vertical band with alternating red/white segments.
export function buildGuardrails(spline) {
  const group = new THREE.Group();
  const half = spline.spec.roadHalfWidth + 9;
  const step = 3.5;
  const steps = Math.floor(spline.length / step);
  const red = new THREE.Color(0xc22f24);
  const white = new THREE.Color(0xd8d8d8);
  for (const side of [-1, 1]) {
    const positions = [];
    const colors = [];
    const indices = [];
    for (let i = 0; i <= steps; i += 1) {
      const frame = spline.frameAtDistance(i * step);
      const off = side * half;
      const x = frame.pos.x + frame.left.x * off;
      const z = frame.pos.z + frame.left.z * off;
      positions.push(x, frame.pos.y + 0.04, z, x, frame.pos.y + 0.62, z);
      const c = Math.floor(i / 2) % 2 === 0 ? red : white;
      colors.push(c.r, c.g, c.b, c.r, c.g, c.b);
      if (i < steps) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.7, side: THREE.DoubleSide,
    }));
    group.add(mesh);
  }
  return group;
}

// The racing line ribbon: coloured by the target-speed profile —
// green where the car should accelerate, amber to prepare, red to brake.
export function buildRacingLine(spline) {
  const positions = [];
  const colors = [];
  const indices = [];
  const steps = Math.floor(spline.length / STEP);
  const green = new THREE.Color(0x2fe07a);
  const amber = new THREE.Color(0xffc22e);
  const red = new THREE.Color(0xff3b30);
  for (let i = 0; i <= steps; i += 1) {
    const frame = spline.frameAtDistance(i * STEP);
    positions.push(
      frame.pos.x - frame.left.x * 0.34, frame.pos.y + 0.05, frame.pos.z - frame.left.z * 0.34,
      frame.pos.x + frame.left.x * 0.34, frame.pos.y + 0.05, frame.pos.z + frame.left.z * 0.34,
    );
    const v = frame.targetSpeed;
    const c = v > 34 ? green : v > 22 ? amber : red;
    colors.push(c.r, c.g, c.b, c.r, c.g, c.b);
    if (i < steps) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.33, depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'racingLine';
  return mesh;
}

function chequeredTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 16;
  const ctx = canvas.getContext('2d');
  for (let y = 0; y < 2; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#f4f4f4' : '#141414';
      ctx.fillRect(x * 8, y * 8, 8, 8);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

export function buildCheckeredFinishArch(spline) {
  const group = new THREE.Group();
  const frame = spline.frameAtDistance(0);
  const half = spline.spec.roadHalfWidth;
  const yaw = Math.atan2(frame.tangent.x, frame.tangent.z);
  // Painted chequer line across the asphalt.
  const line = new THREE.Mesh(
    new THREE.PlaneGeometry(half * 2, 2.4),
    new THREE.MeshBasicMaterial({ map: chequeredTexture() }),
  );
  line.rotation.x = -Math.PI / 2;
  line.rotation.z = -yaw;
  line.position.set(frame.pos.x, frame.pos.y + 0.03, frame.pos.z);
  group.add(line);
  // The arch: two truss posts and a chequer banner overhead.
  const postMat = flatMaterial(0x22262c, 0.6);
  for (let side = -1; side <= 1; side += 2) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.7, 7.4, 0.7), postMat);
    post.position.set(
      frame.pos.x + frame.left.x * side * (half + 1.6),
      frame.pos.y + 3.7,
      frame.pos.z + frame.left.z * side * (half + 1.6),
    );
    post.castShadow = true;
    group.add(post);
  }
  const bannerTex = chequeredTexture();
  bannerTex.repeat.set(6, 1);
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry((half + 1.6) * 2, 1.5, 0.35),
    new THREE.MeshBasicMaterial({ map: bannerTex }),
  );
  banner.position.set(frame.pos.x, frame.pos.y + 6.9, frame.pos.z);
  banner.rotation.y = yaw;
  group.add(banner);
  return group;
}

function boardMesh(text, accent) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#101216';
  ctx.fillRect(0, 0, 128, 96);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 120, 88);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 44px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 50);
  const tex = new THREE.CanvasTexture(canvas);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 1.95),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
  );
  return mesh;
}

// Braking boards (150/100/50) on the outside of every significant
// corner, plus a chevron board at the apex pointing the way in.
export function buildBrakingBoards(spline) {
  const group = new THREE.Group();
  const half = spline.spec.roadHalfWidth;
  for (const corner of spline.findSignificantCorners()) {
    // Which side is the outside? Sample the curvature direction by
    // comparing the tangent now and a little later.
    const here = spline.frameAtDistance(corner.distance);
    const later = spline.frameAtDistance(corner.distance + 18);
    const cross = here.tangent.x * later.tangent.z - here.tangent.z * later.tangent.x;
    const outside = cross > 0 ? 1 : -1;
    for (const back of [150, 100, 50]) {
      const frame = spline.frameAtDistance(corner.distance - back);
      const board = boardMesh(String(back), '#ffb300');
      const off = outside * (half + 3.4);
      board.position.set(
        frame.pos.x + frame.left.x * off,
        frame.pos.y + 1.6,
        frame.pos.z + frame.left.z * off,
      );
      board.rotation.y = Math.atan2(frame.tangent.x, frame.tangent.z) + Math.PI;
      group.add(board);
      const leg = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 1.4, 0.16),
        flatMaterial(0x3a3f46, 0.7),
      );
      leg.position.set(board.position.x, frame.pos.y + 0.6, board.position.z);
      group.add(leg);
    }
    const apex = boardMesh('>>>', '#ff5252');
    const apexOff = outside * (half + 2.6);
    apex.position.set(
      here.pos.x + here.left.x * apexOff,
      here.pos.y + 1.5,
      here.pos.z + here.left.z * apexOff,
    );
    apex.rotation.y = Math.atan2(here.tangent.x, here.tangent.z) + Math.PI;
    group.add(apex);
  }
  return group;
}

// Start gantry over the grid: a truss beam carrying five signal lamps.
// Returns the group plus the lamp meshes so the HUD of lights in 3D can
// mirror the race director's sequence.
export function buildStartGantry(spline) {
  const group = new THREE.Group();
  const frame = spline.frameAtDistance(-14);
  const half = spline.spec.roadHalfWidth;
  const yaw = Math.atan2(frame.tangent.x, frame.tangent.z);
  const postMat = flatMaterial(0x22262c, 0.6);
  for (let side = -1; side <= 1; side += 2) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.6, 6.4, 0.6), postMat);
    post.position.set(
      frame.pos.x + frame.left.x * side * (half + 1.4),
      frame.pos.y + 3.2,
      frame.pos.z + frame.left.z * side * (half + 1.4),
    );
    group.add(post);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry((half + 1.4) * 2, 0.8, 0.8), postMat);
  beam.position.set(frame.pos.x, frame.pos.y + 6.2, frame.pos.z);
  beam.rotation.y = yaw;
  group.add(beam);
  const lamps = [];
  const lampMat = new THREE.MeshBasicMaterial({ color: 0x33100c });
  for (let i = 0; i < 5; i += 1) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 10), lampMat.clone());
    const off = (i - 2) * 1.5;
    lamp.position.set(
      frame.pos.x + frame.left.x * off,
      frame.pos.y + 5.4,
      frame.pos.z + frame.left.z * off,
    );
    group.add(lamp);
    lamps.push(lamp);
  }
  group.userData.lamps = lamps;
  return group;
}

export function setGantryLights(gantry, litCount, green) {
  const lamps = gantry.userData.lamps || [];
  lamps.forEach((lamp, i) => {
    if (green) lamp.material.color.setHex(0x2fe07a);
    else lamp.material.color.setHex(i < litCount ? 0xff2a1e : 0x33100c);
  });
}
