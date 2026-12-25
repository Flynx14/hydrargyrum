import { el } from '../stage.js';
import { Enigma, ROTORS, lettersOnly, parsePlugs } from '../enigma.js';

const ROWS = ['QWERTZUIO', 'ASDFGHJK', 'PYXCVBNML'];
const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const setup = { rotors: ['I', 'II', 'III'], start: ['A', 'A', 'A'], plugs: '' };
let press = null;

const groups = (s) => s.replace(/(.{5})(?=.)/g, '$1 ');

export const enigma = {
  open(host) {
    let machine;
    let typed = '';
    let coded = '';
    let dark = 0;
    const lamps = {};
    const board = el('div', { className: 'lamps', aria: { hidden: 'true' } }, ...ROWS.map((r) => el('div', {}, ...[...r].map((c) => (lamps[c] = el('span', { textContent: c }))))));
    const windows = [0, 1, 2].map(() => el('b'));
    const input = el('textarea', { rows: 4, spellcheck: false, placeholder: 'Type your message here' });
    const output = el('output', { className: 'tape' });
    const error = el('p', { className: 'error', aria: { role: 'alert' } });
    const copy = el('button', { textContent: 'Copy result', onclick: async () => {
      await navigator.clipboard.writeText(output.textContent);
      copy.textContent = 'Copied';
      setTimeout(() => { copy.textContent = 'Copy result'; }, 1500);
    } });

    const show = () => {
      machine.window.forEach((c, i) => { windows[i].textContent = c; });
      output.textContent = groups(coded);
      copy.disabled = !coded;
    };
    // Every change is computed again from the start position, so deleting and inserting work correctly.
    const run = () => {
      const plugs = parsePlugs(setup.plugs);
      error.textContent = plugs ? '' : 'Write the plugs as pairs, for example “AB CD”. Each letter may appear only once.';
      machine = new Enigma(setup.rotors, setup.start, plugs ?? {});
      const next = lettersOnly(input.value);
      coded = [...next].map((c) => machine.press(c)).join('');
      if (next.length > typed.length) {
        for (const l of Object.values(lamps)) l.classList.remove('lit');
        lamps[coded.at(-1)].classList.add('lit');
        clearTimeout(dark);
        dark = setTimeout(() => lamps[coded.at(-1)]?.classList.remove('lit'), 900);
      }
      typed = next;
      show();
    };
    input.oninput = run;

    const names = ['left', 'middle', 'right'];
    const rotors = [0, 1, 2].map((i) => {
      const pickRotor = el('select', { aria: { label: `Rotor ${names[i]}` } }, ...Object.keys(ROTORS).map((n) => el('option', { textContent: n, selected: n === setup.rotors[i] })));
      const pickStart = el('select', { aria: { label: `Start letter ${names[i]}` } }, ...LETTERS.map((n) => el('option', { textContent: n, selected: n === setup.start[i] })));
      pickRotor.onchange = () => {
        // Each rotor exists only once: duplicates swap places.
        const other = setup.rotors.indexOf(pickRotor.value);
        const before = setup.rotors[i];
        if (other >= 0) {
          setup.rotors[other] = before;
          rotors[other].querySelector('select').value = before;
        }
        setup.rotors[i] = pickRotor.value;
        run();
      };
      pickStart.onchange = () => { setup.start[i] = pickStart.value; run(); };
      return el('div', { className: 'rotor' }, windows[i], el('label', {}, 'Rotor ', pickRotor), el('label', {}, 'Start ', pickStart));
    });
    const plugs = el('input', { value: setup.plugs, placeholder: 'AB CD EF', oninput: () => { setup.plugs = plugs.value; run(); } });

    host.replaceChildren(
      el('section', { className: 'machine' }, el('div', { className: 'rotors' }, ...rotors), board,
        el('label', { className: 'field' }, el('span', { textContent: 'Plugboard, 13 pairs at most' }), plugs), error),
      el('section', {},
        el('h2', { textContent: 'Message' }),
        el('p', { textContent: 'Decrypting works the same way: same rotors, same start, same plugs, then type the coded text.' }),
        el('label', { className: 'field' }, el('span', { textContent: 'Input' }), input),
        el('div', { className: 'field' }, el('span', { textContent: 'Output' }), output), copy,
        el('p', { className: 'soft', textContent: 'The real machine was cracked in the Second World War. For real secrets, use the vault.' })),
    );
    run();
    input.focus();
    press = () => clearTimeout(dark);
  },
  close() {
    press?.();
  },
};
