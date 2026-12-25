// Enigma I of the Wehrmacht: rotors I to V, reflector B, plugboard, ring setting A-A-A.
const A = 65;
const idx = (c) => c.charCodeAt(0) - A;
const chr = (n) => String.fromCharCode(A + ((n % 26) + 26) % 26);

export const ROTORS = {
  I: { wiring: 'EKMFLGDQVZNTOWYHXUSPAIBRCJ', notch: 'Q' },
  II: { wiring: 'AJDKSIRUXBLHWTMCQGZNPYFVOE', notch: 'E' },
  III: { wiring: 'BDFHJLCPRTXVZNYEIWGAKMUSQO', notch: 'V' },
  IV: { wiring: 'ESOVPZJAYQUIRHXLNFTGKDCMWB', notch: 'J' },
  V: { wiring: 'VZBRGITYUPSDNHLXAWMJQOFECK', notch: 'Z' },
};
const REFLECTOR = 'YRUHQSLDPXNGOKMIEBFZCWVJAT';

/** Turns "AB CD" into a mapping. Returns null if a letter appears twice. */
export function parsePlugs(text) {
  const map = {};
  const pairs = text.toUpperCase().split(/[^A-Z]+/).filter(Boolean);
  for (const p of pairs) {
    if (p.length !== 2 || p[0] === p[1] || map[p[0]] || map[p[1]]) return null;
    map[p[0]] = p[1];
    map[p[1]] = p[0];
  }
  return map;
}

export class Enigma {
  /** rotors and positions from left to right */
  constructor(rotors, positions, plugs = {}) {
    this.rotors = rotors.map((n) => ROTORS[n]);
    this.pos = positions.map(idx);
    this.plugs = plugs;
  }

  get window() {
    return this.pos.map(chr);
  }

  step() {
    const at = (i) => chr(this.pos[i]) === this.rotors[i].notch;
    const middle = at(1);
    const right = at(2);
    if (middle) this.pos[0] = (this.pos[0] + 1) % 26;
    if (middle || right) this.pos[1] = (this.pos[1] + 1) % 26; // double step of the middle rotor
    this.pos[2] = (this.pos[2] + 1) % 26;
  }

  press(letter) {
    this.step();
    let c = idx(this.plugs[letter] ?? letter);
    const through = (c, i, back) => {
      const { wiring } = this.rotors[i];
      const p = this.pos[i];
      const inside = chr(c + p);
      return idx(chr((back ? wiring.indexOf(inside) : idx(wiring[idx(inside)])) - p));
    };
    for (const i of [2, 1, 0]) c = through(c, i, false);
    c = idx(REFLECTOR[c]);
    for (const i of [0, 1, 2]) c = through(c, i, true);
    const out = chr(c);
    return this.plugs[out] ?? out;
  }
}

/** Spells out umlauts and drops everything else except A to Z. */
export const lettersOnly = (text) =>
  text.toUpperCase().replace(/Ä/g, 'AE').replace(/Ö/g, 'OE').replace(/Ü/g, 'UE').replace(/ß|ẞ/gi, 'SS').replace(/[^A-Z]/g, '');
