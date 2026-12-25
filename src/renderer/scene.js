// 3D view: glass cup, die, flight trail.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { DIE, FACES, stateAt, topFace } from './sim.js';

const CINNABAR = 0xc23b22;
const PAPER = 0xe9ecee;
const TRAIL = 90;
const PROFILE = [[4.35, 0], [4.7, 0.9], [5.05, 2.4], [5.0, 3.8], [4.6, 5.1], [4.2, 5.9], [4.25, 6.6], [4.7, 7.4], [4.75, 7.9]];

function pipLayout(n) {
  const a = 0.42;
  const spots = {
    1: [[0, 0]],
    2: [[-a, -a], [a, a]],
    3: [[-a, -a], [0, 0], [a, a]],
    4: [[-a, -a], [a, a], [-a, a], [a, -a]],
    5: [[-a, -a], [a, a], [-a, a], [a, -a], [0, 0]],
    6: [[-a, -a], [a, a], [-a, a], [a, -a], [-a, 0], [a, 0]],
  };
  return spots[n];
}

function makeDie() {
  const die = new THREE.Group();
  const body = new THREE.Mesh(
    new RoundedBoxGeometry(DIE * 2, DIE * 2, DIE * 2, 4, DIE * 0.2),
    new THREE.MeshPhysicalMaterial({ color: 0xfbfaf5, roughness: 0.32, clearcoat: 0.6 }),
  );
  body.castShadow = true;
  die.add(body);
  const ink = new THREE.MeshStandardMaterial({ color: 0x17202a, roughness: 0.4 });
  const red = new THREE.MeshStandardMaterial({ color: CINNABAR, roughness: 0.4 });
  for (const { n, v } of FACES) {
    const face = new THREE.Group();
    face.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), v);
    face.position.copy(v).multiplyScalar(DIE + 0.004);
    for (const [x, y] of pipLayout(n)) {
      const pip = new THREE.Mesh(new THREE.CircleGeometry(n === 1 ? 0.24 : 0.155, 24), n === 1 || n === 4 ? red : ink);
      pip.position.set(x, y, 0);
      face.add(pip);
    }
    die.add(face);
  }
  return die;
}

function makeCup() {
  const cup = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3(PROFILE.map(([r, y]) => new THREE.Vector3(r, y, 0)));
  const side = curve.getPoints(40);
  const glass = new THREE.Mesh(
    new THREE.LatheGeometry(side.map((p) => new THREE.Vector2(p.x, p.y)), 72),
    new THREE.MeshPhysicalMaterial({
      color: 0x9fb2bd, transparent: true, opacity: 0.2, roughness: 0.08, metalness: 0.35,
      side: THREE.DoubleSide, depthWrite: false,
    }),
  );
  cup.add(glass);
  const points = [];
  const put = (r, y, a) => points.push(r * Math.cos(a), y, r * Math.sin(a));
  for (let m = 0; m < 16; m++) {
    const a = (m / 16) * Math.PI * 2;
    for (let i = 0; i < side.length - 1; i++) { put(side[i].x, side[i].y, a); put(side[i + 1].x, side[i + 1].y, a); }
  }
  for (const i of [0, 7, 14, 21, 28, 34, 40]) {
    for (let s = 0; s < 64; s++) {
      put(side[i].x, side[i].y, (s / 64) * Math.PI * 2);
      put(side[i].x, side[i].y, ((s + 1) / 64) * Math.PI * 2);
    }
  }
  const lines = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  cup.add(new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: 0x5b7280, transparent: true, opacity: 0.45 })));
  return cup;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(30,150,150,.85)');
  grad.addColorStop(0.35, 'rgba(60,180,180,.4)');
  grad.addColorStop(1, 'rgba(90,200,200,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

const ease = (k) => k * k * (3 - 2 * k);
const clamp01 = (k) => Math.min(1, Math.max(0, k));

export class CupScene {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(PAPER);
    this.scene.fog = new THREE.Fog(PAPER, 36, 62);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    this.camera = new THREE.PerspectiveCamera(28, 1, 1, 120);

    const sun = new THREE.DirectionalLight(0xffffff, 2.1);
    sun.position.set(-7, 18, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9 });
    sun.shadow.radius = 5;
    this.scene.add(sun);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.ShadowMaterial({ opacity: 0.22 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
    const grid = new THREE.GridHelper(80, 40, 0xb3bdc4, 0xc8d0d5);
    grid.position.y = -0.01;
    this.scene.add(grid);

    this.die = makeDie();
    this.cup = makeCup();
    this.scene.add(this.die, this.cup);

    this.trail = new Line2(new LineGeometry(), new LineMaterial({ color: CINNABAR, linewidth: 2.6, transparent: true, opacity: 0.9 }));
    this.trail.frustumCulled = false;
    this.scene.add(this.trail);

    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, depthWrite: false }));
    this.scene.add(this.flash);
    this.resize();
  }

  resize() {
    const box = this.renderer.domElement.parentElement.getBoundingClientRect();
    if (!box.width || !box.height) return;
    this.width = box.width;
    this.height = box.height;
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.setSize(box.width, box.height, false);
    this.camera.aspect = box.width / box.height;
    // The cup should be fully visible in tall and in wide windows.
    const far = Math.max(33, 27 / this.camera.aspect);
    this.camera.position.set(far * 0.4, far * 0.58, far * 0.7);
    this.camera.lookAt(0, 4.4, 0);
    this.camera.updateProjectionMatrix();
    this.trail.material.resolution.set(box.width, box.height);
  }

  /** plan: { cover, first, last, reveal, track }. Returns which number is on top and where the label belongs. */
  draw(run, plan, t) {
    const place = (time) => {
      const s = stateAt(run, time);
      const c = plan.track.at(time);
      s.p.x += c.x;
      s.p.z += c.z;
      return s;
    };
    const now = place(t);
    this.die.position.copy(now.p);
    this.die.quaternion.copy(now.q);

    const down = ease(clamp01((t - plan.cover) / 0.45));
    const up = ease(clamp01((t - plan.reveal) / 0.5));
    const c = plan.track.at(t);
    this.cup.position.set(c.x + up * 5, (1 - down) * 12 + up * 12, c.z);
    this.cup.visible = down > 0 && up < 1;

    const shaking = t > plan.first && t < plan.last + 0.45;
    this.trail.visible = shaking;
    if (shaking) {
      const pos = [];
      for (let i = 0; i < TRAIL; i++) {
        const p = place(Math.max(plan.first, t - 0.4 + (0.4 * i) / (TRAIL - 1))).p;
        pos.push(p.x, p.y, p.z);
      }
      this.trail.geometry.setPositions(pos);
    }
    const seg = run.segments[now.hit];
    const age = t - seg.t0;
    this.flash.visible = age < 0.09;
    if (this.flash.visible) {
      const h = place(seg.t0);
      this.flash.position.copy(h.p);
      this.flash.material.opacity = 1 - age / 0.09;
      this.flash.scale.setScalar(2.5 + age * 40);
    }
    this.renderer.render(this.scene, this.camera);

    const s = now.p.clone().project(this.camera);
    return {
      speed: now.speed,
      top: topFace(now.q).n,
      x: ((s.x + 1) / 2) * this.width,
      y: ((1 - s.y) / 2) * this.height,
    };
  }
}
