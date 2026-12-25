// Finds single impacts in a soundtrack (mono Float32Array).

const HOP = 128;

// High-pass (biquad): impacts of dice are well above speech and rumble.
function highpass(x, rate, freq) {
  const w = (2 * Math.PI * freq) / rate;
  const alpha = Math.sin(w) / (2 * 0.707);
  const c = Math.cos(w);
  const a0 = 1 + alpha;
  const b0 = (1 + c) / 2 / a0;
  const b1 = -(1 + c) / a0;
  const a1 = (-2 * c) / a0;
  const a2 = (1 - alpha) / a0;
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v;
    y[i] = v;
  }
  return y;
}

const quantile = (values, q) => {
  const s = Float32Array.from(values).sort();
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0;
};

/** sensitivity: 0 (only loud hits) to 1 (also very quiet ones). */
export function detectHits(samples, rate, sensitivity = 0.5) {
  const y = highpass(samples, rate, 1800);
  const n = Math.floor(y.length / HOP);
  if (n < 8) return [];
  const db = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (let j = 0; j < HOP; j++) e += y[i * HOP + j] ** 2;
    db[i] = 10 * Math.log10(e / HOP + 1e-9);
  }
  const top = quantile(db, 0.995);
  const floor = quantile(db, 0.1);
  if (top < -62 || top - floor < 9) return []; // silence or steady noise

  const gate = Math.max(floor + 6, top - 16 - 16 * sensitivity);
  const needed = 7 - 4.5 * sensitivity;
  const minGap = Math.round((0.022 * rate) / HOP);
  const flux = new Float32Array(n);
  for (let i = 4; i < n; i++) {
    const before = Math.min(db[i - 2], db[i - 3], db[i - 4]);
    flux[i] = Math.max(0, db[i] - before);
  }

  const hits = [];
  let last = -minGap;
  for (let i = 4; i < n - 2; i++) {
    if (flux[i] < needed || db[i] < gate) continue;
    if (flux[i] < flux[i - 1] || flux[i] < flux[i + 1]) continue;
    const s = Math.min(1, Math.max(0.05, (Math.max(db[i], db[i + 1], db[i + 2]) - gate) / (top - gate + 1e-6)));
    if (i - last < minGap) {
      const prev = hits[hits.length - 1];
      if (s > prev.s + 0.25) hits[hits.length - 1] = { t: (i * HOP) / rate, s };
      continue;
    }
    hits.push({ t: (i * HOP) / rate, s });
    last = i;
  }
  return mainCluster(hits);
}

// Keeps the shaking and drops single noises long before or after it.
export function mainCluster(hits, maxGap = 1.3) {
  let best = [];
  let run = [];
  for (const h of hits) {
    if (run.length && h.t - run[run.length - 1].t > maxGap) run = [];
    run.push(h);
    if (run.length > best.length) best = run;
  }
  return best.length >= 4 ? best : [];
}

/** Envelope for displaying the soundtrack. */
export function envelope(samples, buckets) {
  const out = new Float32Array(buckets);
  const step = samples.length / buckets;
  let peak = 1e-6;
  for (let i = 0; i < buckets; i++) {
    let m = 0;
    const end = Math.min(samples.length, Math.floor((i + 1) * step));
    for (let j = Math.floor(i * step); j < end; j++) m = Math.max(m, Math.abs(samples[j]));
    out[i] = m;
    peak = Math.max(peak, m);
  }
  return out.map((v) => v / peak);
}
