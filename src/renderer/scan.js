// 3D scan for Photospotting: turns a section of the picture into a rotatable point cloud.
import * as THREE from 'three';
import { rng } from './sim.js';

export class Scan {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.camera = new THREE.PerspectiveCamera(26, 1, 1, 6000);
    this.scan = new THREE.Scene();
    this.scan.background = new THREE.Color(0x04131c);
  }

  /** Point cloud of a box. The front is made from the marked section of the picture. */
  setImage(image) {
    const rand = rng(7);
    const { width: w, height: h, data } = image;
    const lum = new Float32Array(w * h);
    for (let i = 0; i < lum.length; i++) lum[i] = (data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11) / 255;
    const pos = [], col = [];
    const aspect = w / h;
    const H = 10, W = Math.min(14, Math.max(6, H * aspect)), D = 4;
    for (let i = 0; i < 60000; i++) {
      const x = Math.floor(1 + rand() * (w - 2)), y = Math.floor(1 + rand() * (h - 2));
      const e = Math.abs(lum[y * w + x + 1] - lum[y * w + x - 1]) + Math.abs(lum[(y + 1) * w + x] - lum[(y - 1) * w + x]);
      if (rand() > 0.16 + e * 3.5) continue;
      // Dark spots such as windows lie a little deeper: a rough depth estimate from brightness.
      pos.push((x / w - 0.5) * W, (0.5 - y / h) * H, D / 2 - (1 - lum[y * w + x]) * 0.7);
      const b = 0.35 + e * 2.2 + lum[y * w + x] * 0.35;
      col.push(0.28 * b, 0.86 * b, 0.86 * b);
    }
    for (let i = 0; i < 14000; i++) {
      const a = rand() * 2 - 1, y = (rand() - 0.5) * H, side = rand() < 0.4;
      pos.push(...(side ? [Math.sign(a) * W / 2, y, (rand() - 0.5) * D] : [a * W / 2, H / 2, (rand() - 0.5) * D]));
      col.push(0.08, 0.3, 0.33);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.cloud = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.12, vertexColors: true }));
    this.cage = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(W, H, D)), new THREE.LineBasicMaterial({ color: 0x9ff0f0, transparent: true, opacity: 0.6 }));
    this.model = new THREE.Group();
    this.model.add(this.cloud, this.cage);
    this.scan.clear();
    this.scan.add(this.model);
  }

  fit() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h || (w === this.w && h === this.h)) return;
    this.w = w;
    this.h = h;
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  draw(built, turn) {
    this.cloud.geometry.setDrawRange(0, Math.floor(this.cloud.geometry.attributes.position.count * built));
    this.model.rotation.y = turn;
    this.camera.position.set(0, 3.5, 31 / Math.min(1, this.camera.aspect));
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();
    this.renderer.render(this.scan, this.camera);
  }

  dispose() {
    this.scan.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
