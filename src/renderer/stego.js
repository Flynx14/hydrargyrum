// Hides encrypted text in the lowest colour bits of a picture.
const SALT = 16;
const IV = 12;
const TAG = 16;
const ROUNDS = 600_000;

export const capacity = (pixels) => Math.max(0, Math.floor((pixels * 3) / 8) - 4 - SALT - IV - TAG);
export const byteLength = (text) => new TextEncoder().encode(text).length;

async function keyFor(password, salt) {
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// Bit i is in the i-th colour value, the alpha channel is skipped.
const slot = (i) => Math.floor(i / 3) * 4 + (i % 3);

function writeBytes(data, bytes) {
  for (let i = 0; i < bytes.length * 8; i++) {
    const s = slot(i);
    data[s] = (data[s] & 254) | ((bytes[i >> 3] >> (7 - (i & 7))) & 1);
  }
}

function readBytes(data, from, count) {
  const out = new Uint8Array(count);
  for (let i = 0; i < count * 8; i++) out[i >> 3] |= (data[slot(from * 8 + i)] & 1) << (7 - (i & 7));
  return out;
}

/** Changes data (RGBA, opaque) in place. */
export async function hide(data, text, password) {
  const plain = new TextEncoder().encode(text);
  if (plain.length > capacity(data.length / 4)) throw new RangeError('Text does not fit into the picture');
  const salt = crypto.getRandomValues(new Uint8Array(SALT));
  const iv = crypto.getRandomValues(new Uint8Array(IV));
  const box = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(password, salt), plain));
  const all = new Uint8Array(4 + SALT + IV + box.length);
  new DataView(all.buffer).setUint32(0, box.length);
  all.set(salt, 4);
  all.set(iv, 4 + SALT);
  all.set(box, 4 + SALT + IV);
  writeBytes(data, all);
}

/** Returns the text, or null if there is nothing inside or the password is wrong. */
export async function reveal(data, password) {
  const room = capacity(data.length / 4);
  if (!room) return null;
  const length = new DataView(readBytes(data, 0, 4).buffer).getUint32(0);
  if (length < TAG || length > room + TAG) return null;
  const salt = readBytes(data, 4, SALT);
  const iv = readBytes(data, 4 + SALT, IV);
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await keyFor(password, salt), readBytes(data, 4 + SALT + IV, length));
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}
