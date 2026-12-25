import { el } from '../stage.js';
import { envelope } from '../analysis.js';
import { EFFECTS, render, toWav } from '../audiofx.js';

const MAX = 60;
let stop = () => {};

export const voice = {
  open(host) {
    let alive = true;
    let raw = null;
    let made = null;
    let effect = 'giant';
    let stream = null;
    let recorder = null;
    let timer = 0;
    let job = 0;
    let player = null;
    const ctx = new AudioContext();

    const info = el('p', { className: 'soft', textContent: 'Record up to 60 seconds or open an audio file.', aria: { role: 'status' } });
    const wave = el('canvas', { className: 'wave' });
    const rec = el('button', { className: 'main', textContent: 'Record' });
    const file = el('input', { type: 'file', accept: 'audio/*,video/*', hidden: true });
    const play = el('button', { className: 'main', textContent: 'Listen', disabled: true });
    const save = el('button', { textContent: 'Save as WAV', disabled: true });

    const draw = (progress = 0) => {
      const w = wave.clientWidth, h = wave.clientHeight, r = devicePixelRatio;
      wave.width = w * r;
      wave.height = h * r;
      const g = wave.getContext('2d');
      g.scale(r, r);
      g.fillStyle = '#aab5bc';
      g.fillRect(0, h / 2 - 0.5, w, 1);
      if (!made) return;
      const n = Math.floor(w / 5);
      envelope(made.getChannelData(0), n).forEach((v, i) => {
        g.fillStyle = i / n < progress ? '#b5341d' : '#1d2830';
        const a = Math.max(1.5, v * h * 0.46);
        g.beginPath();
        g.roundRect(i * 5, h / 2 - a, 3, a * 2, 1.5);
        g.fill();
      });
    };

    const halt = () => {
      if (!player) return;
      player.onended = null;
      player.stop();
      player = null;
      play.textContent = 'Listen';
      draw();
    };

    const make = async () => {
      if (!raw) return;
      halt();
      const mine = ++job;
      const out = await render(raw, effect);
      if (!alive || mine !== job) return;
      made = out;
      play.disabled = save.disabled = false;
      info.textContent = `${EFFECTS[effect].name}, ${out.duration.toFixed(1)} seconds.`;
      draw();
    };

    const load = async (blob) => {
      try {
        const b = await ctx.decodeAudioData(await blob.arrayBuffer());
        if (!alive) return;
        // Mix down to mono and cut to 60 seconds.
        const n = Math.min(b.length, MAX * b.sampleRate);
        raw = ctx.createBuffer(1, n, b.sampleRate);
        const d = raw.getChannelData(0);
        for (let c = 0; c < b.numberOfChannels; c++) {
          const s = b.getChannelData(c);
          for (let i = 0; i < n; i++) d[i] += s[i] / b.numberOfChannels;
        }
        await make();
      } catch {
        info.textContent = 'This file has no readable sound.';
      }
    };

    const release = () => {
      clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
      recorder = null;
      rec.textContent = 'Record';
    };

    rec.onclick = async () => {
      if (recorder) return recorder.stop();
      halt();
      rec.disabled = true;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (err) {
        if (err.name === 'NotAllowedError') {
          window.hg.openPrivacy('microphone');
          info.textContent = 'Windows is blocking the microphone. Allow it in the settings that just opened.';
        } else info.textContent = 'I cannot find a microphone. Plug one in or open an audio file.';
        return;
      } finally {
        rec.disabled = false;
      }
      if (!alive) return release();
      const parts = [];
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => parts.push(e.data);
      recorder.onstop = () => { release(); if (alive) load(new Blob(parts)); };
      recorder.start();
      rec.textContent = 'Stop recording';
      const began = performance.now();
      const tick = () => {
        const s = (performance.now() - began) / 1000;
        info.textContent = `Recording, ${Math.floor(s)} of ${MAX} seconds.`;
        if (s >= MAX) recorder?.stop();
      };
      tick();
      timer = setInterval(tick, 250);
    };
    file.onchange = () => { if (file.files[0]) load(file.files[0]); file.value = ''; };

    play.onclick = () => {
      if (player) return halt();
      ctx.resume();
      player = new AudioBufferSourceNode(ctx, { buffer: made });
      player.connect(ctx.destination);
      player.onended = halt;
      const began = ctx.currentTime;
      const mine = player;
      player.start();
      play.textContent = 'Stop';
      const follow = () => {
        if (player !== mine) return;
        draw((ctx.currentTime - began) / made.duration);
        requestAnimationFrame(follow);
      };
      follow();
    };
    save.onclick = async () => {
      try {
        if (await window.hg.saveFile(`voice-${EFFECTS[effect].name.toLowerCase()}.wav`, toWav(made))) info.textContent = 'Saved.';
      } catch {
        info.textContent = 'Saving failed. Choose another folder.';
      }
    };

    const choices = el('div', { className: 'effects', aria: { role: 'group', label: 'Effect' } }, ...Object.entries(EFFECTS).map(([id, fx]) => el('button', {
      textContent: fx.name, aria: { pressed: id === effect },
      onclick: (e) => {
        effect = id;
        for (const b of choices.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
        make();
      },
    })));

    host.replaceChildren(
      el('div', { className: 'bar' }, rec, el('button', { textContent: 'Open file', onclick: () => file.click() }), file, info),
      wave, choices, el('div', { className: 'bar' }, play, save));
    draw();
    const onResize = () => draw();
    addEventListener('resize', onResize);

    stop = () => {
      alive = false;
      removeEventListener('resize', onResize);
      halt();
      if (recorder) recorder.onstop = null;
      release();
      ctx.close();
    };
  },
  close() {
    stop();
    stop = () => {};
  },
};
