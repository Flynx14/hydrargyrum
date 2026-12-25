import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

rmSync('dist-ui', { recursive: true, force: true });
mkdirSync('dist-ui', { recursive: true });
await build({
  entryPoints: ['src/renderer/app.js', 'src/renderer/style.css'],
  bundle: true,
  format: 'iife',
  minify: true,
  outdir: 'dist-ui',
  loader: { '.woff2': 'file' },
  logLevel: 'warning',
});
cpSync('src/renderer/index.html', 'dist-ui/index.html');
mkdirSync('dist-ui/vision');
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) cpSync(`node_modules/@mediapipe/tasks-vision/wasm/${f}`, `dist-ui/vision/${f}`);
cpSync('assets/face_landmarker.task', 'dist-ui/vision/face_landmarker.task');
for (const f of ['LICENSE', 'NOTICE']) cpSync(`node_modules/@mediapipe/tasks-vision/${f}`, `dist-ui/vision/${f}`);

// Photospotting: image model, weights and world map
mkdirSync('dist-ui/geo');
await build({ entryPoints: { worker: 'src/renderer/geoworker.js' }, bundle: true, format: 'iife', minify: true, outdir: 'dist-ui/geo', logLevel: 'warning', define: { 'import.meta.url': 'self.location.href' } });
for (const f of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) cpSync(`node_modules/onnxruntime-web/dist/${f}`, `dist-ui/geo/${f}`);
cpSync('node_modules/world-atlas/countries-110m.json', 'dist-ui/geo/world-coarse.json');
cpSync('node_modules/world-atlas/countries-50m.json', 'dist-ui/geo/world-fine.json');
cpSync('THIRD_PARTY.txt', 'dist-ui/geo/THIRD_PARTY.txt');
cpSync('assets/geo', 'dist-ui/geo', { recursive: true, filter: (f) => !f.endsWith('SHA256SUMS') });
cpSync('assets/ocr', 'dist-ui/ocr', { recursive: true });
