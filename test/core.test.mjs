import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { buildSync } from 'esbuild';

const load = (f) => {
  const out = buildSync({ entryPoints: [f], bundle: true, format: 'esm', write: false }).outputFiles[0].text;
  return import('data:text/javascript;base64,' + Buffer.from(out).toString('base64'));
};
const { detectHits } = await load('src/renderer/analysis.js');
const sim = await load('src/renderer/sim.js');

const rate = 44100;
function clicks(times, noise = 0.002) {
  const r = sim.rng(5);
  const x = new Float32Array(rate * 4).map(() => (r() - 0.5) * noise);
  for (const t of times)
    for (let i = 0; i < 900; i++) x[Math.round(t * rate) + i] += 0.6 * Math.exp(-i / 160) * Math.sin(i * 0.65);
  return x;
}
const times = Array.from({ length: 30 }, (_, i) => 1 + i * 0.05 + (i % 3) * 0.006);

test('finds every impact to within a few milliseconds', () => {
  const hits = detectHits(clicks(times), rate);
  assert.equal(hits.length, times.length);
  hits.forEach((h, i) => assert.ok(Math.abs(h.t - times[i]) < 0.008, `${h.t} ${times[i]}`));
});

test('reports no hits for noise and silence', () => {
  assert.deepEqual(detectHits(clicks([], 0.3), rate), []);
  assert.deepEqual(detectHits(new Float32Array(rate), rate), []);
});

test('die stays in the cup, ends up flat and shows the reported number', () => {
  const hits = times.map((t, i) => ({ t, s: 0.3 + (i % 5) * 0.15 }));
  for (let seed = 0; seed < 40; seed++) {
    const run = sim.simulate(hits, { startTop: 3, seed });
    for (let t = 0.8; t < 3; t += 0.01) {
      const { p } = sim.stateAt(run, t);
      assert.ok(Math.hypot(p.x, p.z) <= sim.CUP.radius && p.y >= sim.DIE - 1e-6 && p.y < sim.CUP.height + 1);
    }
    const end = sim.stateAt(run, 9);
    assert.equal(sim.topFace(end.q).n, run.final);
    assert.ok(Math.abs(end.p.y - sim.DIE) < 1e-3);
  }
});

test('start number is on top, forecast is repeatable, reconstruction reaches every number', () => {
  const hits = times.map((t) => ({ t, s: 0.5 }));
  for (let n = 1; n <= 6; n++) {
    assert.equal(sim.topFace(sim.stateAt(sim.simulate(hits, { startTop: n }), 0).q).n, n);
    assert.equal(sim.runEndingOn(hits, { startTop: 2 }, [], n).final, n);
  }
  assert.deepEqual(sim.forecast(hits, { startTop: 2 }, 80), sim.forecast(hits, { startTop: 2 }, 80));
});


test('unknown start is supported, shares add up to 100%', () => {
  const f = sim.forecast(times.map((t) => ({ t, s: 0.5 })), { startTop: null }, 120);
  assert.ok(Math.abs(f.share.reduce((a, b) => a + b) - 1) < 1e-9);
  assert.ok(f.number >= 1 && f.number <= 6);
});

const { Enigma, parsePlugs, lettersOnly } = await load('src/renderer/enigma.js');
const { hide, reveal, capacity } = await load('src/renderer/stego.js');
const vault = createRequire(import.meta.url)('../src/vault.js');

test('Enigma matches known values of the real machine', () => {
  const m = new Enigma(['I', 'II', 'III'], ['A', 'A', 'A']);
  assert.equal([...'AAAAA'].map((c) => m.press(c)).join(''), 'BDZGO');
  const d = new Enigma(['I', 'II', 'III'], ['A', 'D', 'U']);
  const seen = [0, 1, 2, 3].map(() => (d.press('A'), d.window.join('')));
  assert.deepEqual(seen, ['ADV', 'AEW', 'BFX', 'BFY']);
});

test('Enigma decrypts with the same settings, plugs are checked', () => {
  const run = (s) => { const m = new Enigma(['V', 'II', 'IV'], ['K', 'Q', 'Z'], parsePlugs('AB cd')); return [...s].map((c) => m.press(c)).join(''); };
  const text = lettersOnly('Größe übermorgen, 7 Uhr!'.repeat(20));
  assert.equal(run(run(text)), text);
  assert.equal(parsePlugs('AB BC'), null);
  assert.equal(parsePlugs('A'), null);
});

test('Hidden Text: readable only with the password, picture changes by at most 1', async () => {
  const r = sim.rng(3);
  const px = new Uint8ClampedArray(120 * 90 * 4).map((_, i) => (i % 4 === 3 ? 255 : r() * 256));
  const before = px.slice();
  await hide(px, 'Meeting point: Café, 🕵️', 'owl');
  assert.ok(px.every((v, i) => Math.abs(v - before[i]) <= 1));
  assert.equal(await reveal(px, 'owl'), 'Meeting point: Café, 🕵️');
  assert.equal(await reveal(px, 'wrong'), null);
  assert.equal(await reveal(before, 'owl'), null);
  await assert.rejects(hide(px, 'x'.repeat(capacity(120 * 90) + 1), 'owl'), RangeError);
  await hide(px, 'x'.repeat(capacity(120 * 90)), 'owl');
  assert.equal((await reveal(px, 'owl')).length, capacity(120 * 90));
});

test('Vault opens only with the right password', async () => {
  const salt = Buffer.alloc(16, 1);
  const key = await vault.deriveKey('moth', salt);
  const box = JSON.parse(vault.seal(key, salt, [{ title: 'Ä', text: 'secret' }]));
  assert.ok(!JSON.stringify(box).includes('secret'));
  assert.deepEqual(vault.open(key, box), [{ title: 'Ä', text: 'secret' }]);
  const wrong = await vault.deriveKey('wrong', salt);
  assert.throws(() => vault.open(wrong, box));
});

const { gazeVector, smooth, target } = await load('src/renderer/gaze.js');
const FRONT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

test('gaze direction follows head and eyes', () => {
  assert.ok(gazeVector(FRONT, { side: 0, up: 0 }).z > 0.999);
  assert.ok(gazeVector(FRONT, { side: 1, up: 0 }).x > 0.4);
  assert.ok(gazeVector(FRONT, { side: 0, up: -1 }).y < -0.3);
  const c = Math.cos(1), s = Math.sin(1); // head turned to the right around the vertical axis
  const g = gazeVector([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1], { side: 0, up: 0 });
  assert.ok(Math.abs(g.x - s) < 1e-9);
});

test('gaze line ends at the other person, inside the picture, and is absent when looking into the camera', () => {
  assert.equal(target({ x: 50, y: 50 }, { x: 0, y: 0, z: 1 }, [], 100, 100), null);
  const t = target({ x: 80, y: 40 }, { x: -0.8, y: -0.2, z: 0.56 }, [{ x: 20, y: 40 }], 100, 100);
  assert.ok(Math.abs(t.x - 20) < 1e-9 && t.y > 40);
  const e = target({ x: 90, y: 50 }, { x: 0.9, y: 0.4, z: 0.1 }, [], 100, 100);
  assert.ok(e.x <= 98.001 && e.y < 50 && e.y > 0);
});

test('gaps from blinking are bridged, long gaps remain', () => {
  assert.ok(smooth([1, 1, null, null, 1, 1]).every((v) => Math.abs(v - 1) < 1e-9));
  assert.equal(smooth([1, ...Array(20).fill(null), 1])[10], null);
});

const { readExif } = await load('src/renderer/exif.js');

// Builds a JPEG skeleton with an EXIF block: maker, model and optionally GPS.
function jpeg(gps, little) {
  const v = new DataView(new ArrayBuffer(200));
  const T = 12;
  const u16 = (o, x) => v.setUint16(T + o, x, little), u32 = (o, x) => v.setUint32(T + o, x, little);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(T + o + i, c.charCodeAt(0)));
  v.setUint16(0, 0xffd8); v.setUint16(2, 0xffe1); v.setUint16(4, 190); v.setUint32(6, 0x45786966);
  v.setUint16(T, little ? 0x4949 : 0x4d4d); u16(2, 42); u32(4, 8);
  const entry = (o, tag, type, count, value) => { u16(o, tag); u16(o + 2, type); u32(o + 4, count); u32(o + 8, value); };
  u16(8, gps ? 3 : 2);
  entry(10, 0x010f, 2, 6, 100); entry(22, 0x0110, 2, 8, 110);
  if (gps) entry(34, 0x8825, 4, 1, 60);
  u16(60, 2); entry(62, 2, 5, 3, 130); entry(74, 4, 5, 3, 130);
  [48, 1, 12, 1, 30, 1].forEach((x, i) => u32(130 + i * 4, x)); // 48° 12′ 30″
  str(100, 'Apple'); str(110, 'iPhone9');
  return v.buffer;
}

test('EXIF: recognises the device and rounds the stored place to half degrees', () => {
  for (const little of [true, false]) {
    assert.deepEqual(readExif(jpeg(true, little)), { place: { lat: 48, lon: 48 }, device: 'Apple iPhone9', time: '' });
    assert.equal(readExif(jpeg(false, little)).place, null);
  }
  assert.equal(readExif(jpeg(true, true).slice(0, 50)).place, null);
  assert.equal(readExif(new ArrayBuffer(0)).place, null);
});

const { Geo, viewsOf, tilesOf } = await load('src/renderer/geo.js');

// Small model: three countries on axes 0 to 2, a landmark on axis 3, a comparison sample on axis 4,
// two cities on axes 5 and 6.
function toyGeo() {
  const axis = (i, v = 1) => Array.from({ length: 512 }, (_, k) => (k === i ? v : 0));
  const info = {
    dim: 512, temperature: 1, cityScale: 10, rule: { lead: 0.1, score: 0.3, land: 0.3, city: 0.5 }, others: 1,
    cities: [{ name: 'Vienna', code: 'AT', bias: 0 }, { name: 'Graz', code: 'AT', bias: 0 }],
    countries: [{ code: 'AT', name: 'Austria', region: 'Central Europe' }, { code: 'DE', name: 'Germany', region: 'Central Europe' }, { code: 'JP', name: 'Japan', region: 'East Asia' }],
    marks: [{ name: 'St Stephen\'s Cathedral', place: 'Vienna', code: 'AT' }],
  };
  const f = new Float32Array([...axis(0, 10), ...axis(1, 10), ...axis(2, 10), 0, 0, 0, ...axis(3), ...axis(5), ...axis(6), 1 / 127]);
  return new Geo(info, f.buffer, new Int8Array(axis(4, 127)).buffer);
}
const see = (o) => Float32Array.from({ length: 512 }, (_, k) => o[k] ?? 0);

test('Photospotting is only as precise as the clues allow', () => {
  const geo = toyGeo();
  const land = geo.judge([see({ 0: 0.8 })]);
  assert.equal(land.kind, 'land');
  assert.equal(land.land.code, 'AT');
  assert.ok(land.sure);
  assert.equal(geo.judge([see({ 0: 0.8, 3: 0.5 })]).mark.name, 'St Stephen\'s Cathedral');
  assert.equal(geo.judge([see({ 0: 0.8, 3: 0.5, 4: 0.45 })]).kind, 'land', 'a similar building prevents naming it');
  assert.equal(geo.judge([see({ 2: 0.8, 3: 0.5 })]).kind, 'land', 'the wrong country prevents naming it');
  assert.throws(() => new Geo(geo.info, new Float32Array(5).buffer, new ArrayBuffer(512)));
});

test('Photospotting names a city only with clear clues or a sign', () => {
  const geo = toyGeo();
  assert.equal(geo.judge([see({ 0: 0.8, 6: 0.5 })]).city.name, 'Graz');
  assert.equal(geo.judge([see({ 0: 0.8 })]).kind, 'land', 'both cities equally likely');
  const sign = geo.judge([see({ 0: 0.8 })], { boost: { AT: 3 }, city: { name: 'Vienna', code: 'AT' } });
  assert.equal(sign.city.name, 'Vienna');
  assert.ok(sign.city.sign);
  assert.equal(geo.judge([see({ 0: 0.2 })], { boost: { JP: 5 } }).land.code, 'JP', 'signs shift the country');
});

test('signs: web address, dialling code, language and city names count, street names alone do not', async () => {
  const { readClues } = await load('src/renderer/clues.js');
  const book = { cities: { lisboa: ['Lisbon', 'PT'] }, cjk: { 東京: ['Tokyo', 'JP'] }, lands: { osterreich: 'AT' }, tld: { at: 'AT', de: 'DE' }, phone: { 351: ['PT'], 1: ['US', 'CA'] } };
  const read = (...t) => readClues(t.map((text) => ({ text })), book);
  assert.deepEqual(read('CARRIS LISBOA').city, { name: 'Lisbon', code: 'PT' });
  assert.equal(read('www.example.at').boost.AT, 4);
  assert.equal(read('+351 21 123 4567').boost.PT, 4);
  assert.ok(read('Apotheke').boost.DE > 0);
  assert.ok(read('ラーメン').boost.JP > 0);
  assert.equal(read('東京駅').city.name, 'Tokyo');
  assert.deepEqual(read('Hello 123', 'constructor').boost, {});
  assert.ok(Math.max(...Object.values(read('www.a.at', 'Österreich', 'Trafik', 'Apotheke Ausgang Bahnhof').boost)) <= 7);
});

test('text detection: boxes enclose straight and slanted lines', async () => {
  const { textBoxes } = await load('src/renderer/ocr.js');
  const map = new Float32Array(200 * 120);
  for (let y = 20; y < 30; y++) for (let x = 20; x < 90; x++) map[y * 200 + x] = 0.9;
  for (let i = 0; i < 70; i++) for (let d = 0; d < 8; d++) map[(60 + Math.round(i * 0.3) + d) * 200 + 110 + i] = 0.9;
  const [a, b] = textBoxes(map, 200, 120).sort((p, q) => p.y - q.y);
  assert.ok(Math.abs(a.x - 54.5) < 1 && Math.abs(a.y - 24.5) < 1 && a.w > 70 && a.h > 10 && Math.abs(a.angle) < 0.01);
  assert.ok(Math.abs(b.angle - Math.atan(0.3)) < 0.05);
});

test('report: input cannot inject HTML', async () => {
  const { buildReport } = await load('src/renderer/report.js');
  const html = buildReport({ file: '<img src=x onerror=alert(1)>', size: 10, hash: 'ab', facts: { place: { lat: 48, lon: 16.5 }, time: '', device: '' }, result: 'Maybe Austria', list: '', clues: '', picture: 'data:,', notes: { what: '<script>1</script>', when: '', where: '' }, made: 'today' });
  assert.ok(!html.includes('<script>') && !html.includes('<img src=x'));
  assert.ok(!html.includes('16.5'), 'no coordinates in the report');
});

test('Photospotting: crops stay inside the picture', () => {
  for (const [w, h] of [[800, 533], [500, 900], [300, 300]]) {
    for (const v of [...viewsOf(w, h, { x: 0.8, y: 0.8, w: 0.2, h: 0.2 }), ...tilesOf(w, h)]) {
      assert.ok(v.x >= 0 && v.y >= 0 && v.x + v.s <= w + 1e-6 && v.y + v.s <= h + 1e-6);
    }
  }
});

test('Photospotting: world map places points correctly', async () => {
  const { project, between } = await load('src/renderer/worldmap.js');
  assert.deepEqual(project(0, 0).map((v) => Math.round(v * 1e6) / 1e6), [0.5, 0.5]);
  assert.ok(project(16.4, 48.2)[1] < 0.5 && project(151, -34)[1] > 0.5);
  const a = { x: 0, y: 0, k: 100 }, b = { x: 1, y: 1, k: 1000 };
  assert.deepEqual(between(a, b, 0), a);
  assert.ok(Math.abs(between(a, b, 1).x - 1) < 1e-9);
});
