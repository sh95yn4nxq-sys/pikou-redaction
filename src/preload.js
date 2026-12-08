'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// Seules ces fonctions sont accessibles à l'interface.
const call = (channel) => (arg) => ipcRenderer.invoke(channel, arg);

contextBridge.exposeInMainWorld('pikou', {
  getSettings: call('settings:get'),
  login: call('wp:login'),
  restore: call('wp:restore'),
  logout: call('wp:logout'),
  categories: call('wp:categories'),
  upload: call('wp:upload'),
  saveDraft: call('wp:saveDraft'),
  drafts: call('wp:drafts'),
  getDraft: call('wp:getDraft'),
  reconnect: call('wp:reconnect'),
  decodeHeic: call('image:decodeHeic'),
  pendingSave: call('pending:save'),
  pendingRead: call('pending:read'),
  pendingUpload: call('pending:upload'),
  pendingGc: call('pending:gc'),
  openExternal: call('open:external'),
  onUpdateStatus: (cb) => ipcRenderer.on('update:status', (_e, s) => cb(s))
});
