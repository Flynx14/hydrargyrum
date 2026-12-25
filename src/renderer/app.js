import { Gallery } from './gallery.js';
import { setStage } from './stage.js';
import { dice } from './tools/dice.js';
import { vault } from './tools/vault.js';
import { hidden } from './tools/hidden.js';
import { enigma } from './tools/enigma.js';
import { voice } from './tools/voice.js';
import { eyes } from './tools/eyes.js';
import { requireTerms, terms } from './terms.js';
import { spot } from './tools/spot.js';

// A new tool needs an entry here, plus a figure and a place in gallery.js.
const TOOLS = [
  { id: 'dice', name: 'Dice', line: 'Guess the hidden number', form: 'die', tool: dice },
  { id: 'eyes', name: 'Eye-Tracking', line: 'Follow eyes in a video', form: 'eye', tool: eyes },
  { id: 'spot', name: 'Photospotting', line: 'Find where a photo was taken', form: 'pin', tool: spot },
  { id: 'voice', name: 'Voice', line: 'Change how you sound', form: 'horn', tool: voice },
  { id: 'vault', name: 'Vault', line: 'Lock notes away', form: 'vault', tool: vault },
  { id: 'hidden', name: 'Hidden Text', line: 'Hide text in pictures', form: 'frame', tool: hidden },
  { id: 'enigma', name: 'Enigma', line: 'Encrypt messages', form: 'rotor', tool: enigma },
];

const $ = (id) => document.getElementById(id);
let current = null;

const gallery = new Gallery($('shapes'), $('labels'), TOOLS, open);

const TERMS = { id: 'terms', name: 'Terms of use', tool: terms };

function open(id) {
  current = id === 'terms' ? TERMS : TOOLS.find((t) => t.id === id);
  $('terms').hidden = true;
  gallery.stop();
  $('title').textContent = current.name;
  $('home').hidden = false;
  const host = $('tool');
  host.replaceChildren();
  host.className = id;
  if (id !== 'dice') setStage('tool');
  current.tool.open(host);
}

async function home() {
  await current?.tool.close();
  current = null;
  $('title').textContent = 'Hydrargyrum';
  $('home').hidden = true;
  $('terms').hidden = false;
  setStage('gallery');
  gallery.start();
}

$('home').onclick = home;
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && current) home();
});
$('terms').onclick = () => open('terms');
addEventListener('resize', () => gallery.resize());
requireTerms($('tool')).then(home);
