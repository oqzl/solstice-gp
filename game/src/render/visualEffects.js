// SOLSTICE GP — visual effects.
// Skid marks that persist on the asphalt, soft-sprite particles for
// tyre smoke, gravel dust and contact sparks, plus the speed-feel math
// (dynamic FOV and camera shake) shared by the scene and the HUD.

import * as THREE from 'three';

// Speed feel: the camera opens up as the car gains speed, and opens
// further under boost. speedRatio is 0..1 of the car's top speed.
export function computeSpeedFov(speedRatio, boosting) {
  const base = 62;
  const stretch = Math.min(1, Math.max(0, speedRatio)) * 13;
  return base + stretch + (boosting ? 5 : 0);
}

export function computeCameraShake(railHit, contactHit, offRoad, speed) {
  let shake = 0;
  if (railHit > 0) shake += railHit * 0.14;
  if (contactHit > 0) shake += contactHit * 0.1;
  if (offRoad && speed > 8) shake += 0.03;
  return shake;
}

function softCircleTexture(inner = 'rgba(255,255,255,1)') {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

const MAX_SKID_POINTS = 4200;
const MAX_PARTICLES = 900;

export class VisualEffects {
  constructor(scene) {
    // Skid marks: a line-strip buffer that grows as tyres slide.
    this.skidPositions = new Float32Array(MAX_SKID_POINTS * 3);
    this.skidCount = 0;
    const skidGeo = new THREE.BufferGeometry();
    skidGeo.setAttribute('position', new THREE.BufferAttribute(this.skidPositions, 3));
    this.skidLine = new THREE.LineSegments(
      skidGeo,
      new THREE.LineBasicMaterial({ color: 0x0c0c0e, transparent: true, opacity: 0.55 }),
    );
    this.skidLine.frustumCulled = false;
    scene.add(this.skidLine);
    this.lastSkid = new Map();

    // Particles: one Points cloud, per-particle life in a side table.
    this.particlePositions = new Float32Array(MAX_PARTICLES * 3);
    this.particleColors = new Float32Array(MAX_PARTICLES * 3);
    this.particles = [];
    const partGeo = new THREE.BufferGeometry();
    partGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePositions, 3));
    partGeo.setAttribute('color', new THREE.BufferAttribute(this.particleColors, 3));
    this.particlePoints = new THREE.Points(partGeo, new THREE.PointsMaterial({
      size: 1.6,
      map: softCircleTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      sizeAttenuation: true,
    }));
    this.particlePoints.frustumCulled = false;
    scene.add(this.particlePoints);
  }

  addSkidSegment(carId, x, y, z) {
    const last = this.lastSkid.get(carId);
    if (last) {
      if (this.skidCount + 2 <= MAX_SKID_POINTS) {
        const i = this.skidCount * 3;
        this.skidPositions[i] = last.x;
        this.skidPositions[i + 1] = last.y;
        this.skidPositions[i + 2] = last.z;
        this.skidPositions[i + 3] = x;
        this.skidPositions[i + 4] = y + 0.04;
        this.skidPositions[i + 5] = z;
        this.skidCount += 2;
        this.skidLine.geometry.setDrawRange(0, this.skidCount);
        this.skidLine.geometry.attributes.position.needsUpdate = true;
      }
    }
    this.lastSkid.set(carId, { x, y: y + 0.04, z });
  }

  clearSkid(carId) {
    this.lastSkid.delete(carId);
  }

  spawnParticle(x, y, z, vx, vy, vz, life, color) {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    this.particles.push({
      x, y, z, vx, vy, vz, life, maxLife: life,
      r: ((color >> 16) & 255) / 255,
      g: ((color >> 8) & 255) / 255,
      b: (color & 255) / 255,
    });
  }

  // Per-frame emitters driven by each car's physics state.
  emitForCar(carId, state) {
    const sinH = Math.sin(state.heading);
    const cosH = Math.cos(state.heading);
    const rearX = state.x - sinH * 1.5;
    const rearZ = state.z - cosH * 1.5;
    const sliding = Math.abs(state.velLateral) > 2.2 || state.drifting;
    if (sliding && Math.abs(state.velForward) > 6) {
      this.addSkidSegment(carId, rearX, state.y + 0.03, rearZ);
      if (Math.random() < 0.65) {
        this.spawnParticle(
          rearX, state.y + 0.25, rearZ,
          (Math.random() - 0.5) * 1.4, 1 + Math.random() * 1.4, (Math.random() - 0.5) * 1.4,
          0.55 + Math.random() * 0.4, 0xe8e8e8,
        );
      }
    } else {
      this.clearSkid(carId);
    }
    if (state.surface === 'gravel' && Math.abs(state.velForward) > 5 && Math.random() < 0.7) {
      this.spawnParticle(
        state.x, state.y + 0.2, state.z,
        (Math.random() - 0.5) * 2.4, 1.6 + Math.random() * 1.6, (Math.random() - 0.5) * 2.4,
        0.5 + Math.random() * 0.4, 0xb09a6a,
      );
    }
    if ((state.railHit > 0.6 || state.contactHit > 0.6) && Math.random() < 0.8) {
      for (let i = 0; i < 3; i += 1) {
        this.spawnParticle(
          state.x, state.y + 0.5, state.z,
          (Math.random() - 0.5) * 5, Math.random() * 3.4, (Math.random() - 0.5) * 5,
          0.28 + Math.random() * 0.2, 0xffa02e,
        );
      }
    }
  }

  update(dt) {
    const alive = [];
    for (const p of this.particles) {
      p.life -= dt;
      if (p.life <= 0) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy -= 1.1 * dt;
      alive.push(p);
    }
    this.particles = alive;
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      const p = this.particles[i];
      const j = i * 3;
      if (p) {
        this.particlePositions[j] = p.x;
        this.particlePositions[j + 1] = p.y;
        this.particlePositions[j + 2] = p.z;
        const fade = p.life / p.maxLife;
        this.particleColors[j] = p.r * fade;
        this.particleColors[j + 1] = p.g * fade;
        this.particleColors[j + 2] = p.b * fade;
      } else {
        this.particlePositions[j + 1] = -100;
      }
    }
    this.particlePoints.geometry.attributes.position.needsUpdate = true;
    this.particlePoints.geometry.attributes.color.needsUpdate = true;
  }
}

// Slipstream streaks: short white lines in the wake of a car being
// drafted. Kept as a tiny pool of line segments toggled per frame.
export class SlipstreamStreaks {
  constructor(scene) {
    this.lines = [];
    const mat = new THREE.LineBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.5,
    });
    for (let i = 0; i < 10; i += 1) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const line = new THREE.Line(geo, mat);
      line.visible = false;
      line.frustumCulled = false;
      scene.add(line);
      this.lines.push(line);
    }
  }

  showFor(state) {
    const sinH = Math.sin(state.heading);
    const cosH = Math.cos(state.heading);
    this.lines.forEach((line, i) => {
      const back = 3 + i * 1.7;
      const side = ((i % 3) - 1) * 0.8;
      const x = state.x - sinH * back + cosH * side;
      const z = state.z - cosH * back - sinH * side;
      const pos = line.geometry.attributes.position.array;
      pos[0] = x; pos[1] = state.y + 0.6; pos[2] = z;
      pos[3] = x - sinH * 1.6; pos[4] = state.y + 0.6; pos[5] = z - cosH * 1.6;
      line.geometry.attributes.position.needsUpdate = true;
      line.visible = true;
    });
  }

  hide() {
    for (const line of this.lines) line.visible = false;
  }
}
