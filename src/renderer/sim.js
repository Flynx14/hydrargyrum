// Flight model for the die in the cup. Every contact falls exactly on a hit that was heard.
// Between two hits the die flies from wall to wall with constant spin.
// Units: centimetres and seconds.
import { Quaternion, Vector3 } from 'three';

export const DIE = 0.8; // half the edge length
export const CUP = { radius: 3.9, height: 7.6 };
const REST_GAP = 0.13; // longer pauses mean the die is at rest
const SETTLE = 0.09;
const G = 981;

// Opposite faces add up to 7.
export const FACES = [
  { n: 1, v: new Vector3(0, 1, 0) },
  { n: 6, v: new Vector3(0, -1, 0) },
  { n: 2, v: new Vector3(0, 0, 1) },
  { n: 5, v: new Vector3(0, 0, -1) },
  { n: 3, v: new Vector3(1, 0, 0) },
  { n: 4, v: new Vector3(-1, 0, 0) },
];
const UP = new Vector3(0, 1, 0);

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function fingerprint(hits) {
  let h = 2166136261;
  for (const { t, s } of hits) {
    h = Math.imul(h ^ Math.round(t * 1000), 16777619);
    h = Math.imul(h ^ Math.round(s * 255), 16777619);
  }
  return h >>> 0;
}

export function topFace(q) {
  let best = FACES[0];
  let most = -2;
  const v = new Vector3();
  for (const f of FACES) {
    const y = v.copy(f.v).applyQuaternion(q).y;
    if (y > most) { most = y; best = f; }
  }
  return best;
}

/** Nearest orientation in which the die lies flat. */
export function flatten(q) {
  const up = topFace(q).v.clone().applyQuaternion(q);
  return new Quaternion().setFromUnitVectors(up, UP).multiply(q).normalize();
}

const spin = (axis, angle) => new Quaternion().setFromAxisAngle(axis, angle);

function supportHeight(q) {
  const v = new Vector3();
  let h = 0;
  for (const i of [0, 2, 4]) h += Math.abs(v.copy(FACES[i].v).applyQuaternion(q).y);
  return h * DIE;
}

function pointOnCup(rand, floorOnly) {
  const angle = rand() * Math.PI * 2;
  const wall = CUP.radius - DIE * 1.3;
  const kind = rand();
  if (floorOnly || kind < 0.24) {
    const r = Math.sqrt(rand()) * wall * (floorOnly ? 0.7 : 1);
    return new Vector3(Math.cos(angle) * r, DIE, Math.sin(angle) * r);
  }
  if (kind > 0.93) {
    const r = rand() * wall * 0.8;
    return new Vector3(Math.cos(angle) * r, CUP.height - DIE * 1.4, Math.sin(angle) * r);
  }
  return new Vector3(Math.cos(angle) * wall, DIE + rand() * 4.6, Math.sin(angle) * wall);
}

/**
 * hits: [{t, s}], push: (t) => {x, z} direction of the cup movement (length 0..1)
 * seed: number of the run. The sound reveals when and how hard a hit was, but not where on
 * the wall it happened and not the spin. Both are therefore drawn anew for each run.
 */
export function simulate(hits, { startTop, push = () => ({ x: 0, z: 0 }), seed = 0 }) {
  const rand = rng(fingerprint(hits) ^ Math.imul(seed, 0x9e3779b1));
    const top = startTop ?? (seed % 6) + 1; // unknown start: every number in turn

  const face = FACES.find((f) => f.n === top).v;
  let q = new Quaternion().setFromUnitVectors(face, UP);
  q.premultiply(spin(UP, 0.5));
  let p = new Vector3(0, DIE, 0);
  const segments = [{ t0: -Infinity, t1: hits[0].t, p0: p, p1: p, q0: q, rest: true, w: 0, axis: UP, speed: 0 }];

  for (let i = 0; i < hits.length; i++) {
    const { t, s } = hits[i];
    const next = hits[i + 1];
    const gap = next ? Math.max(0.004, next.t - t) : Infinity;
    if (gap > REST_GAP) {
      // This hit is the landing, after it the die is at rest.
      const ground = p.clone();
      ground.y = DIE;
      const flat = flatten(q);
      segments.push({ t0: t, t1: next ? next.t : Infinity, p0: p, p1: ground, q0: q, q1: flat, rest: true, speed: 0 });
      p = ground;
      q = flat;
      continue;
    }
    const afterNext = hits[i + 2];
    const landing = !afterNext || afterNext.t - next.t > REST_GAP;
    const want = (110 + 260 * s) * gap;
    const dir = push(t);
    const target = new Vector3();
    let bestScore = Infinity;
    for (let k = 0; k < 24; k++) {
      const c = pointOnCup(rand, landing);
      const dx = c.x - p.x, dz = c.z - p.z;
      const d = c.distanceTo(p);
      const along = (dx * dir.x + dz * dir.z) / (d + 1e-6);
      const score = Math.abs(d - want) + along * 1.6; // the die lags behind the cup
      if (score < bestScore) { bestScore = score; target.copy(c); }
    }
    const speed = p.distanceTo(target) / gap;
    const flight = target.clone().sub(p).normalize();
    const axis = new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize().cross(flight);
    if (axis.lengthSq() < 1e-4) axis.set(1, 0, 0);
    axis.normalize();
    const w = Math.min(70, 14 + 46 * s + speed * 0.05) * (rand() < 0.5 ? -1 : 1);
    segments.push({ t0: t, t1: next.t, p0: p, p1: target, q0: q, axis, w, rest: false, speed: speed / 100 });
    q = spin(axis, w * gap).multiply(q).normalize();
    p = target;
  }
  const final = topFace(q).n;
  return { segments, hits, final, start: top };
}

export function stateAt(run, t) {
  let lo = 0;
  let hi = run.segments.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (run.segments[mid].t0 <= t) lo = mid;
    else hi = mid - 1;
  }
  const s = run.segments[lo];
  if (s.rest) {
    const k = s.q1 ? Math.min(1, (t - s.t0) / SETTLE) : 1;
    const e = 1 - (1 - k) ** 2;
    const q = s.q1 ? s.q0.clone().slerp(s.q1, e) : s.q0.clone();
    const p = s.p0.clone().lerp(s.p1, e);
    p.y = Math.max(p.y, supportHeight(q));
    return { p, q, speed: 0, hit: lo };
  }
  const dt = s.t1 - s.t0;
  const u = t - s.t0;
  const p = s.p0.clone().lerp(s.p1, u / dt);
  p.y += 0.5 * G * u * (dt - u);
  const q = spin(s.axis, s.w * u).multiply(s.q0);
  p.y = Math.max(p.y, supportHeight(q));
  return { p, q, speed: s.speed, hit: lo };
}

/** Repeats the run with other possible flight paths and notes which number ends up on top each time. */
export function forecast(hits, options, runs = 600) {
  const finals = [];
  for (let i = 1; i <= runs; i++) finals.push(simulate(hits, { ...options, seed: i }).final);
  const share = shares(finals, runs);
  return { finals, share, number: share.indexOf(Math.max(...share)) + 1 };
}

export function shares(finals, count) {
  const out = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < count; i++) out[finals[i] - 1] += 1 / count;
  return out;
}

/** A run on the same soundtrack that ends on the wanted number. */
export function runEndingOn(hits, options, finals, number) {
  const i = finals.indexOf(number);
  if (i >= 0) return simulate(hits, { ...options, seed: i + 1 });
  for (let seed = finals.length + 1; seed < 5000; seed++) {
    const run = simulate(hits, { ...options, seed });
    if (run.final === number) return run;
  }
  throw new Error('No matching run found');
}
