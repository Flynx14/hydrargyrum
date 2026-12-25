// Image analysis: find dice, count pips, follow the movement of the cup.

function components(mask, w, h) {
  const seen = new Uint8Array(mask.length);
  const found = [];
  const stack = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    const c = { area: 0, sx: 0, sy: 0, x0: w, x1: 0, y0: h, y1: 0, pixels: [] };
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop();
      const x = i % w;
      const y = (i - x) / w;
      c.area++; c.sx += x; c.sy += y; c.pixels.push(i);
      c.x0 = Math.min(c.x0, x); c.x1 = Math.max(c.x1, x);
      c.y0 = Math.min(c.y0, y); c.y1 = Math.max(c.y1, y);
      const near = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w];
      for (const j of near) if (j >= 0 && j < mask.length && mask[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
    }
    c.x = c.sx / c.area;
    c.y = c.sy / c.area;
    c.bw = c.x1 - c.x0 + 1;
    c.bh = c.y1 - c.y0 + 1;
    found.push(c);
  }
  return found;
}

// The smallest colour channel makes white bright, but red and black pips dark.
function whiteness({ data, width, height }) {
  const v = new Float32Array(width * height);
  for (let i = 0; i < v.length; i++) v[i] = Math.min(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  return v;
}

/** Looks for bright, compact blobs that could be a die. Returns [{x, y, r}], best first. */
export function findDice(image) {
  const { width: w, height: h } = image;
  const v = whiteness(image);
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += v[y * w + x];
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  }
  const k = Math.round(w * 0.16);
  const mask = new Uint8Array(w * h);
  const gain = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - k), x1 = Math.min(w, x + k), y0 = Math.max(0, y - k), y1 = Math.min(h, y + k);
      const s = sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0];
      gain[y * w + x] = v[y * w + x] - s / ((x1 - x0) * (y1 - y0));
      if (gain[y * w + x] > 38) mask[y * w + x] = 1;
    }
  }
  const spots = [];
  for (const c of components(mask, w, h)) {
    const size = Math.max(c.bw, c.bh);
    if (size < w * 0.045 || size > w * 0.35 || c.x0 === 0 || c.x1 === w - 1) continue;
    const fill = c.area / (c.bw * c.bh);
    const aspect = Math.min(c.bw, c.bh) / size;
    if (fill < 0.35 || aspect < 0.5) continue;
    let g = 0;
    for (const i of c.pixels) g += Math.min(70, gain[i]);
    const score = (g / c.area) * fill * aspect * size; // size counts, so that overlaid text loses
    spots.push({ x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2, r: size * 0.68, score });
  }
  return spots.sort((a, b) => b.score - a.score).slice(0, 4);
}

/** Counts the pips of the top face in a square crop. Returns 1 to 6 or null. */
export function countPips(crop) {
  const { width: w, height: h } = crop;
  const v = whiteness(crop);
  const sorted = Float32Array.from(v).sort();
  const hi = sorted[Math.floor(sorted.length * 0.97)];
  // The largest bright area is the die.
  const bright = v.map((x) => (x > hi * 0.72 ? 1 : 0));
  const die = components(bright, w, h).sort((a, b) => b.area - a.area)[0];
  if (!die || die.area < w * h * 0.04) return null;

  // Dark blobs inside the die that are not connected to the background are pips.
  const dark = new Uint8Array(w * h).fill(1);
  for (const i of die.pixels) dark[i] = 0;
  const pips = components(dark, w, h).filter(
    (c) => c.x0 > die.x0 && c.x1 < die.x1 && c.y0 > die.y0 && c.y1 < die.y1 &&
      c.area > die.area * 0.006 && c.area < die.area * 0.4 && Math.min(c.bw, c.bh) / Math.max(c.bw, c.bh) > 0.35,
  );
  if (!pips.length) return null;

  // The top face is the brightest and shows the least squashed pips.
  for (const p of pips) {
    let s = 0, n = 0;
    const rx = p.bw * 0.5 + 3, ry = p.bh * 0.5 + 3;
    for (let a = 0; a < 24; a++) {
      const x = Math.round(p.x + Math.cos((a * Math.PI) / 12) * rx);
      const y = Math.round(p.y + Math.sin((a * Math.PI) / 12) * ry);
      if (x < 0 || y < 0 || x >= w || y >= h || !bright[y * w + x]) continue;
      s += v[y * w + x]; n++;
    }
    p.ring = n ? s / n : 0;
  }
  const lit = Math.max(...pips.map((p) => p.ring));
  const upper = pips.filter((p) => p.ring > lit * 0.86);
  const big = Math.max(...upper.map((p) => p.area));
  const n = upper.filter((p) => p.area > big * 0.4).length;
  return n >= 1 && n <= 6 ? n : null;
}

export function toGray({ data }) {
  const g = new Float32Array(data.length / 4);
  for (let i = 0; i < g.length; i++) g[i] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11;
  return g;
}

/** Shift between two grey images by block matching, plus the strength of the change. */
export function motion(a, b, w, h) {
  const B = 12, R = 8;
  let sx = 0, sy = 0, weight = 0, change = 0;
  for (let i = 0; i < a.length; i++) change += Math.abs(a[i] - b[i]);
  change /= a.length;
  if (change < 1.2) return { x: 0, y: 0, change };
  for (let by = R; by + B + R <= h; by += B) {
    for (let bx = R; bx + B + R <= w; bx += B) {
      let still = Infinity, best = Infinity, mx = 0, my = 0;
      for (let dy = -R; dy <= R; dy += 2) {
        for (let dx = -R; dx <= R; dx += 2) {
          let d = 0;
          for (let y = 0; y < B; y += 2)
            for (let x = 0; x < B; x += 2) d += Math.abs(a[(by + y) * w + bx + x] - b[(by + y + dy) * w + bx + x + dx]);
          if (dx === 0 && dy === 0) still = d;
          if (d < best) { best = d; mx = dx; my = dy; }
        }
      }
      const gain = still - best;
      if (gain < 60) continue;
      sx += mx * gain; sy += my * gain; weight += gain;
    }
  }
  return weight ? { x: sx / weight, y: sy / weight, change } : { x: 0, y: 0, change };
}

/** Turns the shifts per frame into a cup track in centimetres that always returns to the centre. */
export function cupTrack(steps, t0, fps, from, to) {
  const path = [];
  let x = 0, y = 0, far = 1e-6;
  steps.forEach((s, i) => {
    const t = t0 + (i + 1) / fps;
    const on = t >= from && t <= to;
    x = on ? x * 0.86 + s.x : x * 0.7;
    y = on ? y * 0.86 + s.y : y * 0.7;
    path.push({ t, x, y });
    far = Math.max(far, Math.hypot(x, y));
  });
  const scale = 2.6 / far;
  const at = (t) => {
    if (t <= from || !path.length) return { x: 0, z: 0 };
    const time = Math.min(t, to);
    const f = Math.min(path.length - 1.001, Math.max(0, (time - t0) * fps - 1));
    const i = Math.floor(f);
    const p = path[i], n = path[i + 1] ?? p;
    const k = Math.min(1, (time - from) / 0.08);
    return { x: (p.x + (n.x - p.x) * (f - i)) * scale * k, z: (p.y + (n.y - p.y) * (f - i)) * scale * k };
  };
  const push = (t) => {
    const a = at(t - 0.03), b = at(t + 0.03);
    const dx = b.x - a.x, dz = b.z - a.z;
    const l = Math.max(1, Math.hypot(dx, dz));
    return { x: dx / l, z: dz / l };
  };
  return { at, push };
}
