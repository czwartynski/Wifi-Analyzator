'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('wifi', {
  scan: () => ipcRenderer.invoke('scan'),
  traffic: () => ipcRenderer.invoke('traffic'),
  openSettings: () => ipcRenderer.invoke('settings'),
});
