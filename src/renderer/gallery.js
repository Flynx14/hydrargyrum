// Gallery: every tool is its own figure of liquid mercury in front of cinnabar red,
// the ore that mercury is extracted from.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { FACES } from './sim.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Material ---------- */

function mercury(clock, swell = 1) {
  const wobble = { value: 0.012 };
  const m = new THREE.MeshPhysicalMaterial({ color: 0xe9eef1, metalness: 1, roughness: 0.07 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = clock;
    s.uniforms.uWobble = wobble;
    // A wave runs across the surface. Its derivative tilts the normals too, otherwise nothing reflects.
    s.vertexShader = 'uniform float uTime;\nuniform float uWobble;\n' + s.vertexShader
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        vec3 wa = position * vec3(3.1, 4.2, 3.6) + uTime * vec3(1.3, 1.7, 1.1);
        vec3 wg = uWobble * vec3(3.1, 4.2, 3.6) * cos(wa);
        objectNormal = normalize(objectNormal - (wg - dot(wg, objectNormal) * objectNormal));`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed += normal * uWobble * ${swell.toFixed(1)} * (sin(wa.x) + sin(wa.y) + sin(wa.z));`);
  };
  m.customProgramCacheKey = () => `quecksilber${swell}`;
  m.userData.wobble = wobble;
  return m;
}

// Studio with red walls, bright light panels and dark flags: this is what makes the metal shine.
function studio(renderer) {
  const room = new THREE.Scene();
  const add = (color, power, w, h, x, y, z) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    p.position.set(x, y, z);
    p.lookAt(0, 0, 0);
    room.add(p);
  };
  // A silvery gradient all around, so that every surface is brighter than the gallery background.
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 256;
  const x = c.getContext('2d');
  const sky = x.createLinearGradient(0, 0, 0, 256);
  for (const [at, col] of [[0, '#ffffff'], [0.3, '#c9d2d8'], [0.47, '#8c9aa3'], [0.52, '#3a2a28'], [0.6, '#8a2f1e'], [0.8, '#d8583a'], [1, '#f0a48e']]) sky.addColorStop(at, col);
  x.fillStyle = sky;
  x.fillRect(0, 0, 8, 256);
  const dome = new THREE.CanvasTexture(c);
  dome.colorSpace = THREE.SRGBColorSpace;
  room.add(new THREE.Mesh(new THREE.SphereGeometry(20, 48, 32), new THREE.MeshBasicMaterial({ map: dome, side: THREE.BackSide })));
  add(0xffffff, 7, 8, 2.4, 0, 8, 4);
  add(0xffffff, 3, 2.4, 9, -8, 1, 5);
  add(0xe8eef2, 1.5, 6, 5, 3.5, 3.5, 9);
  add(0xffffff, 4, 1, 7, 8, 1, 3);
  add(0x120807, 1, 1.2, 9, -4.6, 0, 8);
  add(0x120807, 1, 1, 9, 7, 0, 5.4);
  const g = new THREE.PMREMGenerator(renderer);
  return g.fromScene(room, 0.015).texture;
}

/* ---------- Figures ---------- */

const mesh = (geo, mat, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
};
const lathe = (points, seg = 96) => new THREE.LatheGeometry(new THREE.SplineCurve(points.map(([x, y]) => new THREE.Vector2(x, y))).getPoints(80), seg);

function dieForm(mat, dark) {
  const g = new THREE.Group();
  g.add(mesh(new RoundedBoxGeometry(1.5, 1.5, 1.5, 12, 0.26), mat));
  const spots = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, 1], [-1, 1], [1, -1]], 5: [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]], 6: [[-1, -1], [1, 1], [-1, 1], [1, -1], [-1, 0], [1, 0]] };
  for (const { n, v } of FACES) {
    const face = new THREE.Group();
    face.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), v);
    face.position.copy(v).multiplyScalar(0.755);
    for (const [x, y] of spots[n]) {
      const pip = mesh(new THREE.SphereGeometry(0.13, 24, 16), dark, x * 0.38, y * 0.38, 0);
      pip.scale.z = 0.25;
      face.add(pip);
    }
    g.add(face);
  }
  g.rotation.set(0.5, 0.6, 0.1);
  return g;
}

function vaultForm(mat, dark, still) {
  const g = new THREE.Group();
  const door = mesh(lathe([[0.01, 0.2], [0.55, 0.2], [0.72, 0.16], [0.8, 0.28], [0.98, 0.3], [1.06, 0.18], [1.06, -0.16], [0.98, -0.26], [0.01, -0.26]]), mat);
  door.rotation.x = Math.PI / 2;
  g.add(door);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.add(mesh(new THREE.SphereGeometry(0.055, 20, 14), dark, Math.cos(a) * 0.89, Math.sin(a) * 0.89, 0.3));
  }
  const wheel = new THREE.Group();
  wheel.add(mesh(new THREE.TorusGeometry(0.42, 0.055, 24, 72), still));
  for (let i = 0; i < 3; i++) {
    const bar = mesh(new THREE.CapsuleGeometry(0.045, 1.05, 8, 20), still);
    bar.rotation.z = (i / 3) * Math.PI;
    wheel.add(bar);
  }
  wheel.add(mesh(new THREE.SphereGeometry(0.14, 32, 24), still));
  wheel.position.z = 0.46;
  g.add(wheel);
  g.userData.turn = wheel;
  return g;
}

function eyeForm(mat, dark) {
  const g = new THREE.Group();
  const lid = new THREE.Shape();
  lid.moveTo(-1.3, 0);
  lid.bezierCurveTo(-0.6, 0.95, 0.6, 0.95, 1.3, 0);
  lid.bezierCurveTo(0.6, -0.95, -0.6, -0.95, -1.3, 0);
  const slit = new THREE.Path();
  slit.moveTo(-0.95, 0);
  slit.bezierCurveTo(-0.45, 0.6, 0.45, 0.6, 0.95, 0);
  slit.bezierCurveTo(0.45, -0.6, -0.45, -0.6, -0.95, 0);
  lid.holes.push(slit);
  const geo = new THREE.ExtrudeGeometry(lid, { depth: 0.14, bevelEnabled: true, bevelSize: 0.09, bevelThickness: 0.12, bevelSegments: 10, curveSegments: 48 });
  geo.translate(0, 0, -0.07);
  g.add(mesh(geo, mat));
  const ball = new THREE.Group();
  ball.add(mesh(new THREE.SphereGeometry(0.43, 64, 48), mat));
  const pupil = mesh(new THREE.SphereGeometry(0.2, 40, 24), dark, 0, 0, 0.36);
  pupil.scale.z = 0.5;
  ball.add(pupil);
  g.add(ball);
  g.userData.look = ball;
  return g;
}

function rotorForm(mat, dark) {
  const g = new THREE.Group();
  const gear = (r) => {
    const s = new THREE.Shape();
    const teeth = 26; // one tooth per letter
    for (let i = 0; i <= teeth * 4; i++) {
      const a = (i / (teeth * 4)) * Math.PI * 2;
      const q = i % 4 < 2 ? r : r * 0.9;
      s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q);
    }
    s.holes.push(new THREE.Path().absarc(0, 0, r * 0.45, 0, Math.PI * 2, true));
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.2, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.04, bevelSegments: 4, curveSegments: 48 });
    geo.translate(0, 0, -0.1);
    return geo;
  };
  const gears = [-0.52, 0, 0.52].map((z, i) => {
    const m = mesh(gear(0.92), mat, 0, 0, z);
    m.rotation.z = i * 0.4;
    g.add(m);
    return m;
  });
  const axle = mesh(new THREE.CapsuleGeometry(0.14, 1.9, 12, 32), mat);
  axle.rotation.x = Math.PI / 2;
  g.add(axle);
  for (const z of [-0.26, 0.26]) {
    const ring = mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.2, 64), dark, 0, 0, z);
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
  }
  g.userData.gears = gears;
  return g;
}

function hornForm(mat, dark) {
  const g = new THREE.Group();
  const bell = mesh(lathe([[1.1, 0.95], [0.98, 0.8], [0.62, 0.42], [0.34, 0], [0.2, -0.5], [0.13, -1.0], [0.14, -1.18]]), mat.clone());
  bell.material.side = THREE.DoubleSide;
  bell.material.onBeforeCompile = mat.onBeforeCompile;
  bell.material.customProgramCacheKey = mat.customProgramCacheKey;
  bell.rotation.z = -Math.PI / 2;
  g.add(bell);
  const lip = mesh(new THREE.TorusGeometry(1.1, 0.055, 20, 96), mat, 0.95, 0, 0);
  lip.rotation.y = Math.PI / 2;
  g.add(lip);
  g.add(mesh(new THREE.SphereGeometry(0.23, 32, 24), mat, -1.25, 0, 0));
  g.add(mesh(new THREE.SphereGeometry(0.17, 32, 24), dark, 0.05, 0, 0));
  return g;
}

function frameForm(mat, dark, still) {
  const g = new THREE.Group();
  const box = (w, h, r, S = THREE.Shape) => {
    const s = new S();
    s.moveTo(-w + r, -h);
    s.lineTo(w - r, -h); s.quadraticCurveTo(w, -h, w, -h + r);
    s.lineTo(w, h - r); s.quadraticCurveTo(w, h, w - r, h);
    s.lineTo(-w + r, h); s.quadraticCurveTo(-w, h, -w, h - r);
    s.lineTo(-w, -h + r); s.quadraticCurveTo(-w, -h, -w + r, -h);
    return s;
  };
  const rim = box(1.12, 0.9, 0.12);
  rim.holes.push(box(0.84, 0.62, 0.05, THREE.Path));
  const geo = new THREE.ExtrudeGeometry(rim, { depth: 0.12, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.12, bevelSegments: 10, curveSegments: 20 });
  geo.translate(0, 0, -0.06);
  g.add(mesh(geo, mat));
  g.add(mesh(new THREE.BoxGeometry(1.75, 1.3, 0.05), dark, 0, 0, -0.08));
  // There is a keyhole inside the picture.
  g.add(mesh(new THREE.SphereGeometry(0.2, 40, 28), still, 0, 0.12, 0.02));
  g.add(mesh(new THREE.CylinderGeometry(0.07, 0.17, 0.42, 40), still, 0, -0.18, 0.02));
  return g;
}

function pinForm(mat, dark) {
  const g = new THREE.Group();
  const drop = [[0.001, -1.15], [0.1, -0.98], [0.32, -0.52], [0.6, -0.05], [0.72, 0.38], [0.6, 0.78], [0.32, 1.0], [0.001, 1.06]];
  g.add(mesh(lathe(drop), mat));
  const eye = mesh(new THREE.SphereGeometry(0.3, 40, 28), dark, 0, 0.36, 0.56);
  eye.scale.z = 0.6;
  g.add(eye);
  const ring = mesh(new THREE.TorusGeometry(0.62, 0.045, 20, 90), mat, 0, -1.08, 0);
  ring.rotation.x = Math.PI / 2;
  g.add(ring);
  return g;
}

export const FORMS = {
  frame: frameForm, pin: pinForm, die: dieForm, vault: vaultForm, eye: eyeForm, rotor: rotorForm, horn: hornForm,
};

/* ---------- Scene ---------- */

// Places of the figures: [x, y, z, size, base rotation]
const PLACES = [
  [-5.1, 1.95, 0, 0.92, 0],
  [-1.75, 1.95, 0, 0.92, -0.15],
  [1.75, 1.95, 0, 0.98, 0.3],
  [5.1, 1.95, 0, 0.82, -0.75],
  [-3.5, -1.5, 0.4, 0.88, 0.35],
  [0, -1.5, 0.4, 0.92, -0.25],
  [3.5, -1.5, 0.4, 0.88, 0.95],
];
const HALF_WIDTH = 6.7;
const HALF_HEIGHT = 4;

export class Gallery {
  /** tools: [{ id, name, form }], onOpen(id) */
  constructor(canvas, labels, tools, onOpen) {
    this.canvas = canvas;
    this.onOpen = onOpen;
    this.clock = { value: 0 };
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene = new THREE.Scene();
    this.scene.environment = studio(this.renderer);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);
    this.pointer = new THREE.Vector2(0, 0);
    this.ray = new THREE.Raycaster();
    const dark = new THREE.MeshPhysicalMaterial({ color: 0x5c1208, metalness: 0.6, roughness: 0.25 });

    const still = mercury(this.clock, 0);
    this.items = tools.map((tool, i) => {
      const [x, y, z, size, yaw] = PLACES[i];
      // Figures with hard edges do not swell, otherwise the edges tear open. Only the shine flows.
      const mat = mercury(this.clock, ['eye', 'rotor', 'frame'].includes(tool.form) ? 0 : 1);
      const form = FORMS[tool.form](mat, dark, still);
      const holder = new THREE.Group();
      holder.add(form);
      holder.position.set(x, y, z);
      this.scene.add(holder);
      const button = document.createElement('button');
      button.innerHTML = `<b></b><span></span>`;
      button.firstChild.textContent = tool.name;
      button.lastChild.textContent = tool.line;
      const item = { tool, form, holder, button, mat, size, yaw, heat: 0, hot: false, phase: i * 1.7 };
      button.onclick = () => this.pick(item);
      button.onfocus = () => { item.focus = true; };
      button.onblur = () => { item.focus = false; };
      button.onpointerenter = () => { item.over = true; };
      button.onpointerleave = () => { item.over = false; };
      labels.append(button);
      return item;
    });

    canvas.addEventListener('pointermove', (e) => {
      this.aim(e);
      this.hover = this.hit();
      canvas.style.cursor = this.hover ? 'pointer' : 'default';
    });
    canvas.addEventListener('pointerleave', () => { this.hover = null; });
    canvas.addEventListener('click', (e) => {
      this.aim(e);
      const item = this.hit();
      if (item) this.pick(item);
    });
  }

  aim(e) {
    const b = this.canvas.getBoundingClientRect();
    this.pointer.set(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2);
  }

  hit() {
    this.ray.setFromCamera(this.pointer, this.camera);
    const [first] = this.ray.intersectObjects(this.items.map((i) => i.holder), true);
    if (!first) return null;
    return this.items.find((i) => {
      let o = first.object;
      while (o && o !== i.holder) o = o.parent;
      return Boolean(o);
    });
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const t = Math.tan((this.camera.fov * Math.PI) / 360);
    this.distance = Math.max(HALF_WIDTH / (t * this.camera.aspect), HALF_HEIGHT / t);
    this.camera.updateProjectionMatrix();
    this.w = w;
    this.h = h;
  }

  start() {
    this.opening = null;
    this.last = performance.now();
    this.resize();
    cancelAnimationFrame(this.raf);
    const loop = (now) => {
      this.raf = requestAnimationFrame(loop);
      this.draw(Math.min(0.05, (now - this.last) / 1000));
      this.last = now;
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.raf);
  }

  pick(item) {
    if (this.opening) return;
    if (calm) return this.onOpen(item.tool.id);
    this.opening = { item, k: 0 };
  }

  draw(dt) {
    this.clock.value += calm ? 0 : dt;
    const t = this.clock.value;
    this.camera.position.x += (this.pointer.x * 0.5 - this.camera.position.x) * Math.min(1, dt * 4);
    this.camera.position.y += (this.pointer.y * 0.3 - this.camera.position.y) * Math.min(1, dt * 4);
    this.camera.position.z = this.distance;
    this.camera.lookAt(0, -0.12, 0);

    if (this.opening) this.opening.k = Math.min(1, this.opening.k + dt / 0.55);
    for (const it of this.items) {
      const on = it === this.hover || it.focus || it.over || it === this.opening?.item;
      it.heat += ((on ? 1 : 0) - it.heat) * Math.min(1, dt * 6);
      it.button.classList.toggle('on', on);
      it.mat.userData.wobble.value = 0.01 + it.heat * 0.016;
      const pose = it.holder;
      pose.rotation.y = it.yaw + Math.sin(t * 0.5 + it.phase) * 0.22 + it.heat * Math.sin(t * 1.6) * 0.25;
      pose.rotation.x = Math.sin(t * 0.37 + it.phase) * 0.08;
      const own = it.form.userData;
      if (own.turn) own.turn.rotation.z -= dt * (0.15 + it.heat * 2.4);
      own.gears?.forEach((g, i) => { g.rotation.z += dt * (0.12 + it.heat * 1.4) * (i % 2 ? -1 : 1); });
      if (own.look) {
        // The eye follows the mouse pointer.
        own.look.rotation.y += (this.pointer.x * 0.7 - pose.rotation.y - own.look.rotation.y) * Math.min(1, dt * 5);
        own.look.rotation.x += (-this.pointer.y * 0.5 - own.look.rotation.x) * Math.min(1, dt * 5);
      }
      let scale = it.size * (1 + it.heat * 0.09);
      const [x, y, z] = PLACES[this.items.indexOf(it)];
      pose.position.set(x, y + Math.sin(t * 0.8 + it.phase) * 0.07, z);
      if (this.opening) {
        const k = this.opening.k ** 2 * (3 - 2 * this.opening.k);
        if (this.opening.item === it) {
          pose.position.lerp(new THREE.Vector3(0, 0, this.distance * 0.62), k);
          scale *= 1 + k * 1.3;
        } else scale *= 1 - k;
      }
      pose.scale.setScalar(Math.max(0.001, scale));

      const s = new THREE.Vector3(x, y - 1.33, z).project(this.camera);
      it.button.style.transform = `translate(-50%, 0) translate(${(((s.x + 1) / 2) * this.w).toFixed(1)}px, ${(((1 - s.y) / 2) * this.h).toFixed(1)}px)`;
    }
    this.renderer.render(this.scene, this.camera);
    if (this.opening?.k === 1) {
      const { id } = this.opening.item.tool;
      this.opening = null;
      this.onOpen(id);
    }
  }
}
