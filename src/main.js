const { app, BrowserWindow, dialog, ipcMain, protocol, net, session, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const vault = require('./vault');

const UI = path.join(__dirname, '..', 'dist-ui');

if (process.env.HG_USERDATA) app.setPath('userData', process.env.HG_USERDATA);
// The image model runs on several cores and needs shared memory for that.
app.commandLine.appendSwitch('enable-features', 'SharedArrayBuffer');
if (!app.requestSingleInstanceLock()) app.quit();

protocol.registerSchemesAsPrivileged([
  { scheme: 'hg', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

let win;
// versuche.json and tresor.json keep their original German names, so that existing data stays readable.
const logFile = () => path.join(app.getPath('userData'), 'versuche.json');

// A try is { guess, real }, both 1 to 6.
const isTry = (t) => t && [t.guess, t.real].every((n) => Number.isInteger(n) && n >= 1 && n <= 6);

async function readLog() {
  try {
    const list = JSON.parse(await fs.readFile(logFile(), 'utf8'));
    return Array.isArray(list) ? list.filter(isTry) : [];
  } catch {
    return [];
  }
}

// Consent to the terms of use. A new version asks again.
const termsFile = () => path.join(app.getPath('userData'), 'terms.json');

async function acceptedTerms() {
  try {
    return JSON.parse(await fs.readFile(termsFile(), 'utf8')).version ?? 0;
  } catch {
    return 0;
  }
}

const vaultFile = () => path.join(app.getPath('userData'), 'tresor.json');
let unlocked = null; // { key, salt } while the vault is open

async function readVault() {
  try {
    return JSON.parse(await fs.readFile(vaultFile(), 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

async function writeVault(notes) {
  // Write next to the file first, then swap, so a crash never destroys notes.
  await fs.writeFile(vaultFile() + '.new', vault.seal(unlocked.key, unlocked.salt, notes));
  await fs.rename(vaultFile() + '.new', vaultFile());
}

function registerVault() {
  ipcMain.handle('vault:exists', async () => Boolean(await readVault()));
  ipcMain.handle('vault:create', async (_e, password) => {
    if (await readVault()) throw new Error('Vault already exists');
    const salt = crypto.randomBytes(16);
    unlocked = { key: await vault.deriveKey(password, salt), salt };
    await writeVault([]);
    return [];
  });
  ipcMain.handle('vault:open', async (_e, password) => {
    const box = await readVault();
    const salt = Buffer.from(box.salt, 'base64');
    const key = await vault.deriveKey(password, salt);
    try {
      const notes = vault.open(key, box);
      unlocked = { key, salt };
      return notes;
    } catch {
      return null; // wrong password
    }
  });
  ipcMain.handle('vault:save', async (_e, notes) => {
    if (!unlocked) throw new Error('Vault is locked');
    await writeVault(notes);
  });
  ipcMain.handle('vault:lock', () => { unlocked = null; });
  ipcMain.handle('vault:delete', async () => {
    unlocked = null;
    await fs.rm(vaultFile(), { force: true });
  });
}

app.whenReady().then(() => {
  protocol.handle('hg', (req) => {
    const target = path.normalize(path.join(UI, decodeURIComponent(new URL(req.url).pathname)));
    if (!target.startsWith(UI + path.sep)) return new Response('', { status: 403 });
    return net.fetch(pathToFileURL(target).toString());
  });

  const own = (url) => url.startsWith('hg://app');
  session.defaultSession.setPermissionRequestHandler((wc, permission, done) => {
    done(permission === 'media' && own(wc.getURL()));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => permission === 'media' && own(origin));

  ipcMain.handle('log:get', readLog);
  ipcMain.handle('log:add', async (_e, entry) => {
    const list = await readLog();
    if (isTry(entry)) list.push({ guess: entry.guess, real: entry.real });
    await fs.writeFile(logFile(), JSON.stringify(list));
    return list;
  });
  registerVault();
  ipcMain.handle('terms:get', acceptedTerms);
  ipcMain.handle('terms:accept', (_e, version) => fs.writeFile(termsFile(), JSON.stringify({ version: Number(version), accepted: new Date().toISOString() })));
  ipcMain.handle('app:quit', () => app.quit());
  ipcMain.handle('file:save', async (_e, name, bytes) => {
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath('documents'), path.basename(name)),
    });
    if (canceled) return false;
    await fs.writeFile(filePath, Buffer.from(bytes));
    return true;
  });
  ipcMain.handle('open:privacy', (_e, kind) => {
    if (process.platform !== 'win32') return;
    shell.openExternal(kind === 'microphone' ? 'ms-settings:privacy-microphone' : 'ms-settings:privacy-webcam');
  });

  win = new BrowserWindow({
    width: 1240,
    height: 860,
    minWidth: 940,
    minHeight: 660,
    title: 'Hydrargyrum',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    backgroundColor: '#7d1a0d',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, spellcheck: false },
  });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadURL('hg://app/index.html');
});

app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});
app.on('window-all-closed', () => app.quit());
