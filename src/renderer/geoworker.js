// Runs next to the interface: reads image features and text. Nothing leaves the PC.
import * as ort from 'onnxruntime-web/wasm';
import { textBoxes } from './ocr.js';

const MEAN = [0.48145466, 0.4578275, 0.40821073];
const STD = [0.26862954, 0.26130258, 0.27577711];
ort.env.wasm.numThreads = Math.min(8, Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) * 0.75)));
ort.env.wasm.wasmPaths = { mjs: new URL('ort-wasm-simd-threaded.mjs', self.location).href, wasm: new URL('ort-wasm-simd-threaded.wasm', self.location).href };
const options = { executionProviders: ['wasm'] };
let session = null;
let reader = null;

async function bytes(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path} is missing`);
  return new Uint8Array(await r.arrayBuffer());
}

async function start(parts) {
  const buffers = await Promise.all(parts.map(bytes));
  const all = new Uint8Array(buffers.reduce((n, b) => n + b.length, 0));
  buffers.reduce((at, b) => { all.set(b, at); return at + b.length; }, 0);
  return ort.InferenceSession.create(all, options);
}

async function embed(pixels) {
  const n = 224 * 224;
  const x = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = (pixels[i * 4 + c] / 255 - MEAN[c]) / STD[c];
  const { embedding } = await (await session).run({ image: new ort.Tensor('float32', x, [1, 3, 224, 224]) });
  return embedding.data;
}

/** The text models expect blue, green, red. */
function tensor(g, w, h, mean, std) {
  const { data } = g.getImageData(0, 0, w, h);
  const n = w * h;
  const x = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = (data[i * 4 + 2 - c] / 255 - mean[c]) / std[c];
  return new ort.Tensor('float32', x, [1, 3, h, w]);
}

/** Finds text in the picture and reads it. Returns [{ text, score }]. */
async function read(image) {
  reader ??= Promise.all([
    bytes('../ocr/det.onnx').then((b) => ort.InferenceSession.create(b, options)),
    bytes('../ocr/rec.onnx').then((b) => ort.InferenceSession.create(b, options)),
    fetch('../ocr/letters.json').then((r) => r.json()),
  ]);
  const [det, rec, letters] = await reader;
  const k = Math.min(1280 / Math.max(image.width, image.height), Math.max(1, 736 / Math.min(image.width, image.height)));
  const w = Math.max(32, Math.round((image.width * k) / 32) * 32), h = Math.max(32, Math.round((image.height * k) / 32) * 32);
  const canvas = new OffscreenCanvas(w, h);
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, 0, 0, w, h);
  const map = await det.run({ [det.inputNames[0]]: tensor(g, w, h, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]) });
  const out = [];
  for (const b of textBoxes(map[det.outputNames[0]].data, w, h).slice(0, 24)) {
    const lw = Math.min(960, Math.max(48, Math.round((b.w / b.h) * 48)));
    const line = new OffscreenCanvas(lw, 48);
    const l = line.getContext('2d', { willReadFrequently: true });
    l.imageSmoothingQuality = 'high';
    // Cut from the original, rotated by the angle of the line
    l.setTransform(lw / b.w, 0, 0, 48 / b.h, lw / 2, 24);
    l.rotate(-b.angle);
    l.translate(-b.x, -b.y);
    l.drawImage(image, 0, 0, w, h);
    const res = (await rec.run({ [rec.inputNames[0]]: tensor(l, lw, 48, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]) }))[rec.outputNames[0]];
    const [, steps, classes] = res.dims;
    let text = '', sum = 0, count = 0, before = 0;
    for (let s = 0; s < steps; s++) {
      let best = 0;
      for (let c = 1; c < classes; c++) if (res.data[s * classes + c] > res.data[s * classes + best]) best = c;
      if (best && best !== before) { text += letters[best]; sum += res.data[s * classes + best]; count++; }
      before = best;
    }
    if (count && sum / count > 0.6) out.push({ text: text.trim(), score: sum / count });
  }
  return out;
}

self.onmessage = async ({ data }) => {
  try {
    if (data.parts) {
      session ??= start(data.parts);
      await session;
      self.postMessage({ ready: true });
    } else if (data.image) {
      const lines = await read(data.image);
      data.image.close();
      self.postMessage({ id: data.id, result: lines });
    } else {
      self.postMessage({ id: data.id, result: await embed(data.pixels) });
    }
  } catch (err) {
    self.postMessage({ id: data.id, error: String(err?.message ?? err) });
  }
};
