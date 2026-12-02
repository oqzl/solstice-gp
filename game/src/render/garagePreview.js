// Live 3D previews for the garage cards: one shared offscreen
// renderer draws each car's mesh into its card's 2D canvas. The
// selected car's model slowly turntables; the rest hold a three-
// quarter pose. Runs only while the garage is on screen.

import * as THREE from 'three';
import { CAR_SPECS } from '../config/carSpecs.js';
import { buildCarMesh } from './carMeshFactory.js';

const VIEW_W = 440;
const VIEW_H = 280;

export class GaragePreviews {
  constructor() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setSize(VIEW_W, VIEW_H);
    this.renderer.setClearColor(0x000000, 0);
    this.camera = new THREE.PerspectiveCamera(34, VIEW_W / VIEW_H, 0.1, 60);
    this.camera.position.set(5.2, 2.9, 6.4);
    this.camera.lookAt(0, 0.5, 0);
    this.units = new Map(); // carId -> { scene, group, ctx }
    for (const spec of CAR_SPECS) {
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x1a2233, 1.5));
      const sun = new THREE.DirectionalLight(0xfff2d8, 2.4);
      sun.position.set(4, 7, 3);
      scene.add(sun);
      const fill = new THREE.DirectionalLight(0x88aaff, 0.7);
      fill.position.set(-5, 3, -4);
      scene.add(fill);
      // Soft fake shadow blob under the car.
      const blob = new THREE.Mesh(
        new THREE.CircleGeometry(2.9, 24),
        new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false }),
      );
      blob.rotation.x = -Math.PI / 2;
      blob.position.y = 0.02;
      blob.scale.set(0.72, 1.15, 1);
      scene.add(blob);
      const group = buildCarMesh(spec);
      group.rotation.y = -0.55;
      scene.add(group);
      this.units.set(spec.id, { scene, group, ctx: null });
    }
    this.selectedId = null;
  }

  // Point each unit at the canvas element inside its garage card.
  mount(rootEl) {
    for (const canvas of rootEl.querySelectorAll('canvas.cardPreview')) {
      const unit = this.units.get(canvas.dataset.car);
      if (unit) unit.ctx = canvas.getContext('2d');
    }
  }

  setSelected(carId) {
    this.selectedId = carId;
  }

  tick(dt) {
    const source = this.renderer.domElement;
    for (const [carId, unit] of this.units) {
      if (!unit.ctx) continue;
      if (carId === this.selectedId) {
        unit.group.rotation.y += dt * 0.9;
      }
      this.renderer.render(unit.scene, this.camera);
      const target = unit.ctx.canvas;
      unit.ctx.clearRect(0, 0, target.width, target.height);
      unit.ctx.drawImage(source, 0, 0, target.width, target.height);
    }
  }
}
