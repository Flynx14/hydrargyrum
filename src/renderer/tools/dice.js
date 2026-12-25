import { detectHits, envelope } from '../analysis.js';
import { forecast, runEndingOn, shares } from '../sim.js';
import { countPips, cupTrack, findDice, motion, toGray } from '../vision.js';
import { CupScene } from '../scene.js';
import { jump, loadVideo } from '../media.js';
import { setStage } from '../stage.js';
import { Timeline } from '../timeline.js';

const $ = (id) => document.getElementById(id);
const video = $('video');
const MAX_SECONDS = 40;
const FPS = 30;
const percent = (x) => `${Math.round(x * 100)}%`;
const idle = () => new Promise((r) => setTimeout(r));

let clip = null; // loaded video with its sound
let result = null; // analysis
let scene = null;
let log = [];
let loadId = 0;

const timeline = new Timeline($('timeline'), (t) => seekTo(t));

class UserError extends Error {}

function stage(name) {
  setStage(name);
  $('again').hidden = name === 'start';
  if (name !== 'lab') $('status').textContent = '';
}

function clear() {
  loadId++;
  video.pause();
  video.removeAttribute('src');
  video.load();
  if (clip) URL.revokeObjectURL(clip.url);
  clip = null;
  result = null;
  stopCamera();
  document.body.classList.remove('setup', 'busy');
}

function reset(message = '') {
  clear();
  $('start-error').textContent = message;
  stage('start');
}

/* ---------- Load video ---------- */

function grab(el, width) {
  const w = Math.round(width);
  const h = Math.round((w * el.videoHeight) / el.videoWidth);
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(el, 0, 0, w, h);
  return g.getImageData(0, 0, w, h);
}

async function readSound(blob) {
  const ctx = new OfflineAudioContext(1, 1, 44100);
  let buffer;
  try {
    buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
  } catch {
    throw new UserError('This video has no readable sound. The app needs to hear the die rattle.');
  }
  const mono = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < mono.length; i++) mono[i] += data[i] / buffer.numberOfChannels;
  }
  return { mono, rate: buffer.sampleRate };
}

async function openClip(blob) {
  const id = ++loadId;
  const url = URL.createObjectURL(blob);
  $('start-error').textContent = '';
  stage('lab');
  document.body.classList.add('setup', 'busy');
  busy('Loading video', 0);
  try {
    try {
      await loadVideo(video, url);
    } catch {
      throw new UserError('This video cannot be opened. MP4 with H.264 always works. On iPhone: Settings, Camera, Formats, “Most Compatible”.');
    }
    const sound = await readSound(blob);
    if (id !== loadId) return URL.revokeObjectURL(url);
    const duration = Math.min(video.duration, MAX_SECONDS);
    clip = { url, sound, duration, startTop: undefined, die: null };
    await jump(video, Math.min(0.1, duration / 2));
    if (id !== loadId) return;
    document.body.classList.remove('busy');
    showSetup();
  } catch (err) {
    if (id !== loadId) return URL.revokeObjectURL(url);
    URL.revokeObjectURL(url);
    if (!(err instanceof UserError)) console.error(err);
    reset(err instanceof UserError ? err.message : 'The video could not be loaded. Try another file.');
  }
}

function busy(text, k) {
  $('busy-text').textContent = text;
  $('busy-bar').value = k;
}

/* ---------- Start position ---------- */

function videoBox() {
  const box = $('real').getBoundingClientRect();
  const k = Math.min(box.width / video.videoWidth, box.height / video.videoHeight);
  const w = video.videoWidth * k, h = video.videoHeight * k;
  return { left: (box.width - w) / 2, top: (box.height - h) / 2, w, h, k };
}

function drawMark(die) {
  const m = $('mark');
  m.hidden = !die;
  if (!die) return;
  const b = videoBox();
  m.style.left = `${b.left + die.x * b.k}px`;
  m.style.top = `${b.top + die.y * b.k}px`;
  m.style.width = m.style.height = `${die.r * 2.2 * b.k}px`;
}

/** Reads the die in the current frame. near: the spot where it should be. */
function readDie(near) {
  const W = 240;
  const scale = video.videoWidth / W;
  const spots = near
    ? [near]
    : findDice(grab(video, W)).map((d) => ({ x: d.x * scale, y: d.y * scale, r: d.r * scale }));
  for (const die of spots) {
    const side = die.r * 2.3;
    const g = new OffscreenCanvas(180, 180).getContext('2d');
    g.drawImage(video, die.x - side / 2, die.y - side / 2, side, side, 0, 0, 180, 180);
    const number = countPips(g.getImageData(0, 0, 180, 180));
    if (number) return { die, number };
  }
  return { die: spots[0] ?? null, number: null };
}

function numberButtons(host, chosen, onPick) {
  host.replaceChildren(
    ...[1, 2, 3, 4, 5, 6].map((n) => {
      const b = document.createElement('button');
      b.textContent = n;
      b.setAttribute('aria-pressed', String(n === chosen));
      b.onclick = () => onPick(n);
      return b;
    }),
  );
}

function chooseStart(n) {
  clip.startTop = n;
  numberButtons($('start-numbers'), n, chooseStart);
  $('unknown').setAttribute('aria-pressed', String(n === null));
  $('analyse').disabled = n === undefined;
}

function applyReading({ die, number }) {
  clip.die = die;
  drawMark(die);
  $('setup-hint').textContent = !die
    ? 'Click the die in the video or pick the number yourself.'
    : number
      ? `Detected: ${number}. If that is wrong, pick the right number.`
      : 'The die is marked, but the number was not readable. Pick it yourself.';
  chooseStart(number ?? undefined);
}

function showSetup() {
  document.body.classList.add('setup');
  $('real-chip').textContent = 'Start';
  $('status').textContent = '';
  applyReading(readDie());
}

$('real').addEventListener('click', (e) => {
  if (!clip || !document.body.classList.contains('setup') || document.body.classList.contains('busy')) return;
  const b = videoBox();
  const box = $('real').getBoundingClientRect();
  const x = (e.clientX - box.left - b.left) / b.k;
  const y = (e.clientY - box.top - b.top) / b.k;
  if (x < 0 || y < 0 || x > video.videoWidth || y > video.videoHeight) return;
  applyReading(readDie({ x, y, r: clip.die?.r ?? video.videoWidth * 0.08 }));
});

/* ---------- Analysis ---------- */

async function analyse() {
  const id = loadId;
  document.body.classList.add('busy');
  drawMark(null);
  busy('Looking for hits', 0.03);
  await idle();
  const { mono, rate } = clip.sound;
  const heard = mono.subarray(0, Math.floor(clip.duration * rate));
  const hits = detectHits(heard, rate, Number($('sens').value));
  if (!hits.length) {
    return reset('I cannot hear a die in this video. Use a hard table, move closer and do not talk while shaking.');
  }
  if (!clip.steps) {
    const steps = [];
    const frames = Math.floor((clip.duration - 0.05) * FPS);
    let before = null;
    for (let i = 0; i < frames; i++) {
      await jump(video, (i + 0.5) / FPS);
      if (id !== loadId) return;
      const image = grab(video, 96);
      const gray = toGray(image);
      if (before) steps.push(motion(before, gray, image.width, image.height));
      before = gray;
      if (i % 5 === 0) busy('Tracking the cup', 0.05 + 0.85 * (i / frames));
    }
    clip.steps = steps;
  }
  busy('Calculating 600 possible flights', 0.93);
  await idle();
  conclude(hits);
  document.body.classList.remove('busy', 'setup');
  $('mark').hidden = true;
  await jump(video, 0);
  if (id !== loadId) return;
  openScene();
  play();
}

/** First clear movement after the last hit: the cup goes up. */
function findReveal(last) {
  const from = last + 0.12;
  const limit = Math.min(clip.duration - 0.02, last + 4);
  for (let i = 0; i < clip.steps.length; i++) {
    const t = (i + 1) / FPS;
    if (t >= from && clip.steps[i].change > 5) return Math.min(limit, t);
  }
  return Math.max(last + 0.05, Math.min(limit, last + 0.5));
}

function conclude(hits) {
  const first = hits[0].t;
  const last = hits[hits.length - 1].t;
  const track = cupTrack(clip.steps, 0, FPS, first - 0.02, last + 0.05);
  const options = { startTop: clip.startTop, push: track.push };
  const guess = forecast(hits, options);
  const run = runEndingOn(hits, options, guess.finals, guess.number);
  result = {
    hits, options, guess, run,
    plan: { cover: Math.max(0, first - 0.75), first, last, reveal: findReveal(last), track },
    phase: 'listen', // listen → guess → lifted → done
    real: null,
  };
  timeline.set({ duration: clip.duration, wave: envelope(clip.sound.mono.subarray(0, clip.duration * clip.sound.rate), 560), hits, contacts: contactsOf(run) });
  $('sim-chip').className = 'chip';
  showVerdict();
}

// The contacts come from the run itself, not from the list of hits.
const contactsOf = (run) => run.segments.slice(1).map((s, i) => ({ t: s.t0, s: run.hits[i].s }));

function openScene() {
  if (!scene) scene = new CupScene($('scene'));
  scene.resize();
}

/* ---------- Playback ---------- */

const limit = () => (result && (result.phase === 'listen' || result.phase === 'guess') ? result.plan.reveal : clip.duration);

function play() {
  if (!result) return;
  if (video.currentTime >= limit() - 0.05) video.currentTime = 0;
  video.play().catch(() => {});
}

function seekTo(t) {
  if (!result || document.body.classList.contains('busy')) return;
  video.pause();
  video.currentTime = Math.min(t, limit());
}

function frame() {
  requestAnimationFrame(frame);
  if (!result || !scene || document.body.classList.contains('busy')) return;
  let t = video.currentTime;
  const end = limit();
  if (t >= end) {
    if (!video.paused) {
      video.pause();
      video.currentTime = end;
    }
    t = end;
    if (result.phase === 'listen') { result.phase = 'guess'; showVerdict(); }
    if (result.phase === 'lifted') askReal();
  }
  $('play').textContent = video.paused ? 'Play' : 'Pause';
  drawFrame(t);
}

function drawFrame(t) {
  const { plan, run, guess, hits, phase } = result;
  const at = scene.draw(run, plan, t);
  timeline.draw(t);

  const heard = hits.filter((h) => h.t <= t).length;
  $('status').textContent = `${t.toFixed(2)} s, hit ${heard} of ${hits.length}`;

  // Label next to the die, inside the area
  const tag = $('tag');
  tag.textContent = at.speed ? `${at.top} on top at ${at.speed.toFixed(1)} m/s` : `${at.top} on top, at rest`;
  const right = at.x < scene.width * 0.6;
  const tx = right ? at.x + 60 : at.x - 60 - tag.offsetWidth;
  const ty = Math.max(90, at.y - 70);
  tag.style.transform = `translate(${tx}px, ${ty}px)`;
  const line = document.querySelector('#leader line');
  const ends = { x1: at.x, y1: at.y, x2: right ? tx : tx + tag.offsetWidth, y2: ty + 14 };
  for (const [k, v] of Object.entries(ends)) line.setAttribute(k, v);

  // The percentages fill up while the hits play.
  const done = phase === 'listen' ? Math.round((guess.finals.length * heard) / hits.length) : guess.finals.length;
  const share = done ? shares(guess.finals, done) : [0, 0, 0, 0, 0, 0];
  const lead = done ? share.indexOf(Math.max(...share)) : -1;
  const list = $('odds');
  if (!list.children.length) list.append(...share.map(() => document.createElement('li')));
  [...list.children].forEach((li, i) => {
    li.innerHTML = `${i + 1}<b>${done ? percent(share[i]) : '–'}</b>`;
    li.classList.toggle('lead', i === lead);
  });

  $('real-chip').textContent = t < plan.cover ? 'Die visible' : t < plan.first ? 'Cup coming down' : t <= plan.last ? 'Cup is shaken' : t <= plan.reveal ? 'Covered' : 'Cup is up';
}

/* ---------- Result ---------- */

function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}

function showVerdict() {
  const box = $('verdict');
  const { phase, guess, real, plan } = result;
  const chip = $('sim-chip');
  if (phase === 'listen') {
    chip.textContent = '3D model';
    box.replaceChildren(el('p', { textContent: 'The prediction comes as soon as the cup stands still.' }));
  } else if (phase === 'guess') {
    chip.textContent = `Prediction ${guess.number}`;
    const more = clip.duration - plan.reveal > 0.35;
    box.replaceChildren(
      el('p', { textContent: `My guess is final. This number ends on top in ${percent(guess.share[guess.number - 1])} of the 600 flights.` }),
      el('span', { className: 'big', textContent: guess.number }),
      el('button', {
        className: 'main',
        textContent: more ? 'Lift the cup' : 'Cup is up',
        onclick: () => {
          result.phase = 'lifted';
          if (more) {
            showVerdict();
            video.play().catch(() => {});
          } else askReal();
        },
      }),
    );
  } else if (phase === 'lifted') {
    box.replaceChildren(el('p', { textContent: 'The cup goes up.' }));
  } else if (phase === 'ask') {
    const numbers = el('div', { className: 'numbers' });
    numberButtons(numbers, result.seen, settle);
    box.replaceChildren(
      el('p', { textContent: result.seen ? `I see a ${result.seen} in the video. Click the number that is really on top.` : 'Which number is really on top?' }),
      numbers,
    );
  } else {
    const hit = real === guess.number;
    const right = log.filter((l) => l.guess === l.real).length;
    chip.textContent = hit ? `Prediction ${guess.number}, correct` : result.rebuilt ? `Model ends on ${real}` : `Prediction ${guess.number}, it was ${real}`;
    chip.className = `chip ${hit ? 'hit' : result.rebuilt ? '' : 'miss'}`;
    const text = `${hit ? 'Correct.' : 'Missed.'} So far ${right} of ${log.length} correct (${percent(right / log.length)}). Pure guessing gets 17%, because the sound reveals when the die hits, but not which side is up.`;
    const children = [el('p', { textContent: text }), el('span', { className: `big${hit ? ' hit' : ''}`, textContent: real })];
    if (!hit && !result.rebuilt) children.push(el('button', { textContent: 'Show a matching flight', onclick: rebuild }));
    box.replaceChildren(...children);
  }
}

function askReal() {
  const live = clip.duration - result.plan.reveal <= 0.35;
  result.phase = 'ask';
  result.seen = live ? null : readDie().number;
  showVerdict();
}

async function settle(n) {
  if (result.phase !== 'ask') return;
  result.phase = 'done';
  result.real = n;
  log = await window.hg.addTry({ guess: result.guess.number, real: n });
  showVerdict();
}

/** Afterwards looks for a flight that fits the sound and ends on the real number. */
function rebuild() {
  result.run = runEndingOn(result.hits, result.options, result.guess.finals, result.real);
  result.rebuilt = true;
  timeline.data.contacts = contactsOf(result.run);
  showVerdict();
  video.currentTime = 0;
  video.play().catch(() => {});
}

/* ---------- Camera ---------- */

let stream = null;
let recorder = null;
let recTimer = 0;

function stopCamera() {
  clearInterval(recTimer);
  if (recorder && recorder.state !== 'inactive') {
    recorder.onstop = null;
    recorder.stop();
  }
  recorder = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  $('live').srcObject = null;
  $('rec').textContent = 'Start recording';
}

async function openCamera() {
  const id = loadId;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      // Filters made for speech would remove the rattling.
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch (err) {
    if (err.name === 'NotAllowedError') {
      window.hg.openPrivacy('camera');
      return reset('Windows is blocking the camera or microphone. Allow both in the settings that just opened.');
    }
    return reset('I cannot find a camera with a microphone. Film with your phone and open the video here.');
  }
  if (id !== loadId) return stopCamera(); // went back to the gallery in the meantime
  $('live').srcObject = stream;
  $('live').play().catch(() => {});
  $('rec-text').textContent = 'Show the die first. Recording stops after 20 seconds at most.';
  stage('record');
}

function record() {
  if (recorder) return recorder.stop();
  const parts = [];
  recorder = new MediaRecorder(stream, { videoBitsPerSecond: 6e6, audioBitsPerSecond: 192e3 });
  recorder.ondataavailable = (e) => parts.push(e.data);
  recorder.onstop = () => {
    const blob = new Blob(parts, { type: recorder.mimeType });
    stopCamera();
    openClip(blob);
  };
  recorder.start();
  $('rec').textContent = 'Stop recording';
  const began = performance.now();
  recTimer = setInterval(() => {
    const s = (performance.now() - began) / 1000;
    $('rec-text').textContent = `${Math.floor(s)} s. Show the die, cover it, shake, hold still. You can stop before you lift the cup.`;
    if (s > 20) recorder?.stop();
  }, 200);
}

/* ---------- Controls ---------- */

$('pick').onclick = () => $('file').click();
$('file').onchange = (e) => {
  const [f] = e.target.files;
  e.target.value = '';
  if (f) openClip(f);
};
$('camera').onclick = openCamera;
$('rec').onclick = record;
$('rec-cancel').onclick = () => reset();
$('again').onclick = () => reset();
$('unknown').onclick = () => chooseStart(null);
$('analyse').onclick = () => analyse().catch((err) => {
  console.error(err);
  reset('The analysis stopped. Try again or use a shorter video.');
});
$('play').onclick = () => (video.paused ? play() : video.pause());
$('slow').onclick = (e) => {
  const on = video.playbackRate === 1;
  video.playbackRate = on ? 0.25 : 1;
  e.currentTarget.setAttribute('aria-pressed', String(on));
};
$('sens').onchange = () => {
  // Once the cup is lifted the guess is final and can no longer be moved.
  if (!result || !['listen', 'guess'].includes(result.phase)) return;
  const { mono, rate } = clip.sound;
  const hits = detectHits(mono.subarray(0, Math.floor(clip.duration * rate)), rate, Number($('sens').value));
  if (!hits.length) return;
  conclude(hits);
  seekTo(0);
  play();
};
addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || !result || e.target.closest('button, input')) return;
  e.preventDefault();
  $('play').click();
});
addEventListener('resize', () => {
  scene?.resize();
  if (clip && document.body.classList.contains('setup')) drawMark(clip.die);
});
const active = () => ['start', 'record', 'lab'].includes(document.body.dataset.stage);
addEventListener('dragover', (e) => { e.preventDefault(); if (active()) document.body.classList.add('drag'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('drag'); });
addEventListener('drop', (e) => {
  e.preventDefault();
  document.body.classList.remove('drag');
  const [f] = e.dataTransfer.files;
  if (!f || !active()) return;
  reset();
  openClip(f);
});

window.hg.getLog().then((l) => { log = l; });
requestAnimationFrame(frame);

export const dice = {
  open: () => reset(),
  close: () => {
    clear();
    $('again').hidden = true;
    $('status').textContent = '';
  },
};
