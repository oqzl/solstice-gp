// SOLSTICE GP — visual effects.
// Everything here reads physics state and turns it into something visible
// without sound: tyre smoke and skid marks while drifting, dust on gravel,
// orange sparks on contact, white slipstream streaks, and a camera that
// widens its FOV and shakes as speed and impacts demand.

import * as THREE from 'three';

const MAX_SKID_POINTS = 2200;
const MAX_PARTICLES = 420;

export class VisualEffects {
  constructor(scene) {
    this.scene = scene;
    // Skid marks: a line-segment pool laid on the road behind drifting tyres.
    this.skidPositions = new Float32Array(MAX_SKID_POINTS * 2 * 3);
    this.skidCount = 0;
    const skidGeo = new THREE.BufferGeometry();
    skidGeo.setAttribute('position', new THREE.BufferAttribute(this.skidPositions, 3));
    this.skidLines = new THREE.LineSegments(
      skidGeo,
      new THREE.LineBasicMaterial({ color: 0x14151a, transparent: true, opacity: 0.55 }),
    );
    this.skidLines.frustumCulled = false;
    scene.add(this.skidLines);
    this.lastTyrePos = new Map();

    // Particles: one Points pool for smoke (white), dust (tan) and sparks
    // (orange), distinguished by per-particle colour.
    this.particleData = [];
    const pGeo = new THREE.BufferGeometry();
    this.particlePositions = new Float32Array(MAX_PARTICLES * 3);
    this.particleColors = new Float32Array(MAX_PARTICLES * 3);
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePositions, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(this.particleColors, 3));
    this.points = new THREE.Points(pGeo, new THREE.PointsMaterial({
      size: 1.15,
      vertexColors: true,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      map: softCircleTexture(),
      alphaTest: 0.02,
    }));
    this.points.frustumCulled = false;
    scene.add(this.points);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particleData.push({ life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, grow: 0 });
      this.particlePositions[i * 3 + 1] = -50;
    }
    this.particleCursor = 0;
    this.shake = 0;
    this.slipstreamLines = makeSlipstreamLines(scene);
  }

  spawnParticle(x, y, z, color, spread, up, life) {
    const i = this.particleCursor;
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    const p = this.particleData[i];
    p.life = life;
    p.maxLife = life;
    p.vx = (Math.random() - 0.5) * spread;
    p.vy = up * (0.5 + Math.random() * 0.7);
    p.vz = (Math.random() - 0.5) * spread;
    this.particlePositions[i * 3] = x;
    this.particlePositions[i * 3 + 1] = y;
    this.particlePositions[i * 3 + 2] = z;
    const c = new THREE.Color(color);
    this.particleColors[i * 3] = c.r;
    this.particleColors[i * 3 + 1] = c.g;
    this.particleColors[i * 3 + 2] = c.b;
  }

  emitForCar(state, dt) {
    const fx = Math.sin(state.heading);
    const fz = Math.cos(state.heading);
    const lx = fz;
    const lz = -fx;
    const rearX = state.x - fx * 1.25;
    const rearZ = state.z - fz * 1.25;
    if (state.drifting && Math.abs(state.speed) > 8) {
      for (const side of [-0.8, 0.8]) {
        const tx = rearX + lx * side;
        const tz = rearZ + lz * side;
        this.addSkidSegment(state, side, tx, tz);
        if (Math.random() < 0.75) this.spawnParticle(tx, state.y + 0.3, tz, 0xf2f2ee, 1.4, 1.6, 0.7);
      }
    } else {
      this.lastTyrePos.delete(state);
    }
    if (state.surface === 'gravel' && Math.abs(state.speed) > 5 && Math.random() < 0.8) {
      this.spawnParticle(rearX, state.y + 0.35, rearZ, 0xb8a888, 2.4, 1.2, 0.6);
    }
    if (state.hitBarrier || state.contact) {
      renderCollisionSparks(this, state);
      this.shake = Math.min(1, this.shake + 0.55);
      state.contact = false;
    }
    if (state.boosting && Math.random() < 0.6) {
      this.spawnParticle(state.x - fx * 2.2, state.y + 0.45, state.z - fz * 2.2, 0x7fd8ff, 0.5, 0.2, 0.3);
    }
  }

  addSkidSegment(state, side, tx, tz) {
    const key = `${state.spec.id}-${side}`;
    const prev = this.lastTyrePos.get(key);
    if (prev && this.skidCount < MAX_SKID_POINTS) {
      const o = this.skidCount * 6;
      this.skidPositions[o] = prev.x;
      this.skidPositions[o + 1] = state.y + 0.05;
      this.skidPositions[o + 2] = prev.z;
      this.skidPositions[o + 3] = tx;
      this.skidPositions[o + 4] = state.y + 0.05;
      this.skidPositions[o + 5] = tz;
      this.skidCount += 1;
      this.skidLines.geometry.setDrawRange(0, this.skidCount * 2);
      this.skidLines.geometry.attributes.position.needsUpdate = true;
    }
    this.lastTyrePos.set(key, { x: tx, z: tz });
  }

  update(dt) {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particleData[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) { this.particlePositions[i * 3 + 1] = -50; continue; }
      this.particlePositions[i * 3] += p.vx * dt;
      this.particlePositions[i * 3 + 1] += p.vy * dt;
      this.particlePositions[i * 3 + 2] += p.vz * dt;
      p.vy *= Math.exp(-dt * 1.4);
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.shake *= Math.exp(-dt * 5.5);
  }

  updateSlipstream(playerState, sourceCar) {
    renderSpeedLinesAndSparks(this.slipstreamLines, playerState, sourceCar);
  }
}

// Soft round sprite so smoke reads as smoke, not as square cards.
function softCircleTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

function makeSlipstreamLines(scene) {
  const count = 26;
  const positions = new Float32Array(count * 2 * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.65 }));
  lines.frustumCulled = false;
  lines.visible = false;
  scene.add(lines);
  return { lines, positions, count };
}

// White airflow streaks curling off the car ahead while the player sits in
// its slipstream; hidden entirely outside the draft.
export function renderSpeedLinesAndSparks(holder, playerState, sourceCar) {
  const { lines, positions, count } = holder;
  if (!sourceCar) { lines.visible = false; return; }
  lines.visible = true;
  const fx = Math.sin(playerState.heading);
  const fz = Math.cos(playerState.heading);
  const lx = fz;
  const lz = -fx;
  for (let i = 0; i < count; i++) {
    const back = 2.5 + Math.random() * 9;
    const side = (Math.random() - 0.5) * 3.4;
    const x = sourceCar.x - fx * back + lx * side;
    const z = sourceCar.z - fz * back + lz * side;
    const y = sourceCar.y + 0.4 + Math.random() * 0.9;
    const len = 1.2 + Math.random() * 1.6;
    const o = i * 6;
    positions[o] = x; positions[o + 1] = y; positions[o + 2] = z;
    positions[o + 3] = x - fx * len; positions[o + 4] = y; positions[o + 5] = z - fz * len;
  }
  lines.geometry.attributes.position.needsUpdate = true;
}

export function renderCollisionSparks(effects, state) {
  for (let i = 0; i < 10; i++) {
    effects.spawnParticle(state.x, state.y + 0.5, state.z, 0xffa02e, 5.5, 2.6, 0.38);
  }
}

// Dynamic FOV: 62 degrees cruising, widening with speed and boost, plus a
// decaying impact shake. Returns the camera offset shake to apply.
export function computeSpeedFov(state) {
  const speedT = Math.min(1, Math.abs(state.speed) / 68);
  let fov = 62 + speedT * 10;
  if (state.boosting) fov += 6;
  if (state.slipstream) fov += 2;
  return fov;
}

export function cameraShakeOffset(shake, timeMs) {
  if (shake <= 0.01) return { x: 0, y: 0 };
  const t = timeMs / 38;
  return {
    x: Math.sin(t * 1.7) * 0.14 * shake,
    y: Math.cos(t * 2.3) * 0.1 * shake,
  };
}
