'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('wifi', {
  scan: () => ipcRenderer.invoke('scan'),
  traffic: () => ipcRenderer.invoke('traffic'),
  devices: () => ipcRenderer.invoke('devices'),
  networkInfo: () => ipcRenderer.invoke('network-info'),
  routerCheck: () => ipcRenderer.invoke('router-check'),
  networkKey: () => ipcRenderer.invoke('network-key'),
  ping: (target, count) => ipcRenderer.invoke('ping', target === 'router' ? 'router' : 'internet', Number(count)),
  setBackground: (on) => ipcRenderer.send('background', !!on),
  setBadge: (n) => ipcRenderer.send('badge', Number(n) || 0),
  notify: (title, body) => ipcRenderer.send('notify', String(title), String(body)),
  onVisibility: (cb) => { ipcRenderer.on('visibility', (e, hidden) => cb(hidden)); },
  savePdf: (name, html) => ipcRenderer.invoke('pdf', String(name), String(html)),
  openSettings: () => ipcRenderer.invoke('settings'),
});
