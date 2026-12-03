// SOLSTICE GP — title-screen showcase.
// The title used to be text on black. Now the machines themselves
// hold the screen: one car on a showroom turntable, lit like the
// garage previews, slowly rotating; every few seconds the light
// dips and the next machine takes the stage. One shared offscreen
// renderer, drawn into the title's 2D canvas, only while the title
// is on screen.

import * as THREE from 'three';
import { CAR_SPECS } from '../config/carSpecs.js';
import { buildCarMesh } from './carMeshFactory.js';

const VIEW_W = 880;
const VIEW_H = 520;
const SHOW_SECONDS = 5.2; // per car, including the light dip
const DIP_SECONDS = 0.5;

export class TitleShowcase {
  constructor() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setSize(VIEW_W, VIEW_H);
    this.renderer.setClearColor(0x000000, 0);
    this.camera = new THREE.PerspectiveCamera(32, VIEW_W / VIEW_H, 0.1, 60);
    this.camera.position.set(5.4, 2.1, 6.6);
    this.camera.lookAt(0, 0.45, 0);
    this.units = [];
    for (const spec of CAR_SPECS) {
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x1a2233, 1.6));
      const sun = new THREE.DirectionalLight(0xfff2d8, 2.6);
      sun.position.set(4, 7, 3);
      scene.add(sun);
      const fill = new THREE.DirectionalLight(0x88aaff, 0.8);
      fill.position.set(-5, 3, -4);
      scene.add(fill);
      // Showroom stage: a soft shadow blob and a thin gold ring the
      // car turns inside, so the black reads as a stage, not a void.
      const blob = new THREE.Mesh(
        new THREE.CircleGeometry(2.9, 24),
        new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false }),
      );
      blob.rotation.x = -Math.PI / 2;
      blob.position.y = 0.02;
      blob.scale.set(0.72, 1.15, 1);
      scene.add(blob);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(3.05, 3.14, 48),
        new THREE.MeshBasicMaterial({ color: 0xffd60a, transparent: true, opacity: 0.4, depthWrite: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.03;
      scene.add(ring);
      const group = buildCarMesh(spec);
      group.rotation.y = -0.55;
      scene.add(group);
      this.units.push({ scene, group });
    }
    this.index = 0;
    this.t = 0;
    this.ctx = null;
  }

  mount(canvas) {
    this.ctx = canvas.getContext('2d');
  }

  tick(dt) {
    if (!this.ctx) return;
    this.t += dt;
    if (this.t >= SHOW_SECONDS) {
      this.t = 0;
      this.index = (this.index + 1) % this.units.length;
    }
    const unit = this.units[this.index];
    unit.group.rotation.y += dt * 0.7;
    this.renderer.render(unit.scene, this.camera);
    // The light dip: alpha falls to zero at both ends of the slot,
    // so the swap between cars happens in the dark.
    const edge = Math.min(this.t, SHOW_SECONDS - this.t);
    const alpha = Math.max(0, Math.min(1, edge / DIP_SECONDS));
    const target = this.ctx.canvas;
    this.ctx.clearRect(0, 0, target.width, target.height);
    this.ctx.globalAlpha = alpha;
    this.ctx.drawImage(this.renderer.domElement, 0, 0, target.width, target.height);
    this.ctx.globalAlpha = 1;
  }
}
