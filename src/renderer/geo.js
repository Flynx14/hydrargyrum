// Works out country and landmark from image features. The weights are in dist-ui/geo.

export const softmax = (list) => {
  const top = Math.max(...list);
  const e = list.map((v) => Math.exp(v - top));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / sum);
};

const rows = (matrix, x) => Array.from({ length: matrix.length / x.length }, (_, r) => {
  const n = x.length;
  let s = 0;
  for (let i = 0; i < n; i++) s += matrix[r * n + i] * x[i];
  return s;
});

export class Geo {
  /** info is geo.json, buffer is geo.bin, others are the comparison samples from compare.bin in 8 bits. */
  constructor(info, buffer, others) {
    this.info = info;
    const DIM = info.dim;
    const all = new Float32Array(buffer);
    let at = 0;
    const take = (n) => all.subarray(at, (at += n));
    this.lands = take(info.countries.length * DIM);
    this.shift = take(info.countries.length);
    this.marks = take(info.marks.length * DIM);
    this.cities = take(info.cities.length * DIM);
    this.scale = take(info.others); // one scale per comparison sample
    this.others = new Int8Array(others);
    if (at !== all.length || this.others.length !== info.others * DIM) throw new Error('Weights do not match geo.json');
  }

  /** Probability per country, averaged over all crops. boost holds points from signs that were read. */
  countries(views, boost = {}) {
    const sum = this.info.countries.map((c) => boost[c.code] ?? 0);
    for (const v of views) rows(this.lands, v).forEach((s, i) => { sum[i] += ((s + this.shift[i]) * this.info.temperature) / views.length; });
    return softmax(sum);
  }

  /** Most likely city within a country, or null. sign is a city named on a sign. */
  city(views, land, sign) {
    const own = this.info.cities.map((c, i) => ({ ...c, i })).filter((c) => c.code === land.code);
    if (sign?.code === land.code) return { ...(own.find((c) => c.name === sign.name) ?? sign), p: land.p, sign: true };
    if (!own.length) return null;
    const n = this.info.dim;
    const score = own.map((c) => views.reduce((sum, v) => sum + rows(this.cities.subarray(c.i * n, (c.i + 1) * n), v)[0], 0) / views.length);
    const p = softmax(score.map((s, i) => s * this.info.cityScale + own[i].bias));
    const best = p.indexOf(Math.max(...p));
    return { ...own[best], p: p[best] * land.p };
  }

  /** Best landmark or null. It has to beat thousands of similar buildings and fit the country. */
  landmark(views, lands) {
    let best = null;
    for (const v of views) {
      const own = rows(this.marks, v);
      const i = own.indexOf(Math.max(...own));
      const lead = own[i] - rows(this.others, v).reduce((m, s, r) => Math.max(m, s * this.scale[r]), -1);
      if (!best || lead > best.lead) best = { ...this.info.marks[i], lead, score: own[i] };
    }
    const land = this.info.countries.findIndex((c) => c.code === best.code);
    const r = this.info.rule;
    return best.lead >= r.lead && best.score >= r.score && lands[land] >= r.land ? best : null;
  }

  /** Verdict: as precise as the clues allow, and never more precise than a city or landmark. */
  judge(views, { boost, city: sign } = {}) {
    const p = this.countries(views, boost);
    const list = this.info.countries.map((c, i) => ({ ...c, p: p[i] })).sort((a, b) => b.p - a.p);
    const mark = this.landmark(views, p);
    if (mark) return { kind: 'mark', mark, list, land: list.find((c) => c.code === mark.code) };
    const city = list[0].p >= 0.35 ? this.city(views, list[0], sign) : null;
    if (city && city.p >= this.info.rule.city) return { kind: 'city', city, land: list[0], sure: list[0].p >= 0.7 && city.p >= 0.6, list };
    const regions = {};
    for (const c of list) regions[c.region] = (regions[c.region] ?? 0) + c.p;
    const [region, share] = Object.entries(regions).sort((a, b) => b[1] - a[1])[0];
    if (list[0].p >= 0.35) return { kind: 'land', land: list[0], sure: list[0].p >= 0.7, list, region, share };
    if (share >= 0.55) return { kind: 'region', region, share, list };
    return { kind: 'none', list };
  }
}

/** Square crops in pixels: the whole picture, also the sides of wide pictures, and the marked area. */
export function viewsOf(w, h, roi) {
  const s = Math.min(w, h);
  const out = [{ x: (w - s) / 2, y: (h - s) / 2, s }];
  if (Math.max(w, h) / s > 1.25) out.push({ x: 0, y: 0, s }, { x: w - s, y: h - s, s });
  const side = Math.min(s, Math.max(roi.w * w, roi.h * h));
  const keep = (v, max) => Math.min(max - side, Math.max(0, v - side / 2));
  out.push({ x: keep((roi.x + roi.w / 2) * w, w), y: keep((roi.y + roi.h / 2) * h, h), s: side });
  return out;
}

/** 2 × 2 overlapping tiles for the heat map. */
export function tilesOf(w, h) {
  const s = Math.min(w, h) * 0.62;
  return Array.from({ length: 4 }, (_, i) => ({ x: (w - s) * (i % 2), y: (h - s) * Math.floor(i / 2), s }));
}
