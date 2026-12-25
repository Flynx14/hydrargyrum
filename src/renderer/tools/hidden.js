import { el } from '../stage.js';
import { byteLength, capacity, hide, reveal } from '../stego.js';

const LIMIT = 24e6; // pixels

async function pixels(file) {
  const bitmap = await createImageBitmap(file, { colorSpaceConversion: 'none' });
  if (bitmap.width * bitmap.height > LIMIT) throw new RangeError();
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const g = canvas.getContext('2d', { willReadFrequently: true });
  // Opaque background: transparent pixels would lose the hidden bits.
  g.fillStyle = '#fff';
  g.fillRect(0, 0, bitmap.width, bitmap.height);
  g.drawImage(bitmap, 0, 0);
  return { canvas, g, image: g.getImageData(0, 0, bitmap.width, bitmap.height) };
}

function picker(text, onFile) {
  const input = el('input', { type: 'file', accept: 'image/*', hidden: true });
  const label = el('span', { textContent: text });
  const preview = el('img', { alt: 'Chosen picture', hidden: true });
  const take = async (file) => {
    if (!file) return;
    URL.revokeObjectURL(preview.src);
    preview.src = URL.createObjectURL(file);
    preview.hidden = false;
    label.textContent = file.name;
    onFile(file);
  };
  input.onchange = () => { take(input.files[0]); input.value = ''; };
  const box = el('button', { className: 'picker', type: 'button', onclick: () => input.click() }, preview, label);
  box.ondrop = (e) => { e.preventDefault(); take(e.dataTransfer.files[0]); };
  return el('div', {}, box, input);
}

const password = () => el('input', { type: 'password', autocomplete: 'off' });
const field = (text, input) => el('label', { className: 'field' }, el('span', { textContent: text }), input);

function hideSide() {
  let source = null;
  let name = 'picture';
  const text = el('textarea', { rows: 4 });
  const key = password();
  const info = el('p', { className: 'soft', aria: { role: 'status' } });
  const go = el('button', { className: 'main', textContent: 'Hide and save', disabled: true });
  const check = () => {
    const room = source ? capacity(source.image.width * source.image.height) : 0;
    const used = byteLength(text.value);
    if (source) info.textContent = used > room ? `The text is too long for this picture (${used} of ${room} bytes).` : `Room for about ${room.toLocaleString('en')} characters.`;
    go.disabled = !source || !used || used > room || !key.value;
  };
  text.oninput = key.oninput = check;
  const pick = picker('Choose a picture or drag it here', async (file) => {
    source = null;
    try {
      source = await pixels(file);
      name = file.name.replace(/\.[^.]+$/, '');
      check();
    } catch (err) {
      go.disabled = true;
      info.textContent = err instanceof RangeError ? 'The picture is too large. Use one with 24 megapixels at most.' : 'This picture cannot be opened. PNG and JPG work.';
    }
  });
  go.onclick = async () => {
    go.disabled = true;
    info.textContent = 'Hiding text';
    try {
      const copy = new ImageData(new Uint8ClampedArray(source.image.data), source.image.width, source.image.height);
      await hide(copy.data, text.value, key.value);
      source.g.putImageData(copy, 0, 0);
      const blob = await source.canvas.convertToBlob({ type: 'image/png' });
      const saved = await window.hg.saveFile(`${name}-new.png`, await blob.arrayBuffer());
      info.textContent = saved ? 'Saved. Send the picture as a file or document. WhatsApp and Instagram shrink normal photos and destroy the text.' : 'Not saved.';
    } catch {
      info.textContent = 'Saving failed. Choose another folder.';
    }
    go.disabled = false;
  };
  return el('section', {}, el('h2', { textContent: 'Hide text' }), pick, field('Secret text', text), field('Password', key), go, info);
}

function readSide() {
  let source = null;
  const key = password();
  const out = el('output', { className: 'found' });
  const go = el('button', { className: 'main', textContent: 'Read text', disabled: true });
  const check = () => { go.disabled = !source || !key.value; };
  key.oninput = check;
  const pick = picker('Choose a picture with hidden text', async (file) => {
    source = null;
    out.textContent = '';
    try {
      source = await pixels(file);
    } catch {
      out.textContent = 'This picture cannot be opened.';
    }
    check();
  });
  go.onclick = async () => {
    go.disabled = true;
    out.textContent = 'Reading picture';
    const text = await reveal(source.image.data, key.value);
    out.textContent = text ?? 'Nothing to read here. Either the password is wrong, or the picture has no hidden text or was shrunk when it was sent.';
    out.classList.toggle('yes', text !== null);
    check();
  };
  return el('section', {}, el('h2', { textContent: 'Read text' }), pick, field('Password', key), go, out);
}

export const hidden = {
  open: (host) => host.replaceChildren(hideSide(), readSide()),
  close() {},
};
