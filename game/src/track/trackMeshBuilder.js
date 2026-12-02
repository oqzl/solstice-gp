// SOLSTICE GP — track geometry built from the spline.
// Road, red-white curbs, gravel shoulders, the checkered start line and the
// finish arch are all ribbons / boxes laid along the same samples the
// physics uses, so the visual road edge is the physical road edge.

import * as THREE from 'three';
import { findSignificantCorners } from './trackSpline.js';

function ribbonGeometry(spline, inner, outer, yLift, colorFn) {
  const samples = spline.samples;
  const n = samples.length;
  const positions = [];
  const colors = [];
  const indices = [];
  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const lx = -s.tz;
    const lz = s.tx;
    positions.push(s.x + lx * inner, s.y + yLift, s.z + lz * inner);
    positions.push(s.x + lx * outer, s.y + yLift, s.z + lz * outer);
    const c = colorFn(i, s);
    colors.push(c.r, c.g, c.b, c.r, c.g, c.b);
    if (i < n) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const asphaltColor = new THREE.Color(0x33373d);
const asphaltAlt = new THREE.Color(0x383d44);
const gravelColor = new THREE.Color(0x9a8a72);
const curbRed = new THREE.Color(0xc8352a);
const curbWhite = new THREE.Color(0xe8e6df);

export function buildRoadMeshes(spline, spec) {
  const group = new THREE.Group();
  const half = spec.roadHalfWidth;
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });

  const gravel = new THREE.Mesh(ribbonGeometry(spline, -half - 9, half + 9, -0.06, () => gravelColor), mat);
  group.add(gravel);
  const road = new THREE.Mesh(
    ribbonGeometry(spline, -half, half, 0, (i) => (Math.floor(i / 6) % 2 === 0 ? asphaltColor : asphaltAlt)),
    mat,
  );
  group.add(road);
  const curbBlock = 4;
  const curbColor = (i) => (Math.floor(i / curbBlock) % 2 === 0 ? curbRed : curbWhite);
  group.add(new THREE.Mesh(ribbonGeometry(spline, half - 0.55, half + 0.35, 0.015, curbColor), mat));
  group.add(new THREE.Mesh(ribbonGeometry(spline, -half - 0.35, -half + 0.55, 0.015, curbColor), mat));

  // Racing line tint: a translucent ribbon whose colour follows the target
  // speed (green = accelerate, amber = prepare, red = brake). Toggled by L.
  const lineColors = (i, s) => {
    if (s.targetSpeed > 46) return new THREE.Color(0x2fae4e);
    if (s.targetSpeed > 30) return new THREE.Color(0xd8a022);
    return new THREE.Color(0xc22e22);
  };
  const racingLine = new THREE.Mesh(
    ribbonGeometry(spline, -0.34, 0.34, 0.03, lineColors),
    new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.33 }),
  );
  racingLine.name = 'racing-line';
  group.add(racingLine);
  return { group, racingLine };
}

export function checkerTexture(repeatX = 8, repeatY = 2) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  const cell = 16;
  for (let y = 0; y < canvas.height / cell; y++) {
    for (let x = 0; x < canvas.width / cell; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#101114' : '#f2f2ee';
      ctx.fillRect(x * cell, y * cell, cell, cell);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  return tex;
}

export function buildCheckeredFinishLine(spline, spec) {
  const frame = spline.frameAtDistance(0);
  const tex = checkerTexture(6, 1);
  const mat = new THREE.MeshBasicMaterial({ map: tex });
  const geo = new THREE.PlaneGeometry(spec.roadHalfWidth * 2, 3.4);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.rotation.z = -Math.atan2(frame.tx, frame.tz) + Math.PI;
  mesh.position.set(frame.x, frame.y + 0.04, frame.z);
  return mesh;
}

// The finish arch: two striped pillars and a checkered beam wide enough to
// read from the far end of the main straight. This is the landmark the
// cover screenshot is composed around.
export function buildCheckeredFinishArch(spline, spec) {
  const frame = spline.frameAtDistance(0);
  const group = new THREE.Group();
  const half = spec.roadHalfWidth;
  const pillarMat = new THREE.MeshLambertMaterial({ color: 0xe8e6df });
  const stripeMat = new THREE.MeshLambertMaterial({ color: 0xc8352a });
  for (const side of [-1, 1]) {
    const pillar = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.5, 1.1), i % 2 === 0 ? pillarMat : stripeMat);
      seg.position.y = 0.75 + i * 1.5;
      pillar.add(seg);
    }
    pillar.position.set(frame.x + (-frame.tz) * side * (half + 1.6), frame.y, frame.z + frame.tx * side * (half + 1.6));
    group.add(pillar);
  }
  const beam = new THREE.Mesh(
    new THREE.BoxGeometry((half + 2.2) * 2, 1.7, 1.2),
    new THREE.MeshBasicMaterial({ map: checkerTexture(10, 1) }),
  );
  beam.position.set(frame.x, frame.y + 8.1, frame.z);
  beam.rotation.y = Math.atan2(frame.tx, frame.tz) - Math.PI / 2;
  group.add(beam);
  const sign = new THREE.Mesh(
    new THREE.BoxGeometry(7.5, 1.15, 0.25),
    new THREE.MeshLambertMaterial({ color: 0x14161c }),
  );
  sign.position.set(frame.x, frame.y + 6.9, frame.z);
  sign.rotation.y = beam.rotation.y;
  group.add(sign);
  return group;
}

// Distance boards (150 / 100 / 50) on the outside of every significant
// corner, plus chevron boards at the apex pointing through the turn.
export function placeBrakingBoards(spline, spec) {
  const group = new THREE.Group();
  const corners = findSignificantCorners(spline);
  const boardMats = {
    '150': makeBoardMaterial('150'),
    '100': makeBoardMaterial('100'),
    '50': makeBoardMaterial('50'),
    chevron: makeBoardMaterial('>>>'),
  };
  const postMat = new THREE.MeshLambertMaterial({ color: 0x555a60 });
  const addBoard = (dist, lateral, mat, w = 2.2, h = 1.5) => {
    const frame = spline.frameAtDistance(dist);
    const board = new THREE.Group();
    const panel = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.12), mat);
    panel.position.y = 1.55;
    board.add(panel);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.1, 0.14), postMat);
    post.position.y = 0.55;
    board.add(post);
    board.position.set(frame.x + (-frame.tz) * lateral, frame.y, frame.z + frame.tx * lateral);
    board.rotation.y = Math.atan2(frame.tx, frame.tz) + Math.PI;
    group.add(board);
  };
  for (const corner of corners) {
    const frame = spline.frameAtDistance(corner.dist);
    const turnSign = Math.sign(samplesTurnSign(spline, corner.index));
    const outside = (spec.roadHalfWidth + 2.6) * (turnSign >= 0 ? -1 : 1);
    addBoard(corner.dist - 150, outside, boardMats['150']);
    addBoard(corner.dist - 100, outside, boardMats['100']);
    addBoard(corner.dist - 50, outside, boardMats['50']);
    addBoard(corner.dist + 4, outside * 1.12, boardMats.chevron, 2.8, 1.1);
    void frame;
  }
  return group;
}

function samplesTurnSign(spline, index) {
  const n = spline.samples.length;
  const a = spline.samples[(index - 4 + n) % n];
  const b = spline.samples[(index + 4) % n];
  return a.tx * b.tz - a.tz * b.tx;
}

function makeBoardMaterial(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 88;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = text === '>>>' ? '#c8352a' : '#f2f2ee';
  ctx.fillRect(0, 0, 128, 88);
  ctx.fillStyle = text === '>>>' ? '#ffffff' : '#14161c';
  ctx.font = '900 52px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 48);
  const tex = new THREE.CanvasTexture(canvas);
  return new THREE.MeshLambertMaterial({ map: tex });
}

// Start gantry holding the five red start lights above the grid.
export function buildStartLightGantry(spline, spec) {
  const frame = spline.frameAtDistance(-6);
  const group = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: 0x2c313a });
  const half = spec.roadHalfWidth;
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, 8.4, 0.5), mat);
    leg.position.set(frame.x + (-frame.tz) * side * (half + 1.2), frame.y + 4.2, frame.z + frame.tx * side * (half + 1.2));
    group.add(leg);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry((half + 1.6) * 2, 1.5, 0.6), mat);
  beam.position.set(frame.x, frame.y + 8.2, frame.z);
  beam.rotation.y = Math.atan2(frame.tx, frame.tz) - Math.PI / 2;
  group.add(beam);
  return group;
}
