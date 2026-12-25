const { contextBridge, ipcRenderer } = require('electron');

const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('hg', {
  getLog: call('log:get'),
  addTry: call('log:add'),
  openPrivacy: call('open:privacy'),
  getTerms: call('terms:get'),
  acceptTerms: call('terms:accept'),
  quit: call('app:quit'),
  saveFile: call('file:save'),
  vaultExists: call('vault:exists'),
  vaultCreate: call('vault:create'),
  vaultOpen: call('vault:open'),
  vaultSave: call('vault:save'),
  vaultLock: call('vault:lock'),
  vaultDelete: call('vault:delete'),
});
