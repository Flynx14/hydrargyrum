// Timeline with three tracks: sound, detected hits, contacts in the simulation.
const INK = '#1d2830';
const LANES = [
  { label: 'Sound in video', color: '#23857f' },
  { label: 'Detected hits', color: '#5d4bb8' },
  { label: 'Hits in 3D cup', color: '#c23b22' },
];
const LEFT = 150;
const RIGHT = 22;

export class Timeline {
  constructor(canvas, onSeek) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    const seek = (e) => {
      if (!this.data) return;
      const box = canvas.getBoundingClientRect();
      const k = (e.clientX - box.left - LEFT) / (box.width - LEFT - RIGHT);
      onSeek(Math.min(1, Math.max(0, k)) * this.data.duration);
    };
    canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); seek(e); });
    canvas.addEventListener('pointermove', (e) => { if (e.buttons) seek(e); });
  }

  /** data: { duration, wave, hits, contacts } */
  set(data) {
    this.data = data;
  }

  draw(t) {
    const { canvas, g, data } = this;
    const w = canvas.clientWidth, h = canvas.clientHeight, r = devicePixelRatio;
    if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) {
      canvas.width = Math.round(w * r);
      canvas.height = Math.round(h * r);
    }
    g.setTransform(r, 0, 0, r, 0, 0);
    g.clearRect(0, 0, w, h);
    if (!data) return;
    const span = w - LEFT - RIGHT;
    const X = (s) => LEFT + (s / data.duration) * span;
    const lane = (h - 30) / 3;
    const mid = (i) => 8 + lane * (i + 0.5);
    g.font = '500 13px "Barlow Semi Condensed"';
    g.textBaseline = 'middle';

    LANES.forEach((l, i) => {
      g.globalAlpha = 1;
      g.fillStyle = INK;
      g.textAlign = 'left';
      g.fillText(l.label, 16, mid(i));
      g.fillStyle = '#b9c3c9';
      g.fillRect(LEFT, mid(i) - 0.5, span, 1);
    });

    g.fillStyle = LANES[0].color;
    const n = data.wave.length;
    for (let i = 0; i < n; i++) {
      const s = (i / n) * data.duration;
      const a = Math.max(0.8, data.wave[i] * lane * 0.46);
      g.globalAlpha = s <= t ? 1 : 0.24;
      g.fillRect(X(s), mid(0) - a, Math.max(1, span / n - 0.4), a * 2);
    }
    const bars = (list, i) => {
      g.fillStyle = LANES[i].color;
      for (const hit of list) {
        const a = lane * (0.16 + 0.26 * hit.s);
        g.globalAlpha = hit.t <= t ? 1 : 0.24;
        g.fillRect(X(hit.t) - 1, mid(i) - a, 2, a * 2);
      }
    };
    bars(data.hits, 1);
    bars(data.contacts, 2);

    g.globalAlpha = 1;
    g.fillStyle = '#52626d';
    g.textAlign = 'center';
    const step = data.duration > 16 ? 5 : data.duration > 8 ? 2 : 1;
    for (let s = 0; s <= data.duration; s += step) g.fillText(`${s} s`, X(s), h - 10);
    g.fillStyle = INK;
    g.fillRect(X(t) - 1, 4, 2, h - 26);
    g.beginPath();
    g.arc(X(t), 6, 5, 0, 7);
    g.fill();
  }
}
