import { el } from '../stage.js';

const IDLE = 5 * 60 * 1000;
let host = null;
let notes = [];
let chosen = null;
let saving = Promise.resolve();
let saveTimer = 0;
let idleTimer = 0;
let isOpen = false;
let visit = 0; // prevents a slow answer from writing into another tool

const field = (label, props) => {
  const input = el('input', props);
  return { input, box: el('label', { className: 'field' }, el('span', { textContent: label }), input) };
};

async function flush() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = 0;
    const copy = structuredClone(notes);
    saving = saving.then(() => window.hg.vaultSave(copy));
  }
  await saving;
}

function saveSoon(status) {
  clearTimeout(saveTimer);
  status.textContent = 'Saving';
  saveTimer = setTimeout(() => {
    flush().then(
      () => { status.textContent = 'Saved'; },
      () => {
        saving = Promise.resolve();
        status.textContent = 'Saving failed. Copy the text and check whether the disk is full.';
      },
    );
  }, 500);
}

function touch() {
  clearTimeout(idleTimer);
  if (isOpen) idleTimer = setTimeout(() => lock('The vault closed after five minutes without input.'), IDLE);
}

async function lock(message) {
  try {
    await flush();
  } finally {
    clearTimeout(idleTimer);
    isOpen = false;
    notes = [];
    chosen = null;
    saving = Promise.resolve();
    await window.hg.vaultLock();
  }
  if (host) showDoor(message);
}

async function showDoor(message = '') {
  const mine = visit;
  const exists = await window.hg.vaultExists();
  if (mine !== visit) return;
  const first = field(exists ? 'Password' : 'New password, at least 8 characters', { type: 'password', autocomplete: 'off' });
  const second = field('Repeat password', { type: 'password', autocomplete: 'off' });
  const error = el('p', { className: 'error', textContent: message, aria: { role: 'alert' } });
  const go = el('button', { className: 'main', textContent: exists ? 'Open vault' : 'Create vault' });
  const form = el('form', { className: 'door' },
    el('h2', { textContent: exists ? 'The vault is closed' : 'Create your vault' }),
    el('p', { textContent: exists
      ? 'Your notes are stored encrypted on this PC.'
      : 'Notes are encrypted with your password. Remember it well: without it nobody can read them again, not even you.' }),
    first.box, ...(exists ? [] : [second.box]), go, error);
  if (exists) {
    form.append(el('button', { type: 'button', className: 'quiet', textContent: 'Forgot password', onclick: showDelete }));
  }
  form.onsubmit = async (e) => {
    e.preventDefault();
    const password = first.input.value;
    if (!exists && password.length < 8) { error.textContent = 'Use at least 8 characters.'; return; }
    if (!exists && password !== second.input.value) { error.textContent = 'The two passwords are different.'; return; }
    go.disabled = true;
    error.textContent = '';
    try {
      const got = exists ? await window.hg.vaultOpen(password) : await window.hg.vaultCreate(password);
      if (mine !== visit) return void window.hg.vaultLock();
      if (!got) {
        error.textContent = 'Wrong password.';
        first.input.select();
        return;
      }
      notes = got;
      isOpen = true;
      chosen = notes[0]?.id ?? null;
      touch();
      showNotes();
    } catch {
      error.textContent = 'The vault cannot be read or written. Restart the app and try again.';
    } finally {
      go.disabled = false;
    }
  };
  host.replaceChildren(form);
  first.input.focus();
}

function showDelete() {
  const word = field('Type DELETE to remove all notes forever', { autocomplete: 'off' });
  const go = el('button', { className: 'danger', textContent: 'Delete vault', disabled: true });
  word.input.oninput = () => { go.disabled = word.input.value !== 'DELETE'; };
  host.replaceChildren(el('form', {
    className: 'door',
    onsubmit: async (e) => {
      e.preventDefault();
      if (word.input.value !== 'DELETE') return;
      await window.hg.vaultDelete();
      showDoor('The old vault is deleted.');
    },
  },
  el('h2', { textContent: 'Delete vault?' }),
  el('p', { textContent: 'A forgotten password cannot be recovered. You can only delete the whole vault and start over.' }),
  word.box, go,
  el('button', { type: 'button', className: 'quiet', textContent: 'Back', onclick: () => showDoor() })));
  word.input.focus();
}

function showNotes() {
  const status = el('p', { className: 'soft', aria: { role: 'status' } });
  const list = el('ul', { className: 'notes' });
  const sheet = el('section', { className: 'sheet' });

  const drawList = () => list.replaceChildren(...notes.map((n) => el('li', {}, el('button', {
    textContent: n.title || 'Untitled',
    aria: { pressed: n.id === chosen },
    onclick: () => { chosen = n.id; drawList(); drawSheet(); },
  }))));

  const drawSheet = () => {
    const note = notes.find((n) => n.id === chosen);
    if (!note) {
      sheet.replaceChildren(el('p', { className: 'empty', textContent: 'No note selected. Create one on the left.' }));
      return;
    }
    const remove = el('button', { className: 'quiet', textContent: 'Delete note' });
    remove.onclick = () => {
      if (!remove.dataset.sure) {
        remove.dataset.sure = '1';
        remove.textContent = 'Really delete?';
        return;
      }
      notes = notes.filter((n) => n !== note);
      chosen = notes[0]?.id ?? null;
      saveSoon(status);
      drawList();
      drawSheet();
    };
    sheet.replaceChildren(
      el('input', { value: note.title, placeholder: 'Title', aria: { label: 'Title' }, oninput: (e) => { note.title = e.target.value; drawList(); saveSoon(status); } }),
      el('textarea', { value: note.text, placeholder: 'What should stay secret?', aria: { label: 'Note' }, oninput: (e) => { note.text = e.target.value; saveSoon(status); } }),
      remove,
    );
  };

  const add = el('button', {
    className: 'main', textContent: 'New note', onclick: () => {
      const note = { id: crypto.randomUUID(), title: '', text: '' };
      notes.unshift(note);
      chosen = note.id;
      drawList();
      drawSheet();
      sheet.querySelector('input').focus();
    },
  });
  host.replaceChildren(el('div', { className: 'open' },
    el('nav', { aria: { label: 'Notes' } }, add, list, status, el('button', { textContent: 'Close vault', onclick: () => lock() })),
    sheet));
  drawList();
  drawSheet();
}

for (const kind of ['keydown', 'pointerdown']) addEventListener(kind, () => { if (isOpen) touch(); });

export const vault = {
  open(target) {
    visit++;
    host = target;
    showDoor();
  },
  async close() {
    visit++;
    host = null;
    if (isOpen) await lock().catch(() => {});
  },
};
