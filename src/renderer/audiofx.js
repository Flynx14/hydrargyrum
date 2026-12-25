// Sound effects for the voice. Works offline and returns a new AudioBuffer.

function noise(ctx, seconds, shape) {
  const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * shape(i / d.length);
  return b;
}

const filter = (ctx, type, frequency, Q = 0.8) => new BiquadFilterNode(ctx, { type, frequency, Q });
const chain = (...nodes) => nodes.reduce((a, b) => (a.connect(b), b));

const ring = (ctx, input, hz) => {
  const gain = new GainNode(ctx, { gain: 0 });
  const osc = new OscillatorNode(ctx, { frequency: hz });
  osc.connect(gain.gain);
  osc.start();
  return chain(input, gain);
};

export const EFFECTS = {
  plain: { name: 'Original', build: (_ctx, src) => src },
  giant: { name: 'Giant', rate: 0.7, build: (ctx, src) => chain(src, filter(ctx, 'lowshelf', 200)) },
  mouse: { name: 'Mouse', rate: 1.55, build: (_ctx, src) => src },
  robot: {
    name: 'Robot',
    build: (ctx, src) => {
      const mix = new GainNode(ctx, { gain: 1.5 });
      const comb = new DelayNode(ctx, { delayTime: 0.009 });
      const back = new GainNode(ctx, { gain: 0.6 });
      const buzz = ring(ctx, src, 58);
      buzz.connect(mix);
      chain(buzz, comb, mix);
      chain(comb, back, comb);
      return mix;
    },
  },
  radio: {
    name: 'Walkie-talkie',
    build: (ctx, src, seconds) => {
      const curve = Float32Array.from({ length: 1024 }, (_, i) => Math.tanh((i / 511.5 - 1) * 9));
      const out = chain(src, filter(ctx, 'highpass', 550), filter(ctx, 'lowpass', 2600), new WaveShaperNode(ctx, { curve }), new GainNode(ctx, { gain: 0.5 }));
      const hiss = new AudioBufferSourceNode(ctx, { buffer: noise(ctx, seconds, () => 1) });
      const sum = new GainNode(ctx);
      out.connect(sum);
      chain(hiss, filter(ctx, 'bandpass', 1800), new GainNode(ctx, { gain: 0.05 }), sum);
      hiss.start();
      return sum;
    },
  },
  bunker: {
    name: 'Bunker', tail: 2.2,
    build: (ctx, src) => {
      const sum = new GainNode(ctx);
      chain(src, new GainNode(ctx, { gain: 0.7 }), sum);
      chain(src, new ConvolverNode(ctx, { buffer: noise(ctx, 2.2, (k) => (1 - k) ** 3) }), new GainNode(ctx, { gain: 0.9 }), sum);
      return sum;
    },
  },
};

export async function render(buffer, id) {
  const { rate = 1, tail = 0, build } = EFFECTS[id];
  const seconds = buffer.duration / rate + tail;
  const ctx = new OfflineAudioContext(1, Math.ceil(seconds * buffer.sampleRate), buffer.sampleRate);
  const src = new AudioBufferSourceNode(ctx, { buffer, playbackRate: rate });
  build(ctx, src, seconds).connect(ctx.destination);
  src.start();
  const out = await ctx.startRendering();
  const d = out.getChannelData(0);
  let peak = 0;
  for (const v of d) peak = Math.max(peak, Math.abs(v));
  if (peak > 1e-4) for (let i = 0; i < d.length; i++) d[i] *= 0.92 / peak;
  return out;
}

export function toWav(buffer) {
  const d = buffer.getChannelData(0);
  const v = new DataView(new ArrayBuffer(44 + d.length * 2));
  const word = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF'); v.setUint32(4, 36 + d.length * 2, true); word(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, buffer.sampleRate, true); v.setUint32(28, buffer.sampleRate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); word(36, 'data'); v.setUint32(40, d.length * 2, true);
  for (let i = 0; i < d.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, d[i])) * 32767, true);
  return v.buffer;
}
