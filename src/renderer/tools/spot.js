import { el } from '../stage.js';
import { capture, jump, loadVideo } from '../media.js';
import { readExif } from '../exif.js';
import { readClues } from '../clues.js';
import { buildReport, fingerprint } from '../report.js';
import { Scan } from '../scan.js';
import { Geo, tilesOf, viewsOf } from '../geo.js';
import { WorldMap, between, project } from '../worldmap.js';

// Photospotting estimates country and city of a photo or video, recognises well-known landmarks and reads signs.
// It deliberately gets no more precise: the app must not show anyone where a person lives.
const SCAN_END = 4.8;
const MAP = 7.4;
const END = 15.4;
const STEPS = [[0, 3, 'Section'], [3, SCAN_END, '3D scan'], [SCAN_END, MAP, 'Compare'], [MAP, END, 'World map']];
const TEAL = '#4fd6d6';
const GOLD = '#f0b45e';
const GREEN = '#7df0b2';
let leave = () => {};

const clamp = (k) => Math.min(1, Math.max(0, k));
const part = (t, a, b) => clamp((t - a) / (b - a));
const ease = (k) => k * k * (3 - 2 * k);
const pct = (v) => `${(v * 100).toFixed(1)}%`;

function fit(canvas) {
  const r = devicePixelRatio, w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) {
    canvas.width = Math.round(w * r);
    canvas.height = Math.round(h * r);
  }
  const g = canvas.getContext('2d');
  g.setTransform(r, 0, 0, r, 0, 0);
  g.clearRect(0, 0, w, h);
  return { g, w, h };
}

const share = (p) => (p < 0.01 ? 'under 1%' : `${Math.round(p * 100)}%`);

const headline = (v) => ({
  mark: () => `Looks like ${v.mark.name}, ${v.mark.place}`,
  city: () => `${v.sure ? 'Probably' : 'Maybe'} ${v.city.name}, ${v.land.name}`,
  land: () => `${v.sure ? 'Probably' : 'Maybe'} ${v.land.name}`,
  region: () => `Probably ${v.region}`,
  none: () => 'Not enough clues in the picture',
})[v.kind]();

const explain = (v) => ({
  mark: () => 'This is an estimate. It could also be a similar building or one next door.',
  city: () => (v.city.sign ? 'The city name is on a sign in the picture. Signs can also name other places.' : 'This is an estimate. The country is more reliable than the city.'),
  land: () => (v.sure ? 'This is an estimate and can be wrong.' : 'This is uncertain, a neighbouring country is quite possible.'),
  region: () => 'There are not enough clues for a single country.',
  none: () => 'Use a picture with a street, buildings or landscape, that works better.',
})[v.kind]();

let brain = null;

/** Loads the image model and map with the first photo. After that they stay ready. */
function getBrain() {
  brain ??= (async () => {
    const json = async (f) => (await fetch(f)).json();
    const bytes = async (f) => (await fetch(f)).arrayBuffer();
    const [info, coarse, fine, bin, others, book] = await Promise.all([json('geo/geo.json'), json('geo/world-coarse.json'), json('geo/world-fine.json'), bytes('geo/geo.bin'), bytes('geo/compare.bin'), json('geo/signs.json')]);
    const worker = new Worker('geo/worker.js');
    const waiting = new Map();
    let count = 0;
    await new Promise((ok, no) => {
      worker.onerror = (e) => no(new Error(e.message));
      worker.onmessage = ({ data }) => (data.ready ? ok() : no(new Error(data.error)));
      worker.postMessage({ parts: info.parts });
    });
    worker.onmessage = ({ data }) => {
      const { ok, no } = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) no(new Error(data.error));
      else ok(data.result);
    };
    const ask = (message, move) => new Promise((ok, no) => {
      waiting.set(++count, { ok, no });
      worker.postMessage({ id: count, ...message }, move);
    });
    const read = (canvas) => {
      const { data } = canvas.getContext('2d').getImageData(0, 0, 224, 224);
      return ask({ pixels: data }, [data.buffer]);
    };
    const signs = async (canvas) => {
      const image = await createImageBitmap(canvas);
      return ask({ image }, [image]);
    };
    return { geo: new Geo(info, bin, others), map: new WorldMap(coarse, fine), book, read, signs };
  })().catch((err) => { brain = null; throw err; });
  return brain;
}

const cutOut = (source, x, y, w, h, tw, th) => {
  const c = new OffscreenCanvas(Math.max(1, Math.round(tw)), Math.max(1, Math.round(th)));
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, x, y, w, h, 0, 0, c.width, c.height);
  return c;
};

/** Draws the edges of a picture in turquoise on a transparent background. */
function edges(source, width) {
  const c = cutOut(source, 0, 0, source.width, source.height, width, (width * source.height) / source.width);
  const g = c.getContext('2d');
  const img = g.getImageData(0, 0, c.width, c.height);
  const { data, width: w, height: h } = img;
  const l = new Float32Array(w * h);
  for (let i = 0; i < l.length; i++) l[i] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const e = x && y && x < w - 1 && y < h - 1 ? Math.hypot(l[i + 1] - l[i - 1], l[i + w] - l[i - w]) : 0;
    data.set([110, 226, 226, Math.min(255, e * 3.2)], i * 4);
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** Area with the most edges, often the building. Sizes as fractions from 0 to 1. */
function liveliest(source) {
  const n = 48, w = 22, h = 26;
  const { data } = cutOut(source, 0, 0, source.width, source.height, n, n).getContext('2d').getImageData(0, 0, n, n);
  const lum = (x, y) => data[(y * n + x) * 4] + data[(y * n + x) * 4 + 1] + data[(y * n + x) * 4 + 2];
  let best = { x: 0, y: 0 }, most = -1;
  for (let y = 0; y < n - h; y += 2) for (let x = 0; x < n - w; x += 2) {
    let s = 0;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) s += Math.abs(lum(x + i + 1, y + j) - lum(x + i, y + j)) + Math.abs(lum(x + i, y + j + 1) - lum(x + i, y + j));
    if (s > most) { most = s; best = { x, y }; }
  }
  return { x: best.x / n, y: best.y / n, w: w / n, h: h / n };
}

/** Takes the sharpest frame from each section of a video. */
async function framesOf(blob, count = 6, tries = 3) {
  const video = el('video', { muted: true, playsInline: true });
  const url = URL.createObjectURL(blob);
  try {
    await loadVideo(video, url);
    const length = Math.max(0.01, video.duration - 0.05);
    const k = Math.min(1, 1920 / Math.max(video.videoWidth, video.videoHeight));
    const parts = Math.min(count, Math.max(1, Math.ceil(length)));
    const out = [];
    for (let p = 0; p < parts; p++) {
      let best = null;
      for (let i = 0; i < tries; i++) {
        await jump(video, (length * (p + (i + 0.5) / tries)) / parts);
        const g = new OffscreenCanvas(160, 90).getContext('2d', { willReadFrequently: true });
        g.drawImage(video, 0, 0, 160, 90);
        const { data } = g.getImageData(0, 0, 160, 90);
        let sharp = 0;
        for (let n = 0; n < data.length - 4; n += 4) sharp += Math.abs(data[n + 1] - data[n + 5]);
        if (best && sharp <= best.sharp) continue;
        best = { sharp, canvas: cutOut(video, 0, 0, video.videoWidth, video.videoHeight, video.videoWidth * k, video.videoHeight * k) };
      }
      out.push(best);
    }
    return { frames: out.map((f) => f.canvas), pick: out.reduce((m, f, i) => (f.sharp > out[m].sharp ? i : m), 0) };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

export const spot = {
  open(host) {
    let run = 0;
    let camera = null;
    let scan = null;
    let raf = 0;
    const stop = () => {
      run++;
      camera?.stop();
      cancelAnimationFrame(raf);
      scan?.dispose();
      scan = null;
    };
    leave = stop;

    const showStart = (message = '') => {
      stop();
      const input = el('input', { type: 'file', accept: 'image/*,video/*,.mkv', hidden: true, onchange: () => { if (input.files[0]) load(input.files[0]); } });
      const box = el('div', { className: 'gaze-start' },
        el('h2', { textContent: 'Where was this taken?' }),
        el('p', { textContent: 'You saw a crime in a photo or video but do not know where it happened? The app estimates country and city, recognises landmarks and reads signs. Then you can save a report for the police. Everything stays on your PC.' }),
        el('p', { className: 'aside', textContent: 'In danger, call 112 or 911 first. Photospotting does not look for addresses or homes.' }),
        el('div', { className: 'actions' },
          el('button', { className: 'main', textContent: 'Open photo or video', onclick: () => input.click() }),
          el('button', { textContent: 'Take photo', onclick: shoot })),
        input, el('p', { className: 'error', textContent: message, aria: { role: 'alert' } }));
      box.ondrop = (e) => { e.preventDefault(); const [f] = e.dataTransfer.files; if (f) load(f); };
      host.replaceChildren(box);
    };

    async function shoot() {
      const mine = ++run;
      camera = capture(host, { hint: 'It works best outside, with buildings or landscape.' });
      try {
        const blob = await camera.done;
        if (mine !== run) return;
        if (blob) load(blob);
        else showStart();
      } catch (err) {
        if (mine === run) showStart(err.message);
      }
    }

    async function load(blob) {
      const mine = ++run;
      const moving = blob.type.startsWith('video/') || /\.(mkv|mp4|mov|webm|m4v)$/i.test(blob.name ?? '');
      try {
        if (moving) host.replaceChildren(el('div', { className: 'gaze-start' }, el('h2', { textContent: 'Looking for the clearest frames' })));
        const buffer = await blob.arrayBuffer();
        const source = { name: blob.name ?? 'camera.png', size: blob.size, hash: await fingerprint(buffer), facts: readExif(buffer), moving };
        let shots;
        if (moving) shots = await framesOf(blob);
        else {
          const bitmap = await createImageBitmap(blob);
          const k = Math.min(1, 4096 / Math.max(bitmap.width, bitmap.height));
          shots = { frames: [cutOut(bitmap, 0, 0, bitmap.width, bitmap.height, bitmap.width * k, bitmap.height * k)], pick: 0 };
        }
        if (mine === run) mark(shots.frames, shots.pick, source);
      } catch (err) {
        console.error(err);
        if (mine === run) showStart('This file cannot be opened. JPG, PNG and MP4 with H.264 work. Convert HEIC photos from an iPhone first.');
      }
    }

    /* ---------- Mark a section ---------- */

    function mark(frames, pick, source) {
      const photo = frames[pick];
      let roi = liveliest(photo);
      const canvas = el('canvas');
      const box = el('div', { className: 'frame-box' }, canvas);
      const draw = () => {
        const k = Math.min(box.clientWidth / photo.width, box.clientHeight / photo.height);
        canvas.style.width = `${photo.width * k}px`;
        canvas.style.height = `${photo.height * k}px`;
        const { g, w, h } = fit(canvas);
        g.drawImage(photo, 0, 0, w, h);
        g.fillStyle = 'rgba(4,19,28,.55)';
        g.beginPath();
        g.rect(0, 0, w, h);
        g.rect(roi.x * w, roi.y * h, roi.w * w, roi.h * h);
        g.fill('evenodd');
        g.strokeStyle = TEAL;
        g.lineWidth = 2;
        g.strokeRect(roi.x * w, roi.y * h, roi.w * w, roi.h * h);
      };
      let from = null;
      const at = (e) => {
        const b = canvas.getBoundingClientRect();
        return { x: clamp((e.clientX - b.left) / b.width), y: clamp((e.clientY - b.top) / b.height) };
      };
      canvas.onpointerdown = (e) => { canvas.setPointerCapture(e.pointerId); from = at(e); };
      canvas.onpointermove = (e) => {
        if (!from) return;
        const p = at(e);
        const next = { x: Math.min(from.x, p.x), y: Math.min(from.y, p.y), w: Math.abs(p.x - from.x), h: Math.abs(p.y - from.y) };
        if (next.w > 0.05 && next.h > 0.05) { roi = next; draw(); }
      };
      canvas.onpointerup = canvas.onpointercancel = () => { from = null; };
      const watch = new ResizeObserver(draw);
      const old = leave;
      const done = () => watch.disconnect();
      leave = () => { done(); old(); leave = stop; };
      const thumbs = frames.length < 2 ? [] : frames.map((f, i) => {
        const c = el('canvas', { width: 96, height: 60 });
        const z = Math.max(96 / f.width, 60 / f.height);
        c.getContext('2d').drawImage(f, (96 - f.width * z) / 2, (60 - f.height * z) / 2, f.width * z, f.height * z);
        return el('button', { className: 'thumb', aria: { label: `Frame ${i + 1}`, pressed: i === pick }, onclick: () => { done(); leave = stop; mark(frames, i, source); } }, c);
      });
      host.replaceChildren(el('div', { className: 'mark-view' },
        el('p', { textContent: 'Draw a frame around the building, landscape or view. A suggestion is already there.' }),
        box,
        el('div', { className: 'bar' }, ...thumbs,
          el('button', { className: 'main', textContent: 'Start search', onclick: () => { done(); leave = stop; film(frames, pick, roi, source); } }),
          el('button', { textContent: 'Other file', onclick: () => { done(); showStart(); } }))));
      watch.observe(box);
    }

    /* ---------- Analysis with its steps ---------- */

    async function film(frames, pick, roi, source) {
      const mine = ++run;
      const photo = frames[pick];
      const { facts } = source;
      const crop = cutOut(photo, roi.x * photo.width, roi.y * photo.height, roi.w * photo.width, roi.h * photo.height, 480, (480 * roi.h * photo.height) / (roi.w * photo.width));
      const allEdges = edges(photo, 900);
      const cropEdges = edges(crop, 420);

      const shot = el('canvas');
      const info = el('canvas');
      const view3d = el('canvas');
      const view2d = el('canvas');
      const pins = Array.from({ length: 6 }, () => el('span', { className: 'pin', hidden: true }));
      const infoTitle = el('b');
      const infoSide = el('span');
      const bigTitle = el('b');
      const bigSide = el('span');
      const nowText = el('span');
      const nowPct = el('b');
      const now = el('div', { className: 'now', aria: { role: 'status' } }, nowText, nowPct);
      const bars = STEPS.map(([, , label]) => {
        const fill = el('i');
        return { fill, li: el('li', {}, fill, label) };
      });
      const truth = el('div', { className: 'truth' });
      const skip = el('button', { textContent: 'Skip', onclick: () => { hurry = true; } });
      host.replaceChildren(el('div', { className: 'trace' },
        el('section', {}, el('h3', {}, el('b', { textContent: source.moving ? 'Video frame' : 'Photo' }), el('span', { textContent: `${photo.width} × ${photo.height}` })), el('div', { className: 'pane-box' }, shot)),
        el('section', { className: 'big-pane' }, el('h3', {}, bigTitle, bigSide),
          el('div', { className: 'pane-box' }, view3d, view2d, ...pins),
          el('div', { className: 'stagebar' }, now, el('ol', {}, ...bars.map((b) => b.li)))),
        el('section', {}, el('h3', {}, infoTitle, infoSide), el('div', { className: 'pane-box' }, info)),
        truth));
      truth.append(el('p', { textContent: 'The file is only analysed on this PC. The app names a country, a city or a landmark, but never an address.' }), skip);

      scan = new Scan(view3d);
      scan.setImage(cropEdgesSource(crop));

      let t = 0;
      let last = performance.now();
      let hurry = false;
      let finished = false;
      let result = null; // { verdict, heat, map, route, gps }
      let reading = false;
      let done = 0; // share of the crops already analysed
      let warmth = [];

      const pin = (i, text, p, kind = '') => {
        pins[i].hidden = false;
        pins[i].textContent = text;
        pins[i].className = `pin ${kind}`;
        pins[i].style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      };

      const label = (g, text, x, y, { size = 14, color = '#7fa3ad', bold = false, align = 'left' } = {}) => {
        g.font = `${bold ? 700 : 500} ${size}px "Barlow Semi Condensed"`;
        g.fillStyle = color;
        g.textAlign = align;
        g.fillText(text, x, y);
      };

      const bar = (g, x, y, w, k, color) => {
        g.fillStyle = '#1b3b48';
        g.fillRect(x, y, w, 3);
        g.fillStyle = color;
        g.fillRect(x, y, w * k, 3);
      };

      const tiles = tilesOf(photo.width, photo.height);

      const drawShot = () => {
        const { g, w, h } = fit(shot);
        const k = Math.max(w / photo.width, h / photo.height);
        // Shift it so that the marked area stays visible.
        const cx = (roi.x + roi.w / 2) * photo.width * k, cy = (roi.y + roi.h / 2) * photo.height * k;
        const ox = Math.min(0, Math.max(w - photo.width * k, w / 2 - cx)), oy = Math.min(0, Math.max(h - photo.height * k, h / 2 - cy));
        g.drawImage(photo, ox, oy, photo.width * k, photo.height * k);
        if (warmth.length && t > SCAN_END) {
          // What supports the result stays bright.
          const veil = new OffscreenCanvas(2, 2);
          const v = veil.getContext('2d');
          tiles.forEach((_, i) => { v.fillStyle = `rgba(4,19,28,${(0.5 * (1 - (warmth[i] ?? 0))).toFixed(3)})`; v.fillRect(i % 2, Math.floor(i / 2), 1, 1); });
          g.imageSmoothingQuality = 'high';
          g.drawImage(veil, 0.25, 0.25, 1.5, 1.5, ox, oy, photo.width * k, photo.height * k);
        }
        const x = ox + roi.x * photo.width * k, y = oy + roi.y * photo.height * k, rw = roi.w * photo.width * k, rh = roi.h * photo.height * k;
        const color = t >= END ? GREEN : TEAL;
        g.globalAlpha = clamp(t / 0.8);
        g.strokeStyle = color;
        g.lineWidth = 2;
        g.strokeRect(x, y, rw, rh);
        g.fillStyle = color;
        const ty = Math.min(h - 22, Math.max(0, y + rh - 1));
        const tx = Math.max(0, x);
        g.fillRect(tx - 1, ty, 64, 22);
        label(g, 'Section', tx + 9, ty + 16, { color: '#04131c', bold: true });
        g.globalAlpha = 1;
      };

      const drawInfo = () => {
        const { g, w, h } = fit(info);
        const pad = 16;
        const right = w * 0.64;
        if (t < 1.5) {
          const k = Math.min((w * 0.55) / allEdges.width, (h - pad * 2) / allEdges.height);
          g.drawImage(allEdges, pad, pad, allEdges.width * k, allEdges.height * k);
          label(g, 'Resolution', right, 34);
          label(g, `${photo.width} × ${photo.height}`, w - pad, 34, { color: '#fff', align: 'right' });
          label(g, 'Share of picture', right, 62);
          label(g, pct(roi.w * roi.h), w - pad, 62, { color: '#fff', align: 'right' });
        } else if (t < SCAN_END) {
          const side = Math.min(h - pad * 2, w * 0.27);
          const draw = (img, x) => {
            const k = Math.max(side / img.width, side / img.height);
            g.drawImage(img, (img.width - side / k) / 2, (img.height - side / k) / 2, side / k, side / k, x, pad, side, side);
          };
          draw(crop, pad);
          const x2 = pad + side + Math.max(20, w * 0.05);
          g.strokeStyle = '#1b3b48';
          g.strokeRect(x2, pad, side, side);
          g.save();
          g.beginPath();
          g.rect(x2, pad, side, side * part(t, 1.5, 3));
          g.clip();
          draw(cropEdges, x2);
          g.restore();
          label(g, 'Edges in the section', right, 32);
          label(g, `${Math.round(part(t, 1.5, 3) * 100)}%`, right, 70, { size: 36, color: TEAL, bold: true });
        } else if (t < MAP) {
          label(g, 'Picture parts analysed', pad, 32);
          label(g, `${Math.round(done * total)} of ${total}`, pad, 70, { size: 36, color: TEAL, bold: true });
          label(g, 'Compared with', pad, 112);
          label(g, `${GEO.info.countries.length} countries, ${GEO.info.cities.length} cities`, pad, 138, { size: 22, color: '#fff', bold: true });
          label(g, `${GEO.info.marks.length} landmarks`, pad, 164, { size: 22, color: '#fff', bold: true });
          const side = Math.min(h - pad * 2, w * 0.45), cell = side / 2;
          tiles.forEach((tile, i) => {
            const x = w - pad - side + (i % 2) * cell, y = pad + Math.floor(i / 2) * cell;
            const lit = done * total > total - tiles.length + i - 0.01;
            g.globalAlpha = lit ? 1 : 0.22;
            g.drawImage(photo, tile.x, tile.y, tile.s, tile.s, x + 2, y + 2, cell - 4, cell - 4);
            g.globalAlpha = 1;
            if (lit) { g.strokeStyle = TEAL; g.strokeRect(x + 2, y + 2, cell - 4, cell - 4); }
          });
        } else {
          const { verdict } = result;
          const k = ease(part(t, MAP, MAP + 1.4));
          const gap = Math.min(34, (h - 24) / 5);
          verdict.list.slice(0, 5).forEach((c, i) => {
            const y = 32 + i * gap;
            const win = t >= END && verdict.land?.code === c.code;
            label(g, c.name, pad, y, { size: 17, color: win ? GREEN : '#fff', bold: win });
            bar(g, pad + w * 0.34, y - 7, w * 0.42, c.p * k, win ? GREEN : i ? '#6d9aa6' : TEAL);
            label(g, share(c.p * k), w - pad, y, { size: 17, color: win ? GREEN : '#fff', align: 'right' });
          });
        }
      };

      /** Camera at a given moment of the map search */
      const camera2 = (w, h) => {
        const { map, route } = result;
        const stops = [map.world(w, h), ...route.map((r) => (r.box ? map.frame(r.box, w, h, r.least) : map.world(w, h)))];
        const legs = route.length;
        const at = clamp((t - MAP - 1.6) / (END - MAP - 1.6)) * legs;
        const i = Math.min(legs - 1, Math.floor(at));
        return { cam: between(stops[i], stops[i + 1], ease(clamp((at - i) * 1.7))), stop: at > 0 ? i : -1, arrived: at - i > 0.45 };
      };

      const drawMap = (g, w, h) => {
        const { map, verdict, route, gps } = result;
        const { cam, stop, arrived } = camera2(w, h);
        const grown = ease(part(t, MAP, MAP + 1.4));
        const most = verdict.list[0].p;
        const colors = new Map(verdict.list.map((c) => {
          const v = Math.sqrt(c.p / most) * grown;
          return [c.id, `rgb(${Math.round(27 + 52 * v)},${Math.round(70 + 144 * v)},${Math.round(87 + 127 * v)})`];
        }));
        if (t >= END) for (const id of result.wins) colors.set(id, GREEN);
        map.draw(g, w, h, cam, (id) => colors.get(id) ?? '#1b4657');
        const put = (lon, lat) => map.screen(project(lon, lat), cam, w, h);
        if (verdict.mark && stop === route.length - 1) {
          const p = put(verdict.mark.lon, verdict.mark.lat);
          g.strokeStyle = '#04131c';
          g.lineWidth = 3;
          g.fillStyle = GOLD;
          g.beginPath();
          g.arc(p.x, p.y, 8, 0, 7);
          g.fill();
          g.stroke();
          pin(4, verdict.mark.name, { x: p.x + 14, y: p.y - 12 }, 'gold');
        }
        if (verdict.kind === 'city' && verdict.city.lat != null && stop === route.length - 1) {
          // Deliberately only a circle around the whole city, not a point.
          const p = put(verdict.city.lon, verdict.city.lat);
          g.strokeStyle = GOLD;
          g.lineWidth = 3;
          g.beginPath();
          g.arc(p.x, p.y, Math.max(12, (15 / 40075 / Math.cos((verdict.city.lat * Math.PI) / 180)) * cam.k), 0, 7);
          g.stroke();
          pin(4, verdict.city.name, { x: p.x + 20, y: p.y - 12 }, 'gold');
        }
        if (gps && t >= END) {
          const p = put(gps.lon, gps.lat);
          const r = Math.max(9, (50 / 40075 / Math.cos((gps.lat * Math.PI) / 180)) * cam.k);
          g.strokeStyle = GOLD;
          g.lineWidth = 2.5;
          g.beginPath();
          g.arc(p.x, p.y, r, 0, 7);
          g.stroke();
          pin(5, 'Stored in the file, roughly', { x: Math.min(w - 210, Math.max(8, p.x - 90)), y: Math.min(h - 34, p.y + r + 8) }, 'gold');
        }
        if (stop < 0 || !arrived) return;
        const r = route[stop];
        if (!r.text || (stop === route.length - 1 && (verdict.mark || verdict.city?.lat != null))) return;
        const c = r.box ? map.screen([(r.box[0] + r.box[2]) / 2, r.box[1]], cam, w, h) : { x: w / 2, y: 26 };
        pin(0, r.text, { x: Math.max(8, c.x - 60), y: Math.max(8, c.y - 32) }, stop === route.length - 1 ? '' : 'dim');
      };

      const drawFlat = () => {
        view2d.hidden = t >= 3 && t < SCAN_END;
        if (view2d.hidden) return;
        const { g, w, h } = fit(view2d);
        if (t >= MAP) return drawMap(g, w, h);
        g.fillStyle = '#04131c';
        g.fillRect(0, 0, w, h);
        const k = Math.min((w * 0.86) / photo.width, (h * 0.8) / photo.height);
        const full = { x: (w - photo.width * k) / 2, y: (h - photo.height * k) / 2, w: photo.width * k, h: photo.height * k };
        if (t >= SCAN_END) {
          // The model reads tile by tile. The frame shows where it currently is.
          g.globalAlpha = 0.5;
          g.drawImage(photo, full.x, full.y, full.w, full.h);
          g.globalAlpha = 1;
          const n = Math.min(tiles.length - 1, Math.floor(done * total + 0.01) - (total - tiles.length));
          const v = n < 0 ? { x: 0, y: 0, sx: photo.width, sy: photo.height } : { x: tiles[n].x, y: tiles[n].y, sx: tiles[n].s, sy: tiles[n].s };
          g.drawImage(photo, v.x, v.y, v.sx, v.sy, full.x + v.x * k, full.y + v.y * k, v.sx * k, v.sy * k);
          g.strokeStyle = TEAL;
          g.lineWidth = 2;
          g.strokeRect(full.x + v.x * k, full.y + v.y * k, v.sx * k, v.sy * k);
          return;
        }
        const z = ease(part(t, 1.3, 1.9));
        const k2 = Math.min((w * 0.7) / crop.width, (h * 0.84) / crop.height);
        const goal = { x: (w - crop.width * k2) / 2, y: (h - crop.height * k2) / 2, w: crop.width * k2, h: crop.height * k2 };
        const start = { x: full.x + roi.x * full.w, y: full.y + roi.y * full.h, w: roi.w * full.w, h: roi.h * full.h };
        g.globalAlpha = 1 - z;
        g.save();
        g.beginPath();
        g.rect(full.x, full.y, full.w, full.h * part(t, 0, 1));
        g.clip();
        g.drawImage(allEdges, full.x, full.y, full.w, full.h);
        g.restore();
        g.globalAlpha = 1;
        const r = Object.fromEntries(['x', 'y', 'w', 'h'].map((n) => [n, start[n] + (goal[n] - start[n]) * z]));
        if (t > 0.9) {
          g.globalAlpha = z;
          g.drawImage(crop, r.x, r.y, r.w, r.h);
          g.save();
          g.beginPath();
          g.rect(r.x, r.y, r.w, r.h * part(t, 1.9, 2.9));
          g.clip();
          g.drawImage(cropEdges, r.x, r.y, r.w, r.h);
          g.restore();
          g.globalAlpha = 1;
          g.strokeStyle = '#dff3f3';
          g.lineWidth = 1.5;
          g.strokeRect(r.x, r.y, r.w, r.h);
        }
      };

      const words = () => {
        if (t < 1.5) return ['Looking for edges', 'Section', 'Signal'];
        if (t < 3) return ['Tracing edges', 'Section', 'Features'];
        if (t < SCAN_END) return ['Estimating depth', '3D model', 'Features'];
        if (t < MAP) return [reading ? 'Reading signs' : done ? 'Comparing with the whole world' : 'Loading the image model', 'Reading features', 'Compare'];
        if (t < END) return ['Weighing up countries', 'World map', 'Most likely countries'];
        return [headline(result.verdict), 'World map', 'Most likely countries'];
      };

      const loop = (time) => {
        raf = requestAnimationFrame(loop);
        const dt = Math.min(0.5, Math.max(0, (time - last) / 1000));
        last = time;
        // The map only starts when the model has really finished.
        t = hurry ? (result ? END : MAP - 0.01) : t + dt;
        if (!result) t = Math.min(t, MAP - 0.01);
        const [line, big, small] = words();
        nowText.textContent = line;
        nowPct.textContent = t < MAP && t > SCAN_END ? `${Math.round(done * 100)}%` : '';
        now.classList.toggle('found', t >= END && result.verdict.kind !== 'none');
        bigTitle.textContent = big;
        infoTitle.textContent = small;
        bigSide.textContent = t >= MAP ? 'Map data: Natural Earth' : '';
        infoSide.textContent = t >= MAP ? 'Estimate' : '';
        STEPS.forEach(([a, b], i) => {
          bars[i].fill.style.width = `${(i === 2 ? (t < a ? 0 : done) : part(t, a, b)) * 100}%`;
          bars[i].li.classList.toggle('on', t >= a);
        });
        for (const p of pins) p.hidden = true;
        drawShot();
        drawInfo();
        if (t >= 3 && t < SCAN_END) {
          scan.fit();
          scan.draw(ease(part(t, 3, 4.5)), -0.75 + (t - 3) * 0.24);
        }
        drawFlat();
        if (t >= END && !finished) { finished = true; showTruth(); }
      };

      function showTruth() {
        const { verdict, clues, gps, gpsLand } = result;
        const found = [facts.place && 'the exact place', facts.time && 'date and time', facts.device && `the device (${facts.device})`].filter(Boolean);
        const list = found.length > 1 ? `${found.slice(0, -1).join(', ')} and ${found.at(-1)}` : found[0];
        const parts = [explain(verdict)];
        if (clues.found.length) parts.push(`Signs: ${clues.found.slice(0, 3).map((f) => `“${f.text}” (${f.why})`).join(', ')}.`);
        if (gps) parts.push(`Stored place: ${gpsLand ?? 'at sea'}, shown only roughly on the map.`);
        parts.push(source.moving ? 'Video files can contain the exact place and time, which this app does not read. Keep the original for the police.' : found.length ? `The file contains ${list}. Keep the original for the police.` : 'No place, time or device is stored in the file.');
        const text = el('p', { textContent: parts.join(' ') });
        const save = el('button', { textContent: 'Save copy without data', hidden: !found.length, onclick: async () => {
          try {
            // Once redrawn, the picture contains only colours and no metadata.
            const clean = await photo.convertToBlob({ type: 'image/jpeg', quality: 0.93 });
            if (await window.hg.saveFile(`${source.name.replace(/\.[^.]+$/, '')}-clean.jpg`, await clean.arrayBuffer())) text.textContent = 'Saved. The copy contains no place, time or device. For a police report, use the original file.';
          } catch {
            text.textContent = 'Saving failed. Choose another folder.';
          }
        } });
        truth.replaceChildren(text, el('button', { className: 'main', textContent: 'Make report', onclick: () => askReport(text) }), save,
          el('button', { textContent: 'Other section', onclick: () => { stop(); mark(frames, pick, source); } }),
          el('button', { textContent: 'Other file', onclick: () => showStart() }));
      }

      /** Asks for witness details and saves everything as one file. */
      function askReport(text) {
        const { verdict, clues } = result;
        const field = (label, input) => ({ input, box: el('label', { className: 'field' }, el('span', { textContent: label }), input) });
        const what = field('What happened?', el('textarea', { rows: 4 }));
        const when = field('When?', el('input', {}));
        const where = field('What do you know about the place?', el('textarea', { rows: 2 }));
        const dialog = el('dialog', { className: 'report', onclose: () => dialog.remove() });
        const form = el('form', { onsubmit: async (e) => {
          e.preventDefault();
          try {
            const small = cutOut(photo, 0, 0, photo.width, photo.height, Math.min(1200, photo.width), (Math.min(1200, photo.width) * photo.height) / photo.width);
            const image = await small.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
            const picture = await new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(image); });
            const html = buildReport({
              file: source.name, size: source.size, moving: source.moving, hash: source.hash, facts, picture,
              result: headline(verdict), list: verdict.list.slice(0, 5).map((c) => `${c.name} ${share(c.p)}`).join(', '),
              clues: clues.found.map((f) => `“${f.text}”: ${f.why}`).join('\n'),
              notes: { what: what.input.value.trim(), when: when.input.value.trim(), where: where.input.value.trim() },
              made: new Date().toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' }),
            });
            if (await window.hg.saveFile('location-report.html', new TextEncoder().encode(html).buffer)) text.textContent = 'Report saved. Take it to the police together with the original file.';
          } catch (err) {
            console.error(err);
            text.textContent = 'Saving failed. Choose another folder.';
          }
          dialog.close();
        } }, el('h2', { textContent: 'Report for the police' }),
        el('p', { textContent: 'Write down only what you saw yourself. The report is saved on your PC and is not sent anywhere.' }),
        what.box, when.box, where.box,
        el('div', { className: 'bar' }, el('button', { className: 'main', textContent: 'Save report' }), el('button', { type: 'button', textContent: 'Cancel', onclick: () => dialog.close() })));
        dialog.append(form);
        host.append(dialog);
        dialog.showModal();
      }

      const views = viewsOf(photo.width, photo.height, roi);
      const rest = frames.filter((f) => f !== photo);
      const total = views.length + rest.length + tiles.length;
      let GEO = { info: { countries: { length: 0 }, cities: { length: 0 }, marks: { length: 0 } } };
      raf = requestAnimationFrame(loop);
      try {
        const brain = await getBrain();
        if (mine !== run) return;
        GEO = brain.geo;
        const out = [];
        const jobs = [...views.map((v) => [photo, v]), ...rest.map((f) => [f, viewsOf(f.width, f.height, roi)[0]]), ...tiles.map((v) => [photo, v])];
        for (const [f, v] of jobs) {
          out.push(await brain.read(cutOut(f, v.x, v.y, v.s, v.s, 224, 224)));
          if (mine !== run) return;
          done = out.length / total;
        }
        reading = true;
        const lines = [];
        for (const f of [photo, ...rest].slice(0, 4)) {
          lines.push(...await brain.signs(f));
          if (mine !== run) return;
        }
        const clues = readClues(lines, brain.book);
        const { geo, map } = brain;
        const seen = out.slice(0, total - tiles.length);
        const verdict = geo.judge(seen, clues);
        const goal = verdict.land ?? verdict.list[0];
        const at = geo.info.countries.findIndex((c) => c.code === goal.code);
        const heat = out.slice(total - tiles.length).map((e) => geo.countries([e])[at]);
        const high = Math.max(...heat), low = Math.min(...heat);
        warmth = heat.map((v) => (v - low) / (high - low || 1));
        const box = (c) => map.byId.get(c.id)?.box;
        const visit = verdict.list.slice(0, 4).filter((c) => c.code !== verdict.land?.code && c.p >= 0.03 && box(c)).slice(0, 3).reverse()
          .map((c) => ({ box: box(c), least: 0.02, text: `${c.name} ${share(c.p)}` }));
        const members = geo.info.countries.filter((c) => c.region === verdict.region).map((c) => c.id);
        const last = verdict.kind === 'mark' ? (() => { const [x, y] = project(verdict.mark.lon, verdict.mark.lat); return { box: [x, y, x, y], least: 0.03 }; })()
          : verdict.kind === 'city' && verdict.city.lat != null ? (() => { const [x, y] = project(verdict.city.lon, verdict.city.lat); return { box: [x, y, x, y], least: 0.02 }; })()
          : verdict.kind === 'land' || verdict.kind === 'city' ? { box: box(verdict.land), least: 0.012, text: `${verdict.land.name} ${share(verdict.land.p)}` }
            : verdict.kind === 'region' ? { box: map.around(members), text: `${verdict.region} ${share(verdict.share)}` }
              : { box: null, text: 'No clear result' };
        const gpsShape = facts.place && map.at(facts.place.lon, facts.place.lat);
        result = {
          verdict, clues, map, route: [...visit, last], gps: facts.place,
          gpsLand: gpsShape && (geo.info.countries.find((c) => c.id === gpsShape.id)?.name ?? gpsShape.name),
          wins: verdict.land ? [verdict.land.id] : verdict.kind === 'region' ? members : [],
        };
      } catch (err) {
        console.error(err);
        if (mine === run) showStart('The analysis failed. Restart the app and try again.');
      }
    }

    // Small crop as raw data for the point cloud
    const cropEdgesSource = (crop) => {
      const c = cutOut(crop, 0, 0, crop.width, crop.height, 260, (260 * crop.height) / crop.width);
      return c.getContext('2d').getImageData(0, 0, c.width, c.height);
    };

    showStart();
  },
  close() {
    leave();
    leave = () => {};
  },
};
