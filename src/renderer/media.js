// Shared helpers for video and camera.
import { el } from './stage.js';

export const once = (target, ok, bad = 'error') =>
  new Promise((resolve, reject) => {
    const done = (fn) => (e) => {
      target.removeEventListener(ok, yes);
      target.removeEventListener(bad, no);
      fn(e);
    };
    const yes = done(resolve);
    const no = done(reject);
    target.addEventListener(ok, yes);
    target.addEventListener(bad, no);
  });

export async function jump(video, t) {
  if (Math.abs(video.currentTime - t) < 1e-4 && video.readyState >= 2) return;
  const ready = once(video, 'seeked');
  video.currentTime = t;
  await ready;
}

/** Loads a video and makes sure that its length is known. */
export async function loadVideo(video, url) {
  video.src = url;
  await once(video, 'loadeddata');
  if (!Number.isFinite(video.duration)) {
    // Camera recordings only know their length after a jump to the end.
    await jump(video, 1e7);
    await jump(video, 0);
  }
  if (!video.videoWidth) throw new Error('no picture');
}

/**
 * Shows the camera viewfinder in host. seconds > 0 records a video, otherwise it takes a photo.
 * Returns { done: Promise<Blob|null>, stop }.
 */
export function capture(host, { seconds = 0, hint }) {
  let stream = null;
  let recorder = null;
  let timer = 0;
  let over = false;
  let finish;
  let fail;
  const done = new Promise((resolve, reject) => { finish = resolve; fail = reject; });
  const end = (blob) => {
    over = true;
    clearInterval(timer);
    if (recorder?.state === 'recording') {
      recorder.onstop = null;
      recorder.stop();
    }
    stream?.getTracks().forEach((t) => t.stop());
    finish(blob);
  };
  const live = el('video', { muted: true, playsInline: true });
  const text = el('p', { textContent: hint });
  const go = el('button', { className: 'main', textContent: seconds ? 'Start recording' : 'Take photo', disabled: true });
  host.replaceChildren(el('div', { className: 'capture' }, el('div', { className: 'viewfinder' }, live),
    el('div', { className: 'bar' }, go, el('button', { textContent: 'Cancel', onclick: () => end(null) }), text)));

  go.onclick = async () => {
    if (!seconds) {
      const c = new OffscreenCanvas(live.videoWidth, live.videoHeight);
      c.getContext('2d').drawImage(live, 0, 0);
      return end(await c.convertToBlob({ type: 'image/png' }));
    }
    if (recorder) return recorder.stop();
    const parts = [];
    recorder = new MediaRecorder(stream, { videoBitsPerSecond: 8e6 });
    recorder.ondataavailable = (e) => parts.push(e.data);
    recorder.onstop = () => end(new Blob(parts, { type: recorder.mimeType }));
    recorder.start();
    go.textContent = 'Stop recording';
    const began = performance.now();
    timer = setInterval(() => {
      const s = (performance.now() - began) / 1000;
      text.textContent = `${Math.floor(s)} of ${seconds} seconds`;
      if (s >= seconds && recorder.state === 'recording') recorder.stop();
    }, 200);
  };

  navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } } }).then((s) => {
    stream = s;
    if (over) return s.getTracks().forEach((t) => t.stop());
    live.srcObject = s;
    live.play().catch(() => {});
    live.onloadeddata = () => { go.disabled = false; };
  }, (err) => {
    if (over) return;
    over = true;
    if (err.name === 'NotAllowedError') window.hg.openPrivacy('camera');
    fail(new Error(err.name === 'NotAllowedError'
      ? 'Windows is blocking the camera. Allow it in the settings that just opened.'
      : 'I cannot find a camera. Open a file instead.'));
  });
  return { done, stop: () => { if (!over) end(null); } };
}
