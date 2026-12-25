import { el, setStage } from './stage.js';

// Increase this when the content changes, then the app asks again.
const VERSION = 1;

const SECTIONS = [
  ['Use it only for legal things', [
    'You may use Hydrargyrum only for lawful purposes and only with photos, videos and recordings that you are allowed to use.',
    'You are responsible for what you do with the results.',
  ]],
  ['Photospotting', [
    'It is made to help you work out where a photo or video was taken, for example so that you can report a crime to the police.',
    'Do not use it to find, follow, threaten, expose or harass anyone, and do not use it to find out where a person lives.',
    'It names a country, a city or a well-known landmark. It never gives a street address.',
    'Every result is an estimate and can be wrong. It is not evidence. Do not accuse anyone because of it.',
    'In danger, call the emergency number first. In the EU that is 112, in the US 911. Give the police the original, unchanged file.',
  ]],
  ['The other tools', [
    'Dice and Eye-Tracking also make estimates. Do not use them for gambling or to judge whether somebody is lying.',
    'Do not use Voice to pretend to be somebody else or to deceive people.',
    'Do not use Vault, Hidden Text or Enigma to hide or pass on illegal content.',
    'If you forget your vault password, nobody can restore your notes.',
  ]],
  ['Your data', [
    'Photos, videos and recordings are processed on this PC and are not uploaded. Files are only saved when you save them.',
  ]],
];

const text = () => SECTIONS.map(([title, points]) => el('section', {}, el('h3', { textContent: title }), el('ul', {}, ...points.map((p) => el('li', { textContent: p })))));

/** Shows the terms and only returns after they were accepted. */
export async function requireTerms(host) {
  if ((await window.hg.getTerms()) >= VERSION) return;
  await new Promise((done) => {
    const box = el('input', { type: 'checkbox', onchange: () => { go.disabled = !box.checked; } });
    const error = el('p', { className: 'error', aria: { role: 'alert' } });
    const go = el('button', { className: 'main', textContent: 'Accept and start', disabled: true, onclick: async () => {
      try {
        await window.hg.acceptTerms(VERSION);
        done();
      } catch {
        error.textContent = 'Your choice could not be saved. Check whether the disk is full.';
      }
    } });
    host.className = 'terms';
    host.replaceChildren(el('h2', { textContent: 'Terms of use' }), el('div', { className: 'terms-text', tabIndex: 0 }, ...text()),
      el('div', { className: 'terms-bar' }, el('label', {}, box, 'I have read the terms and will use the app only for legal things.'), go,
        el('button', { textContent: 'Decline and quit', onclick: () => window.hg.quit() })), error);
    setStage('tool');
  });
  host.replaceChildren();
}

/** For reading them again from the gallery. */
export const terms = {
  open: (host) => host.replaceChildren(el('h2', { textContent: 'Terms of use' }), el('div', { className: 'terms-text', tabIndex: 0 }, ...text())),
  close() {},
};
