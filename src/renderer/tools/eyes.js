import { el } from '../stage.js';
import { capture, jump, loadVideo } from '../media.js';
import { FaceTracker, loadModel } from '../faces.js';
import { smooth, target } from '../gaze.js';

const FPS = 30;
const MAX_SECONDS = 20;
const THUMBS = 8;
const BLUE = '#2f62a8';
const ORANGE = '#cf611f';
let leave = () => {};

const icon = (d) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.innerHTML = `<path d="${d}"/>`;
  return s;
};
const PLAY = 'M7 4v16l13-8z';
const PAUSE = 'M7 4h4v16H7zM13 4h4v16h-4z';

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

/** Short fragments are almost always false detections and are dropped. */
function dropFlickers(samples, frames, least = 6) {
  let from = -1;
  let last = -1;
  const clear = () => { if (from >= 0 && last - from + 1 < least) for (let i = from; i <= last; i++) delete samples[i]; };
  for (let i = 0; i < frames; i++) {
    if (!samples[i]) continue;
    if (from < 0 || i - last > 4) { clear(); from = i; }
    last = i;
  }
  clear();
}

/** Turns the raw values of a person into smooth curves. */
function finish(person, frames) {
  dropFlickers(person.samples, frames);
  const pick = (fn) => smooth(Array.from({ length: frames }, (_, i) => {
    const s = person.samples[i];
    return s ? fn(s) : null;
  }));
  const open = (fn) => (s) => (s.blink ? null : fn(s));
  const gx = pick(open((s) => s.gaze.x)), gy = pick(open((s) => s.gaze.y)), gz = pick(open((s) => s.gaze.z));
  return {
    ex: pick((s) => s.eye.iris.x), ey: pick((s) => s.eye.iris.y),
    top: pick((s) => s.eye.top.y), low: pick((s) => s.eye.low.y), eyeWidth: pick((s) => s.eye.width),
    fx: pick((s) => s.face.x), fy: pick((s) => s.face.y), size: pick((s) => s.face.size),
    gx, gy, gz,
    count: person.samples.filter(Boolean).length,
  };
}

export const eyes = {
  open(host) {
    let run = 0;
    let camera = null;
    let url = null;
    let raf = 0;

    const stop = () => {
      run++;
      camera?.stop();
      cancelAnimationFrame(raf);
      if (url) URL.revokeObjectURL(url);
      url = null;
    };
    leave = stop;

    const showStart = (message = '') => {
      stop();
      const input = el('input', { type: 'file', accept: 'video/*,.mkv', hidden: true, onchange: () => { if (input.files[0]) analyse(input.files[0], input.files[0].name); } });
      const box = el('div', { className: 'gaze-start' },
        el('h2', { textContent: 'Where are the eyes looking?' }),
        el('p', { textContent: 'Open a video with clearly visible faces. The app follows the eyes frame by frame and draws the line of sight. Everything stays on your PC.' }),
        el('div', { className: 'actions' },
          el('button', { className: 'main', textContent: 'Open video', onclick: () => input.click() }),
          el('button', { textContent: 'Record with camera', onclick: record })),
        input,
        el('p', { className: 'error', textContent: message, aria: { role: 'alert' } }));
      box.ondrop = (e) => { e.preventDefault(); const [f] = e.dataTransfer.files; if (f) analyse(f, f.name); };
      host.replaceChildren(box);
    };

    async function record() {
      const mine = ++run;
      camera = capture(host, { seconds: 10, hint: 'Look at different spots while recording.' });
      try {
        const blob = await camera.done;
        if (mine !== run) return;
        if (blob) analyse(blob, 'Camera');
        else showStart();
      } catch (err) {
        if (mine === run) showStart(err.message);
      }
    }

    async function analyse(blob, name) {
      stop();
      const mine = run;
      const bar = el('progress', { max: 1, value: 0 });
      const text = el('p', { textContent: 'Loading video' });
      const video = el('video', { playsInline: true });
      host.replaceChildren(el('div', { className: 'gaze-start' }, el('h2', { textContent: 'Looking for eyes' }), bar, text));
      url = URL.createObjectURL(blob);
      try {
        await loadVideo(video, url);
      } catch {
        if (mine === run) showStart('This video cannot be opened. MP4 with H.264 always works.');
        return;
      }
      if (mine !== run) return;
      try {
        text.textContent = 'Starting face detection';
        const model = await loadModel();
        const duration = Math.min(video.duration, MAX_SECONDS);
        const frames = Math.max(1, Math.floor(duration * FPS));
        const tracker = new FaceTracker(model, video.videoWidth, video.videoHeight);
        const thumbs = [];
        for (let i = 0; i < frames; i++) {
          await jump(video, Math.min((i + 0.5) / FPS, video.duration - 0.001));
          if (mine !== run) return;
          tracker.step(video, i);
          if (i >= (thumbs.length * frames) / THUMBS) {
            const c = new OffscreenCanvas(160, 90);
            const k = Math.max(160 / video.videoWidth, 90 / video.videoHeight);
            c.getContext('2d').drawImage(video, (160 - video.videoWidth * k) / 2, (90 - video.videoHeight * k) / 2, video.videoWidth * k, video.videoHeight * k);
            thumbs.push(c);
          }
          bar.value = i / frames;
          text.textContent = `Frame ${i + 1} of ${frames}, ${tracker.people.length === 1 ? '1 person' : `${tracker.people.length} people`} found`;
          if (i % 4 === 0) await new Promise((r) => setTimeout(r));
        }
        const people = tracker.people.map((p) => finish(p, frames)).filter((p) => p.count >= Math.min(8, frames / 3)).sort((a, b) => b.count - a.count);
        if (!people.length) return showStart('I cannot find any eyes in this video. Faces should be large, sharp and not fully in profile.');
        showPlayer({ video, people, frames, thumbs, name });
      } catch (err) {
        console.error(err);
        if (mine === run) showStart('The analysis stopped. Try a shorter video.');
      }
    }

    function showPlayer({ video, people, frames, thumbs, name }) {
      let who = 0;
      let slow = false;
      const end = frames / FPS;
      const over = el('canvas');
      const detail = el('canvas');
      const graph = el('canvas');
      const strip = el('canvas', { className: 'strip' });
      const speed = el('button', { className: 'speed', onclick: () => setSpeed(!slow) });
      const zoom = el('span', { className: 'pill' });
      const time = el('span', { className: 'time' });
      const count = el('span', { className: 'frame' });
      const toggle = el('button', { className: 'round', aria: { label: 'Play or pause' }, onclick: () => (video.paused ? play() : video.pause()) });
      const skip = (n) => { video.pause(); video.currentTime = Math.min(end - 0.001, Math.max(0, video.currentTime + n / FPS)); };
      const note = el('span', { className: 'note', textContent: 'Estimated line of sight' });
      const chooser = el('div', { className: 'people', aria: { role: 'group', label: 'Person' } });

      const setSpeed = (s) => {
        slow = s;
        video.playbackRate = s ? 1 / 3 : 1;
        speed.textContent = s ? '⅓×' : '▶ 1×';
        speed.setAttribute('aria-label', s ? 'Slow motion, switch to normal' : 'Normal speed, switch to slow motion');
      };
      const play = () => {
        if (video.currentTime >= end - 0.05) video.currentTime = 0;
        video.play().catch(() => {});
      };
      const choose = (i) => {
        who = i;
        [...chooser.children].forEach((b, n) => b.setAttribute('aria-pressed', String(n === i)));
      };
      if (people.length > 1) chooser.append(...people.map((_, i) => el('button', { textContent: `Person ${i + 1}`, onclick: () => choose(i) })));
      choose(0);
      setSpeed(false);

      const stageBox = el('div', { className: 'gaze-video' }, video, over, speed, el('span', { className: 'source', textContent: name }), note, chooser);
      over.onclick = (e) => {
        const b = over.getBoundingClientRect();
        const m = frameBox(b.width, b.height);
        const x = (e.clientX - b.left - m.x) / m.k, y = (e.clientY - b.top - m.y) / m.k;
        const f = frameNo();
        const hit = people.findIndex((p) => p.fx[f] != null && Math.hypot(p.fx[f] - x, p.fy[f] - y) < p.size[f] * 0.7);
        if (hit >= 0) choose(hit);
      };
      strip.onpointerdown = strip.onpointermove = (e) => {
        if (e.type === 'pointerdown') strip.setPointerCapture(e.pointerId);
        else if (!e.buttons) return;
        const b = strip.getBoundingClientRect();
        video.pause();
        video.currentTime = Math.min(end - 0.001, Math.max(0, ((e.clientX - b.left) / b.width) * end));
      };
      host.replaceChildren(el('div', { className: 'gaze' }, stageBox,
        el('div', { className: 'card eye-card' }, el('header', {}, el('h3', { textContent: 'Eye close-up' }), zoom), detail),
        el('div', { className: 'card graph-card' }, el('header', {}, el('h3', { textContent: 'Eye movement' }),
          el('span', { className: 'key blue', textContent: 'Horizontal' }), el('span', { className: 'key orange', textContent: 'Vertical' })), graph),
        el('div', { className: 'card transport' },
          el('button', { className: 'step', aria: { label: 'One frame back' }, onclick: () => skip(-1) }, icon('M5 4h3v16H5zM20 4v16L9 12z')), toggle,
          el('button', { className: 'step', aria: { label: 'One frame forward' }, onclick: () => skip(1) }, icon('M16 4h3v16h-3zM4 4v16l11-8z')),
          time, strip, count, el('button', { textContent: 'New video', onclick: () => showStart() }))));

      const frameNo = () => Math.min(frames - 1, Math.max(0, Math.floor(video.currentTime * FPS)));
      const frameBox = (w, h) => {
        const k = Math.min(w / video.videoWidth, h / video.videoHeight);
        return { k, x: (w - video.videoWidth * k) / 2, y: (h - video.videoHeight * k) / 2 };
      };

      // Both curves share one scale, so that their swings stay comparable.
      const range = people.map((p) => {
        const all = [...p.gx, ...p.gy].filter((v) => v != null);
        const lo = Math.min(...all), hi = Math.max(...all), pad = Math.max(0.05, (hi - lo) * 0.12);
        return [lo - pad, hi + pad];
      });

      const drawOverlay = (f) => {
        const { g, w, h } = fit(over);
        const m = frameBox(w, h);
        const X = (x) => m.x + x * m.k, Y = (y) => m.y + y * m.k;
        people.forEach((p, i) => {
          if (i === who || p.fx[f] == null) return;
          g.strokeStyle = 'rgba(255,255,255,.55)';
          g.lineWidth = 1.5;
          g.beginPath();
          g.arc(X(p.fx[f]), Y(p.fy[f]), p.size[f] * m.k * 0.62, 0, 7);
          g.stroke();
        });
        const p = people[who];
        if (p.ex[f] == null) { note.textContent = 'Face not visible right now'; return; }
        const ex = X(p.ex[f]), ey = Y(p.ey[f]);
        g.shadowColor = 'rgba(0,0,0,.6)';
        g.shadowBlur = 5;
        g.strokeStyle = g.fillStyle = '#fff';
        const ring = (x, y, r, dot) => {
          g.lineWidth = 2.4;
          g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke();
          g.beginPath(); g.arc(x, y, dot, 0, 7); g.fill();
        };
        const others = people.filter((o) => o !== p && o.fx[f] != null).map((o) => ({ x: o.fx[f], y: o.fy[f] }));
        const aim = p.gx[f] == null ? undefined : target({ x: p.ex[f], y: p.ey[f] }, { x: p.gx[f], y: p.gy[f], z: p.gz[f] }, others, video.videoWidth, video.videoHeight);
        note.textContent = aim === undefined ? 'Eyes closed' : aim ? 'Estimated line of sight' : 'Looking at the camera';
        if (aim) {
          const tx = X(aim.x), ty = Y(aim.y);
          const l = Math.hypot(tx - ex, ty - ey) || 1, ux = (tx - ex) / l, uy = (ty - ey) / l;
          g.lineWidth = 2;
          if (l > 24) {
            g.beginPath();
            g.moveTo(ex + ux * 9, ey + uy * 9);
            g.lineTo(tx - ux * 13, ty - uy * 13);
            for (const k of [0.25, 0.5, 0.75]) {
              const x = ex + ux * l * k, y = ey + uy * l * k;
              g.moveTo(x - uy * 5, y + ux * 5);
              g.lineTo(x + uy * 5, y - ux * 5);
            }
            g.stroke();
          }
          ring(tx, ty, 12, 3.4);
          g.beginPath();
          for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(tx + a * 9, ty + b * 9); g.lineTo(tx + a * 17, ty + b * 17); }
          g.stroke();
        }
        ring(ex, ey, 8, 2.6);
      };

      const drawDetail = (f) => {
        const { g, w, h } = fit(detail);
        g.fillStyle = '#10171c';
        g.fillRect(0, 0, w, h);
        const p = people[who];
        if (p.ex[f] == null) return;
        const cut = Math.max(24, p.eyeWidth[f] * 3.4); // width of the crop in the video
        const k = w / cut;
        const sx = p.ex[f] - cut / 2, sy = p.ey[f] - h / k / 2;
        g.imageSmoothingQuality = 'high';
        g.drawImage(video, sx, sy, cut, h / k, 0, 0, w, h);
        const b = over.getBoundingClientRect();
        zoom.textContent = `${(k / frameBox(b.width, b.height).k).toFixed(1)}×`;
        g.fillStyle = '#fff';
        g.shadowColor = '#000';
        g.shadowBlur = 4;
        const x = w / 2, top = (p.top[f] - sy) * k - 6, low = (p.low[f] - sy) * k + 6;
        g.beginPath();
        g.moveTo(x, top); g.lineTo(x - 7, top - 9); g.lineTo(x + 7, top - 9); g.closePath();
        g.moveTo(x, low); g.lineTo(x - 7, low + 9); g.lineTo(x + 7, low + 9); g.closePath();
        g.fill();
      };

      const drawGraph = (f) => {
        const { g, w, h } = fit(graph);
        g.strokeStyle = '#dfe2e3';
        g.lineWidth = 1;
        g.beginPath();
        for (let i = 0; i <= 10; i++) { const x = 1 + (i / 10) * (w - 2); g.moveTo(x, 0); g.lineTo(x, h); }
        for (let i = 0; i <= 4; i++) { const y = 1 + (i / 4) * (h - 2); g.moveTo(0, y); g.lineTo(w, y); }
        g.stroke();
        const p = people[who];
        const [lo, hi] = range[who];
        const X = (i) => 6 + (i / Math.max(1, frames - 1)) * (w - 12);
        const Y = (v) => h - ((v - lo) / (hi - lo)) * h;
        g.strokeStyle = '#8d979c';
        g.beginPath(); g.moveTo(X(f), 0); g.lineTo(X(f), h); g.stroke();
        for (const [list, color] of [[p.gx, BLUE], [p.gy, ORANGE]]) {
          for (const past of [false, true]) {
            g.strokeStyle = color;
            g.globalAlpha = past ? 1 : 0.28;
            g.lineWidth = past ? 3 : 2;
            g.lineJoin = 'round';
            g.beginPath();
            let pen = false;
            for (let i = past ? 0 : f; i < (past ? f + 1 : frames); i++) {
              if (list[i] == null) { pen = false; continue; }
              g[pen ? 'lineTo' : 'moveTo'](X(i), Y(list[i]));
              pen = true;
            }
            g.stroke();
          }
          if (list[f] != null) { g.fillStyle = color; g.beginPath(); g.arc(X(f), Y(list[f]), 5, 0, 7); g.fill(); }
        }
      };

      const drawStrip = (t) => {
        const { g, w, h } = fit(strip);
        thumbs.forEach((c, i) => {
          const cw = w / THUMBS;
          const k = Math.max(cw / 160, (h - 8) / 90);
          g.drawImage(c, (160 - cw / k) / 2, (90 - (h - 8) / k) / 2, cw / k, (h - 8) / k, i * cw + 0.5, 4, cw - 1, h - 8);
        });
        const x = Math.min(w - 5, Math.max(5, (t / end) * w));
        g.fillStyle = '#fff';
        g.strokeStyle = '#1d2830';
        g.lineWidth = 1.5;
        g.beginPath();
        g.roundRect(x - 4, 1, 8, h - 2, 4);
        g.fill();
        g.stroke();
      };

      let paused = null;
      const loop = () => {
        raf = requestAnimationFrame(loop);
        const t = Math.min(end, video.currentTime);
        if (video.currentTime >= end - 0.02 && (!video.paused || video.ended)) {
          // First at normal speed, then once more in slow motion.
          if (!slow) { setSpeed(true); video.currentTime = 0; video.play().catch(() => {}); } else video.pause();
        }
        const f = frameNo();
        drawOverlay(f);
        drawDetail(f);
        drawGraph(f);
        drawStrip(t);
        time.textContent = `${t.toFixed(2)} s`;
        count.textContent = `Frame ${String(f + 1).padStart(3, '0')} of ${frames}`;
        if (paused !== video.paused) {
          paused = video.paused;
          toggle.replaceChildren(icon(paused ? PLAY : PAUSE));
        }
      };
      video.currentTime = 0;
      play();
      loop();
      const old = leave;
      leave = () => { video.pause(); old(); };
    }

    showStart();
  },
  close() {
    leave();
    leave = () => {};
  },
};
