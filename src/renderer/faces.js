// Follows faces through a video. Runs entirely on the PC (MediaPipe Face Landmarker).
import { FaceLandmarker } from '@mediapipe/tasks-vision';
import { gazeVector } from './gaze.js';

const CROP = 384;
let loading = null;

export function loadModel() {
  loading ??= FaceLandmarker.createFromOptions(
    { wasmLoaderPath: 'vision/vision_wasm_internal.js', wasmBinaryPath: 'vision/vision_wasm_internal.wasm' },
    {
      baseOptions: { modelAssetPath: 'vision/face_landmarker.task', delegate: 'CPU' },
      runningMode: 'IMAGE', numFaces: 3, minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.6,
      outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true,
    },
  ).catch((err) => { loading = null; throw err; });
  return loading;
}

// Per eye: outer and inner corner, upper and lower lid, centre of the iris
const EYES = [[33, 133, 159, 145, 468], [263, 362, 386, 374, 473]];

function read(result, i, roi) {
  const pts = result.faceLandmarks[i];
  const at = (n) => ({ x: roi.x + pts[n].x * roi.s, y: roi.y + pts[n].y * roi.s });
  let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
  for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  const size = Math.max(x1 - x0, y1 - y0) * roi.s;
  const eyes = EYES.map(([a, b, top, low, iris]) => {
    const p = at(a), q = at(b);
    return { width: Math.hypot(p.x - q.x, p.y - q.y), iris: at(iris), top: at(top), low: at(low) };
  });
  const eye = eyes[0].width > eyes[1].width ? eyes[0] : eyes[1]; // the eye closer to the camera
  const shape = Object.fromEntries(result.faceBlendshapes[i].categories.map((c) => [c.categoryName, c.score]));
  // The person's left eye is on the right in the picture.
  const side = (shape.eyeLookOutLeft - shape.eyeLookInLeft + shape.eyeLookInRight - shape.eyeLookOutRight) / 2;
  const up = (shape.eyeLookUpLeft + shape.eyeLookUpRight - shape.eyeLookDownLeft - shape.eyeLookDownRight) / 2;
  return {
    face: { x: roi.x + ((x0 + x1) / 2) * roi.s, y: roi.y + ((y0 + y1) / 2) * roi.s, size },
    eye,
    blink: Math.min(shape.eyeBlinkLeft, shape.eyeBlinkRight) > 0.6,
    gaze: gazeVector(result.facialTransformationMatrixes[i].data, { side, up }),
  };
}

export class FaceTracker {
  constructor(model, width, height) {
    this.model = model;
    this.w = width;
    this.h = height;
    this.people = []; // { samples: [], last: frame number, face }
    this.canvas = new OffscreenCanvas(CROP, CROP);
    this.g = this.canvas.getContext('2d', { willReadFrequently: true });
  }

  look(source, roi) {
    this.g.fillStyle = '#000';
    this.g.fillRect(0, 0, CROP, CROP);
    this.g.drawImage(source, roi.x, roi.y, roi.s, roi.s, 0, 0, CROP, CROP);
    const r = this.model.detect(this.canvas);
    // Backs of heads and patterns stand out because their "eyes" are much too narrow.
    return r.faceLandmarks.map((_, i) => read(r, i, roi)).filter((f) => f.eye.width > f.face.size * 0.1);
  }

  // The whole picture and overlapping crops, so that small faces are found too.
  search(source) {
    const { w, h } = this;
    const long = Math.max(w, h), short = Math.min(w, h);
    const rois = [{ x: (w - long) / 2, y: (h - long) / 2, s: long }];
    for (const s of [short, short * 0.6]) {
      const nx = Math.ceil((w - s) / (s * 0.6)) + 1, ny = Math.ceil((h - s) / (s * 0.6)) + 1;
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) rois.push({ x: nx > 1 ? ((w - s) * i) / (nx - 1) : 0, y: ny > 1 ? ((h - s) * j) / (ny - 1) : 0, s });
    }
    return rois.flatMap((r) => this.look(source, r));
  }

  step(source, n) {
    const near = (a, b, k) => Math.hypot(a.x - b.x, a.y - b.y) < Math.max(a.size, b.size) * k;
    const seen = [];
    for (const p of this.people) {
      const lost = n - p.last;
      if (lost > 15) continue;
      const s = p.face.size * (lost > 1 ? 2.8 : 2.1);
      const found = this.look(source, { x: p.face.x - s / 2, y: p.face.y - s / 2, s }).find((f) => near(f.face, p.face, 0.6) && Math.abs(Math.log(f.face.size / p.face.size)) < 0.45);
      if (!found || seen.some((o) => near(o, found.face, 0.4))) continue;
      this.put(p, n, found);
      seen.push(found.face);
    }
    if (n % (seen.length ? 12 : 4)) return; // The full search is expensive
    for (const f of this.search(source)) {
      if (seen.some((o) => near(o, f.face, 0.6))) continue;
      const back = this.people.find((p) => p.last < n && near(p.face, f.face, 1.5) && Math.abs(Math.log(f.face.size / p.face.size)) < 0.6);
      const person = back ?? { samples: [], last: n, face: f.face };
      if (!back) this.people.push(person);
      this.put(person, n, f);
      seen.push(f.face);
    }
  }

  put(person, n, found) {
    person.samples[n] = found;
    person.last = n;
    person.face = found.face;
  }
}
